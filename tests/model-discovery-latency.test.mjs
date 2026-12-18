import test from 'node:test';
import assert from 'node:assert/strict';
import {getAvailableModel,invalidateModelCache} from '../lib/ai/discovery.ts';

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
