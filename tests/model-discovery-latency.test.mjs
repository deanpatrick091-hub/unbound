import test from 'node:test';
import assert from 'node:assert/strict';
import {getAvailableModel,getFirstAvailableModels,invalidateModelCache} from '../lib/ai/discovery.ts';

test('Auto avoids all catalogs; explicit selection fetches only its provider and rejects paid models',async()=>{
 const originalFetch=globalThis.fetch;
 const saved={OPENROUTER_API_KEY:process.env.OPENROUTER_API_KEY,GEMINI_API_KEY:process.env.GEMINI_API_KEY};
 process.env.OPENROUTER_API_KEY='test';process.env.GEMINI_API_KEY='test';
 const urls=[];invalidateModelCache();
 globalThis.fetch=async url=>{urls.push(String(url));assert.equal(String(url),'https://openrouter.ai/api/v1/models');return Response.json({data:[{id:'latency/free',pricing:{prompt:'0',completion:'0'}},{id:'latency/paid',pricing:{prompt:'1',completion:'1'}}]})};
 try{
  assert.equal((await getAvailableModel('openrouter:openrouter/free')).id,'openrouter:openrouter/free');
  assert.deepEqual(urls,[]);
  assert.equal((await getAvailableModel('openrouter:latency/free')).id,'openrouter:latency/free');
  assert.deepEqual(urls,['https://openrouter.ai/api/v1/models']);
  assert.equal(await getAvailableModel('openrouter:latency/paid'),undefined);
  delete process.env.OPENROUTER_API_KEY;
  assert.equal(await getAvailableModel('openrouter:openrouter/free'),undefined);
 }finally{
  globalThis.fetch=originalFetch;invalidateModelCache();
  for(const [key,value]of Object.entries(saved)){if(value===undefined)delete process.env[key];else process.env[key]=value}
 }
});

test('quick fallback uses a ready free catalog while unrelated providers are still loading',async()=>{
 const originalFetch=globalThis.fetch;
 const previous=process.env.OPENROUTER_API_KEY;
 process.env.OPENROUTER_API_KEY='test';invalidateModelCache();
 const release=[];
 globalThis.fetch=async url=>String(url).startsWith('https://openrouter.ai/')
  ? Response.json({data:[{id:'quick/free',pricing:{prompt:'0',completion:'0'}},{id:'quick/paid',pricing:{prompt:'1',completion:'1'}}]})
  : new Promise(resolve=>release.push(()=>resolve(Response.json({data:[]}))));
 try{
  const models=await getFirstAvailableModels(model=>model.id.startsWith('openrouter:quick/'),AbortSignal.timeout(500));
  assert.deepEqual(models.map(model=>model.id),['openrouter:quick/free']);
  assert.ok(release.length>0);
  const cancelled=new AbortController();cancelled.abort();
  assert.deepEqual(await getFirstAvailableModels(()=>true,cancelled.signal),[]);
  assert.deepEqual(await getFirstAvailableModels(()=>false,AbortSignal.timeout(20)),[]);
 }finally{
  release.forEach(done=>done());await new Promise(resolve=>setImmediate(resolve));
  globalThis.fetch=originalFetch;invalidateModelCache();
  if(previous===undefined)delete process.env.OPENROUTER_API_KEY;else process.env.OPENROUTER_API_KEY=previous;
 }
});
