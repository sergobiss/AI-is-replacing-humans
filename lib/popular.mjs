import {createHash} from 'node:crypto';
import {parseJob} from './analysis.mjs';
import {decodeProfile, parseModelOutput} from './codec.mjs';
import {referenceProfile} from './profiles.mjs';

const threshold = 5;
const week = 7 * 86400000;

// Only server-generated, validated fields can enter the shared catalog. A
// search request can contribute a hit but never supplies the stored result.
function candidate(job, data) {
  if (!data || !['vireonix','nemotron'].includes(data.provider)) return null;
  try {
    const raw = parseModelOutput(data.content);
    const title = parseJob(raw.title);
    if (!title || title.key !== (job.candidate || job.key) ||
        (title.grade && title.grade !== job.grade) ||
        (['Junior','Middle','Senior'].includes(raw.grade) && raw.grade !== job.grade)) return null;
    const p = decodeProfile(raw,job);
    if (!p.is_valid_job) return null;
    const {min,median,max} = p.salary;
    const rows = [...p.ai_tasks,...p.human_tasks].map((t,i)=>
      [t.task,t.ai_tool_type || t.reason,...p.weights[i]]);
    const content = JSON.stringify({
      valid:true, title:p.profession.normalized_title, industry:p.profession.industry,
      salary:median ? [min,median,max] : null, forecast:p.forecast_2026_2035,
      ai:rows.slice(0,p.ai_tasks.length), human:rows.slice(p.ai_tasks.length),
      skills:p.recommended_skills.map(s=>[s.name,s.category,s.advice]),
    });
    if (/[<>@]|https?:|www\.|(?:\d[ ()+-]*){7,}/iu.test(content) ||
        rows.some(([task])=>task.length<6 || /^(?:задача|задача ии|task|операция)\s*\d*$/iu.test(task))) return null;
    // Confirm the normalized copy still passes the same checks as a live result.
    decodeProfile(JSON.parse(content),job);
    return {content, provider:data.provider,
      reference:/^Q\d+$/.test(data.reference) ? data.reference : undefined};
  } catch { return null; }
}

function readRecord(snapshot,job,now) {
  const row=snapshot?.value;
  const hits=Array.isArray(row?.hits) ? row.hits.filter(t=>Number.isSafeInteger(t) && t>now-week).slice(-threshold) : [];
  const savedAt=Number.isSafeInteger(row?.savedAt) && row.savedAt>0 ? row.savedAt : 0;
  const sample=(savedAt || hits.length) ? candidate(job,row?.sample) : null;
  return {hits,sample,savedAt:sample ? savedAt : 0};
}

function fromLibrary({sample,savedAt},refreshFailed=false) {
  return {...sample,cached:true,savedAt,refreshFailed};
}

// One private file per normalized job and grade. A conditional write prevents
// concurrent functions from losing hits or demoting an already saved profile.
export function withPopularProfiles(analyze,{storage,now=Date.now,report=()=>{}}) {
  const groups=new Map();
  async function search(job,key,refresh,revisit,group) {
    let snapshot, available=true;
    try { snapshot=await storage.read(key); }
    catch (e) { available=false;report('read',e); }
    const before=readRecord(snapshot,job,now());
    if (before.savedAt && !refresh) return fromLibrary(before);
    if (revisit && !before.hits.length) report('no recent record');
    let response, failure;
    if (!revisit) {
      try { response=await analyze(job,refresh); }
      catch (e) { failure=e; }
    }
    const valid=candidate(job,response);
    if (before.savedAt && (!valid || response.cached)) return fromLibrary(before,true);

    // Every search waiting on the same analysis contributes once. Later arrivals
    // enter a new batch, even when this batch is still saving its result.
    groups.delete(group.id);
    const visits=group.count;
    const known=valid || /^Q\d+$/.test(failure?.reference);
    if (available && (known || before.hits.length) && (visits || valid)) {
      try {
        for (let attempt=0;attempt<6;attempt++) {
          const time=now();
          const current=readRecord(snapshot,job,time);
          if (current.savedAt && (!refresh || !valid || response.cached ||
              current.savedAt!==before.savedAt)) return fromLibrary(current);
          const hits=current.hits.concat(Array(visits).fill(time)).slice(-threshold);
          if (!hits.length && !current.savedAt) break;
          const sample=valid || current.sample;
          const promote=sample && (current.savedAt || hits.length===threshold);
          const next=promote ? {sample,savedAt:time} : {hits,sample};
          if (await storage.write(key,next,snapshot?.etag)) {
            if (promote) {
              report(current.savedAt ? 'updated' : 'promoted');
              return fromLibrary(next,refresh && !valid);
            }
            report('counted '+hits.length+(sample ? ' with profile' : ' pending'));
            break;
          }
          if (attempt===5) { report('conflict limit'); break; }
          snapshot=await storage.read(key,true);
        }
      } catch (e) { report('write',e); }
    }
    if (failure) throw failure;
    return response;
  }

  return (job,refresh=false,{retry=false,revisit=false}={})=>{
    if (!storage || referenceProfile(job)?.pay || job.parts.length>7 ||
        job.key.length>60 || /\d{4}/.test(job.key))
      return revisit ? Promise.resolve(null) : analyze(job,refresh);
    const key=createHash('sha256').update(JSON.stringify([job.grade,job.key])).digest('hex');
    const id=key+(revisit ? ':visit' : refresh ? ':refresh' : ':search');
    const vote=refresh || retry ? 0 : 1;
    let group=groups.get(id);
    if (group) {
      group.count=Math.min(threshold,group.count+vote);
      return group.result;
    }
    group={id,count:vote};
    groups.set(id,group);
    group.result=search(job,key,refresh,revisit,group).finally(()=>{
      if (groups.get(id)===group) groups.delete(id);
    });
    return group.result;
  };
}
