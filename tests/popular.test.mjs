import test from 'node:test';
import assert from 'node:assert/strict';
import {parseJob} from '../lib/analysis.mjs';
import {createService} from '../lib/service.mjs';
import {withPopularProfiles} from '../lib/popular.mjs';
import {createProfileStore} from '../lib/profile-store.mjs';
import {analyzeProfession,clearAnalysisCache} from '../api.js';

const job=parseJob('Флорист');
const example={
  valid:true,title:'Флорист',industry:'Флористика',salary:[40000,53000,70000],
  ai:[['Оценить спрос на букеты','Прогноз спроса',10,55],['Рассчитать расход упаковки','Учёт материалов',5,60],['Составить описания букетов','Текстовый помощник',10,55]],
  human:[['Подрезать стебли цветов','Точная работа руками',20,0],['Собрать букет','Ручная работа',40,0],['Согласовать заказ','Общение с клиентом',15,5]],
  forecast:'Станет проще предсказывать спрос на сезонные цветы.',
};
const data=(raw=example)=>({content:JSON.stringify(raw),provider:'vireonix'});
const unavailable=async()=>{throw Object.assign(Error('offline'),{status:502})};

function setup() {
  const files=new Map();
  let rev=0, clock=Date.UTC(2026,11,21);
  const storage={
    async read(key) { return structuredClone(files.get(key)); },
    async write(key,value,etag) {
      if (files.get(key)?.etag!==etag) return false;
      files.set(key,{value:structuredClone(value),etag:String(++rev)});
      return true;
    },
  };
  return {files,storage,advance:n=>clock+=n*86400000,
    wrap:(fn=async()=>data())=>withPopularProfiles(fn,{storage,now:()=>clock})};
}
test('fifth search promotes a validated result, works in a new instance after cache expiration',async()=>{
  const {wrap,advance,files}=setup();
  let calls=0;
  const search=wrap(createService({lookup:async()=>null,ask:async()=>{calls++;return data().content}}));
  for (const q of ['Флорист',' ФЛОРИСТ ','флорист','флорист']) {
    assert.equal((await search(parseJob(q))).savedAt,undefined);
  }
  assert.equal(calls,1);
  const fifth=await search(job);
  assert.ok(fifth.savedAt);
  assert.equal(files.size,1);
  const [[key,{value}]]=files;
  assert.match(key,/^[a-f0-9]{64}$/);
  assert.deepEqual(Object.keys(value).sort(),['sample','savedAt']);
  advance(90);
  assert.deepEqual(await wrap(unavailable)(job),fifth);
  await assert.rejects(wrap(unavailable)(parseJob('Senior флорист')),{status:502});
  await assert.rejects(wrap(unavailable)(parseJob('Флорист-декоратор')),{status:502});
});
test('simultaneous searches count individually but share model work, including across storage conflicts',async()=>{
  const {wrap}=setup();
  let requests=0;
  const search=wrap(async()=>{requests++;return data()});
  const replies=await Promise.all(Array.from({length:5},()=>search(job)));
  assert.equal(requests,1);
  assert.ok(replies.every(x=>x.savedAt));
  const other=setup();
  await Promise.all(Array.from({length:5},()=>other.wrap()(job)));
  assert.ok((await other.wrap(unavailable)(job)).savedAt);
});
test('rolling seven-day window, session hits, no count for refresh or transport retries',async()=>{
  const {wrap,advance,files}=setup();
  const search=wrap();
  await search(job);advance(6);
  await search(job);await search(job);advance(1);
  for (let i=0;i<5;i++) {
    await search(job,true);
    await search(job,false,{retry:true});
  }
  const revisit=()=>wrap(unavailable)(job,false,{revisit:true});
  assert.equal(await revisit(),undefined);
  assert.equal(await revisit(),undefined);
  assert.equal([...files.values()][0].value.hits.length,4);
  assert.ok((await revisit()).savedAt);
});
test('dictionary hits alone do not create an analysis, next valid answer can fill outstanding demand',async()=>{
  const {wrap,files}=setup();
  const noModel=wrap(async()=>{throw Object.assign(Error('offline'),{reference:'Q123'})});
  for (let i=0;i<5;i++) await assert.rejects(noModel(job));
  assert.equal([...files.values()][0].value.sample,null);
  assert.ok((await wrap()(job,true)).savedAt);
});
test('bad, unrelated and untrusted responses cannot create or replace a stored analysis',async()=>{
  const {wrap,files,advance}=setup();
  const bad=[{valid:false},{...example,title:'Флорист-дизайнер'},
    {...example,ai:[]},{...example,grade:'Junior'},{...example,forecast:'www.example.com'}];
  for (const raw of bad) await wrap(async()=>data(raw))(job);
  assert.equal(files.size,0);
  const visit=await wrap(unavailable)(job,false,{revisit:true,content:data().content});
  assert.ok(!visit);
  assert.equal(files.size,0);
  const search=wrap(async()=>data({...example,privateNote:'omitted',skills:[]}));
  await Promise.all(Array.from({length:5},()=>search(job)));
  const old=await search(job);
  assert.doesNotMatch(old.content,/privateNote|omitted/);
  for(const raw of bad) {
    const fallback=await wrap(async()=>data(raw))(job,true);
    assert.ok(fallback.refreshFailed);
    assert.equal(fallback.content,old.content);
  }
  assert.equal((await wrap(unavailable)(job,true)).content,old.content);
  advance(1);
  const fresh=await wrap(async()=>data({...example,salary:[42000,55000,73000]}))(job,true);
  assert.ok(fresh.savedAt>old.savedAt);
  assert.equal(JSON.parse((await wrap(unavailable)(job)).content).salary[1],55000);
});
test('storage is optional and private files expire only before promotion',async()=>{
  const {wrap,storage}=setup();
  storage.write=unavailable;
  assert.deepEqual(await wrap()(job),data());
  storage.read=unavailable;
  assert.deepEqual(await wrap()(job),data());
  const writes=[];
  const files=createProfileStore({
    async get(path,opts){
      assert.equal(opts.useCache,false);
      assert.equal(opts.access,'private');
      return {statusCode:200,blob:{etag:'e1'},stream:Response.json({hits:[1]}).body};
    },
    async put(path,body,options){writes.push({path,body,options})},
  });
  assert.deepEqual(await files.read('key'),{etag:'e1',value:{hits:[1]}});
  await files.write('key',{hits:[1]});
  await files.write('key',{savedAt:1},'e1');
  assert.equal(writes[0].options.ttlDays,7);
  assert.equal(writes[0].options.allowOverwrite,false);
  assert.equal(writes[1].options.ifMatch,'e1');
  assert.equal(writes[1].options.access,'private');
  assert.equal(writes[1].options.ttlDays,undefined);
});
test('the fifth deliberate search in the same tab can save a profile without more model calls',async t=>{
  const {wrap}=setup();
  let calls=0;
  const search=wrap(async()=>{calls++;return data()});
  globalThis.window={location:{protocol:'https:',hostname:'site.test'}};
  t.after(()=>{delete globalThis.window;clearAnalysisCache()});
  t.mock.method(globalThis,'fetch',async(url,options)=>{
    assert.equal(url,'/api/analyze');
    const body=JSON.parse(options.body);
    const result=await search(parseJob(body.query),body.refresh,{revisit:body.revisit});
    if (!result) return new Response(null,{status:204});
    return Response.json({...result,choices:[{message:{content:result.content}}]},
      {headers:{'X-Analysis-Managed':'1'}});
  });
  for(let i=0;i<4;i++)assert.equal((await analyzeProfession('Флорист')).savedAt,undefined);
  const fifth=await analyzeProfession('Флорист');
  assert.equal(fifth._meta.mode,'library');
  clearAnalysisCache();
  assert.equal((await analyzeProfession('флорист')).salary.median,53000);
  assert.equal(calls,1);
});
test('a conditional retry reconciles quoted ETags but never switches to a newer file without reading its contents',async()=>{
  let rev='abc';
  const files=createProfileStore({
    async get(){return {statusCode:200,blob:{etag:'"abc"'},stream:Response.json({hits:[1]}).body}},
    async head(){return {etag:rev}},
    async put(){throw new Error('Precondition failed: ETag mismatch.')},
  });
  assert.equal(await files.write('key',{},'old'),false);
  assert.equal((await files.read('key',true)).etag,'abc');
  rev='xyz';
  assert.equal((await files.read('key',true)).etag,'"abc"');
});
