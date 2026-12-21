import {test} from 'node:test';
import assert from 'node:assert/strict';
import {analyzeProfession,clearAnalysisCache} from '../api.js';
import {occupationHint} from '../lib/occupation.mjs';
import {parseJob} from '../lib/analysis.mjs';

test('точное совпадение даёт полный расчёт без сети',async t=>{
  const fetch = t.mock.method(globalThis,'fetch',async()=>{throw new Error('offline')});
  for (const q of ['полицейский',' Полицейская ', 'СОТРУДНИК ПОЛИЦИИ', 'полицеский','полицейский ППС']) {
    const p = await analyzeProfession(q);
    assert.equal(p.profession.normalized_title,'Полицейский');
    assert.equal(p._meta.mode,'offline');
    assert.equal(p.salary.median,54375);
    assert.equal(p.ai_tasks.length,4);
    assert.equal(p.human_tasks.length,4);
    assert.equal(p.weights.reduce((n,[v])=>n+v,0),100);
    assert.equal(p.replacement_risk_percent,Math.round(p.weights.reduce((n,[v,part])=>n+v*part,0)/100));
    assert.equal(p.replacement_risk_percent,20);
    assert.ok(p.recommended_skills.length>=4);
    assert.match(p.salary.source.url,/^https:\/\/finder\.work\//);
  }
  assert.equal(fetch.mock.callCount(),0);
});

test('при ошибке обновления профиль доступен, соседняя специальность не подменяется',async t=>{
  const initial=await analyzeProfession('полицейский');
  const fetch=t.mock.method(globalThis,'fetch',async()=>new Response(null,{status:502}));
  const updated=await analyzeProfession('полицейский',{bypassCache:true});
  assert.equal(fetch.mock.callCount(),1);
  assert.match(updated._meta.fallbackReason,/502/);
  assert.deepEqual(updated.ai_tasks,initial.ai_tasks);
  assert.deepEqual(updated.salary,initial.salary);
  fetch.mock.mockImplementation(async()=>{throw new TypeError('offline')});
  assert.equal((await analyzeProfession('полицейский',{bypassCache:true})).basis,'profile');
  await assert.rejects(analyzeProfession('полицейский-кинолог'),{code:'NO_PROFILE'});
  await assert.rejects(analyzeProfession('пицца'),{code:'VALIDATION'});
  await assert.rejects(analyzeProfession('полицейский',{signal:AbortSignal.abort()}),{code:'ABORTED'});
});

test('словарный поиск передаёт название с окончанием -ский без грейда',async t=>{
  t.mock.method(globalThis,'fetch',async()=>Response.json({search:[{
    match:{text:'полицейский'},id:'Q42',label:'police officer',description:'occupation'
  }]}));
  const result=await occupationHint(parseJob('старший полицейский'));
  assert.equal(result.label,'police officer');
});

test('последняя успешная оценка переживает перезагрузку только для того же запроса',async t=>{
  const session=new Map();
  globalThis.sessionStorage={getItem:k=>session.get(k),setItem:(k,v)=>session.set(k,v),removeItem:k=>session.delete(k)};
  t.after(()=>{clearAnalysisCache();delete globalThis.sessionStorage});
  const sample={valid:true,title:'Фотограф',industry:'Фотография',salary:[40000,65000,95000],
      ai:[1,2,3,4].map(n=>['Правка '+n,'Фоторедактор',10,60]),
      human:[1,2,3,4].map(n=>['Съёмка '+n,'Общение',15,5])};
  const fetch=t.mock.method(globalThis,'fetch',async()=>Response.json({choices:[{message:{content:JSON.stringify(sample)}}]}));
  await analyzeProfession('Фотограф');
  fetch.mock.mockImplementation(async()=>{throw new TypeError('offline')});
  const fresh=await import('../api.js?reload');
  const r=await fresh.analyzeProfession('фотограф');
  assert.equal(r._meta.mode,'cache');
  assert.equal(r.salary.median,65000);
  assert.equal(fetch.mock.callCount(),1);
  await assert.rejects(fresh.analyzeProfession('фотограф интерьеров'),{code:'NO_PROFILE'});
  fresh.clearAnalysisCache();
  assert.equal((await fresh.analyzeProfession('Фотограф'))._meta.mode,'offline');
});

test('дополнительные профили работают без Интернета и не используют отраслевые зарплаты',async t=>{
  const {extraProfiles}=await import('../lib/extra-profiles.mjs');
  t.mock.method(globalThis,'fetch',async()=>{throw new TypeError('offline')});
  const titles=new Set(),tasks=new Set();
  for(const entry of extraProfiles) {
    for(const alias of entry.names){
      const p=await analyzeProfession(alias);
      assert.equal(p.basis,'profile');
      assert.equal(p.profession.normalized_title,entry.title);
      assert.equal(p.salary.median,null);
      assert.equal(p.weights.length,6);
      titles.add(p.profession.normalized_title);
      tasks.add(JSON.stringify(p.ai_tasks));
    }
  }
  assert.equal(titles.size,extraProfiles.length);
  assert.equal(tasks.size,extraProfiles.length);
});
