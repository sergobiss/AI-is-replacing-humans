import test from 'node:test';
import assert from 'node:assert/strict';
import {setTimeout as delay} from 'node:timers/promises';
import {createService} from '../lib/service.mjs';
import {parseJob} from '../lib/analysis.mjs';

const jobs=['Физик','Химик','Фотограф','Географ','Библиотекарь'].map(parseJob);
const lookup=async()=>null;
function answer(job){
  return JSON.stringify({valid:true, title:job.source,industry:'Отрасль',forecast:'Сценарий',
    ai:[1,2,3,4].map(n=>['Правка '+n,'Редактор',10,60]),
    human:[1,2,3,4].map(n=>['Обсуждение '+n,'Общение',15,5])});
}
test('five distinct concurrent jobs: bounded FIFO queue',async()=>{
  let active=0, peak=0; const order=[];
  const run=createService({lookup,ask:async job=>{
    peak=Math.max(peak,++active);order.push(job.key);
    await delay(15); active--;return answer(job);
  }});
  const data=await Promise.all(jobs.map(job=>run(job)));
  assert.equal(peak,3);
  assert.deepEqual(order,jobs.map(j=>j.key));
  assert.deepEqual(data.map(x=>JSON.parse(x.content).title),jobs.map(j=>j.source));
});
test('five simultaneous duplicates, shared cache across two instances, refresh, TTL and grade',async()=>{
  const store=new Map();let calls=0,time=0;
  const opts={lookup,now:()=>time,cache:async()=>store,ask:async job=>{calls++;return answer(job)}};
  const run=createService(opts);
  await Promise.all(jobs.map(()=>run(jobs[0])));
  assert.equal(calls,1);
  const second=createService(opts);
  assert.equal((await second(parseJob('физик'))).cached,true);
  assert.equal(calls,1);
  await second(jobs[0],true);
  await second(parseJob('Senior физик'));
  time+=6*3600000+1;
  await second(jobs[0]);
  assert.equal(calls,4);
});
test('malformed provider reply switches to backup, validation before cache',async()=>{
  const seen=[];
  const run=createService({lookup,ask:async(job,_,provider)=>{
    seen.push(provider);
    return provider==='vireonix'?'no profile data':answer(job);
  }});
  assert.equal((await run(jobs[0])).provider,'nemotron');
  assert.equal((await run(jobs[0])).cached,true);
  assert.deepEqual(seen,['vireonix','nemotron']);
});
test('429 pauses primary, provider outage not cached, cache service optional',async()=>{
  let calls=0, recovered=false;
  const run=createService({lookup,cache:async()=>{throw Error()},ask:async(job,_,provider)=>{
    if(provider==='vireonix'){calls++;throw Object.assign(Error(),{status:429})}
    if(!recovered)throw Error();
    return answer(job);
  }});
  await assert.rejects(run(jobs[0]),{status:429});
  recovered=true;
  assert.equal((await run(jobs[0])).provider,'nemotron');
  assert.equal(calls,1);
});
test('queue overflow and wait timeout release pending jobs',async()=>{
  const run=createService({slots:1,maxWaiting:1,waitMs:10,lookup,ask:async job=>{await delay(35);return answer(job)}});
  const first=run(jobs[0]);
  await Promise.all([assert.rejects(run(jobs[1]),{status:503}),assert.rejects(run(jobs[2]),{status:503})]);
  await first;
  assert.equal((await run(jobs[1])).provider,'vireonix');
});

test('backup permission error is cooled down, short primary retry can recover',async()=>{
  const seen=[];
  const run=createService({lookup,ask:async(job,_,provider,retry)=>{
    seen.push(provider);
    if(provider==='nemotron') throw Object.assign(Error(),{status:403});
    if(!retry)throw Object.assign(Error(),{status:502});
    return answer(job);
  }});
  for(const job of jobs.slice(0,2)) assert.equal((await run(job)).provider,'vireonix');
  assert.equal(seen.filter(x=>x==='nemotron').length,1);
});
