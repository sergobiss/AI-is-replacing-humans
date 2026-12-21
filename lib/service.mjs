import {withPopularProfiles} from './popular.mjs';
import {productionStore} from './profile-store.mjs';
import {modelBody} from './analysis.mjs';
import {parseModelOutput, decodeProfile} from './codec.mjs';
import {occupationHint} from './occupation.mjs';
import {createHash} from 'node:crypto';

const TTL = 6 * 3600;
const backupModel = 'nvidia/nemotron-3.5-lightning-free';
function failure(status) { return Object.assign(new Error('analysis unavailable'), {status}); }

async function complete(job, hint, provider, retry=false, budget=37000) {
  const alternate = provider === 'nemotron';
  const headers = {'Content-Type':'application/json'};
  let url = 'https://vireonix.ai/v1/chat/completions';
  const body = modelBody(job.source, alternate ? backupModel : 'auto',retry,hint,alternate);
  if (alternate) {
    if (!process.env.VERCEL) throw failure(503);
    const {getVercelOidcToken} = await import('@vercel/oidc');
    headers.Authorization = 'Bearer '+await getVercelOidcToken();
    url='https://ai-gateway.vercel.sh/v1/chat/completions';
    body.response_format = {type:'json_object'};
    body.reasoning_effort = 'none';
  }
  const response = await fetch(url,{method:'POST',headers,body:JSON.stringify(body),
    signal:AbortSignal.timeout(Math.min(budget,alternate ? 15500 : 21500))});
  if (!response.ok) {
    if (alternate) {
      const problem=await response.json().catch(()=>({}));
      const category=problem?.error?.type || problem?.error?.code;
      if (typeof category==='string' && /^[a-z_]{3,60}$/i.test(category))
        console.warn('Gateway error category',category);
      else {
        const message=String(problem?.error?.message || '');
        console.warn('Gateway error category', /payment|verification/i.test(message)?'verification':
          /free.tier/i.test(message)?'free-tier':/access|permission/i.test(message)?'permission':'unknown');
      }
    }
    throw failure(response.status);
  }
  const content = (await response.json())?.choices?.[0]?.message?.content;
  if (typeof content!=='string' || content.length>32000) throw failure(502);
  return content;
}

// Vercel Runtime Cache is shared between instances in the same region.
// Local execution and cache outages still have a bounded memory cache.
async function runtimeCache() {
  if (!process.env.VERCEL) return null;
  try { return (await import('@vercel/functions')).getCache(); }
  catch { return null; }
}

export function createService({ask=complete, lookup=occupationHint, cache=runtimeCache,
    slots=3, maxWaiting=12, waitMs=40500, now=Date.now}={}) {
  const memory=new Map(), pending=new Map(), queue=[];
  let active=0, primaryPausedUntil=0, backupPausedUntil=0;
  async function run(work) {
    if (active>=slots) {
      if (queue.length>=maxWaiting) throw failure(503);
      await new Promise((resolve,reject)=>{
        const resume=()=>{clearTimeout(timer);resolve();};
        const timer=setTimeout(()=>{
          queue.splice(queue.indexOf(resume),1);
          reject(failure(503));
        },waitMs);
        queue.push(resume);
      });
    } else active++;
    try { return await work(); }
    finally {
      // Hand the slot directly to the oldest waiter.
      if (queue.length) queue.shift()();
      else active--;
    }
  }

  async function analyze(job,key,refresh) {
    const store=await cache().catch(()=>null);
    let hit=memory.get(key);
    if (!hit || hit.until<=now()) {
      try { hit=await store?.get(key); } catch { hit=null; }
    }
    const usable=hit && hit.until>now();
    if (usable && !refresh) return {...hit.data,cached:true};
    try {
      return await run(async()=>{
        const hint=await lookup(job).catch(()=>null);
        const deadline=now()+37000;
        const providers=['vireonix','nemotron','vireonix'];
        let invalid, status=502;
        for (const [i,provider] of providers.entries()) {
          if (provider==='nemotron' && backupPausedUntil>now()) continue;
          if (provider==='vireonix' && primaryPausedUntil>now()) {status=429;continue;}
          if (deadline-now()<2000) break;
          if (i===2 && invalid) break;
          if (i===2) await new Promise(resolve=>setTimeout(resolve,750));
          try {
            const content=await ask(job,hint,provider,i===2,deadline-now());
            const raw=parseModelOutput(content);
            const decoded=decodeProfile(raw,job);
            if (!decoded.is_valid_job) {
              if (!hint) invalid={content:'{"valid":false}',provider};
              continue;
            }
            // Never share arbitrary model prose, optional extra fields or failed replies.
            const {title,industry,grade,ai,human,skills,salary,forecast}=raw;
            const data={content:JSON.stringify({valid:true,title,industry,grade,ai,human,skills,salary,forecast}),
              provider,reference:hint?.id};
            const value={data,until:now()+TTL*1000};
            if (memory.size>=256) memory.delete(memory.keys().next().value);
            memory.set(key,value);
            try { await store?.set(key,value,{ttl:TTL,name:'job-analysis'}); } catch {}
            return data;
          } catch(e) {
            if (provider==='nemotron' && [401,403].includes(e.status)) backupPausedUntil=now()+300000;
            if (e.status===429) {
              if (provider==='nemotron') backupPausedUntil=now()+60000;
              status=429;
              if (provider==='vireonix') primaryPausedUntil=now()+60000;
            }
            if (process.env.VERCEL) console.warn('Analysis provider',provider,e.status||e.code||e.name);
          }
        }
        if (usable) return {...hit.data,cached:true};
        if (invalid) return invalid;
        throw Object.assign(failure(status),{reference:hint?.id});
      });
    } catch (e) {
      if (usable) return {...hit.data,cached:true};
      throw e;
    }
  }

  return (job,refresh=false)=>{
    // Keep specialization, punctuation and grade; never put the original text in a cache key.
    const key='job-v1-'+createHash('sha256').update(job.source.toLowerCase().replace(/ё/g,'е')).digest('hex');
    if (pending.has(key)) return pending.get(key);
    const promise=analyze(job,key,refresh).finally(()=>pending.delete(key));
    pending.set(key,promise);
    return promise;
  };
}

export const analyze = withPopularProfiles(createService(),{
  storage:await productionStore(),
  report(event,error) {
    // No query, result text, network identifiers or SDK messages in application logs.
    if (error) console.warn('Profession catalog',event,error.name);
    else console.info('Profession catalog',event);
  },
});
