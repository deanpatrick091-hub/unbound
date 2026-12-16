import test from 'node:test';
import assert from 'node:assert/strict';
import {agnesVideoConfig,generateAgnesVideo,AGNES_VIDEO_MODEL} from '../lib/videos/agnes.ts';
import {selectedVideoProvider,generateVideo} from '../lib/videos/provider.ts';

function configure(t){
 for(const [name,value] of Object.entries({AGNES_API_KEY:'fixture-key-only',AGNES_API_BASE_URL:'https://apihub.agnes-ai.com/v1',COMFYUI_VIDEO_ENABLED:'false'})){
  const old=process.env[name];process.env[name]=value;
  t.after(()=>{if(old===undefined)delete process.env[name];else process.env[name]=old;});
 }
}
const mp4=()=>{const bytes=Buffer.alloc(24);bytes.write('ftyp',4);return bytes;};

test('Agnes uses the authorised key with pinned API configuration',t=>{
 configure(t);assert.ok(agnesVideoConfig());assert.equal(selectedVideoProvider(),'agnes');
 for(const base of ['http://apihub.agnes-ai.com/v1','https://attacker.example/v1','https://x@y.agnes-ai.com/v1','https://apihub.agnes-ai.com/v1?key=x']){
  process.env.AGNES_API_BASE_URL=base;assert.equal(agnesVideoConfig(),null);
 }
});

test('video dispatch submits Flash once, polls by video_id/model_name, and downloads without credentials',async t=>{
 configure(t);const calls=[];
 t.mock.method(globalThis,'fetch',async(url,init)=>{
  const href=String(url);calls.push(href);assert.equal(init.redirect,'error');
  if(href.endsWith('/v1/videos')){
   assert.equal(init.headers.Authorization,'Bearer fixture-key-only');
   assert.deepEqual(JSON.parse(init.body),{model:AGNES_VIDEO_MODEL,prompt:'A paper boat',seconds:'5',mode:'text',size:'720P',aspect_ratio:'9:16',n:1});
   return Response.json({video_id:'video_123',task_id:'wrong_poll_id'});
  }
  if(href.includes('/agnesapi?')){
   const query=new URL(href).searchParams;assert.equal(query.get('video_id'),'video_123');assert.equal(query.get('model_name'),AGNES_VIDEO_MODEL);
   return Response.json({status:'completed',url:'https://platform-outputs.agnes-ai.space/videos/test.mp4'});
  }
  assert.equal(init.headers,undefined);return new Response(mp4());
 });
 const result=await generateVideo('A paper boat','9:16',AbortSignal.timeout(1000));
 assert.equal(result.model,AGNES_VIDEO_MODEL);assert.equal(result.bytes.length,24);assert.equal(calls.length,3);
});

test('Agnes quota and credential errors do not resubmit or fall back to another provider',async t=>{
 configure(t);
 for(const status of [401,402,403,429,503]){
  let calls=0;t.mock.method(globalThis,'fetch',async()=>{calls++;return new Response('private provider detail',{status});});
  await assert.rejects(generateVideo('A paper boat','16:9',AbortSignal.timeout(1000)),e=>e.httpResponse.status===status&&!e.message.includes('private'));
  assert.equal(calls,1);
 }
});

test('Agnes rejects unsafe media URLs, redirects, invalid MP4 bytes and excessive sizes',async t=>{
 configure(t);
 for(const url of ['http://platform-outputs.agnes-ai.space/x.mp4','https://127.0.0.1/x.mp4','https://platform-outputs.agnes-ai.space.attacker.example/x.mp4','https://x:y@platform-outputs.agnes-ai.space/x.mp4']){
  let calls=0;t.mock.method(globalThis,'fetch',async()=>{calls++;return Response.json(calls===1?{video_id:'video_123'}:{status:'completed',url});});
  await assert.rejects(generateAgnesVideo('A paper boat','16:9',AbortSignal.timeout(1000)));assert.equal(calls,2);
 }
 for(const response of [new Response('html'),new Response(mp4(),{headers:{'content-length':String(25*1024*1024)}}),new Response(null,{status:302,headers:{location:'https://attacker.example'}})]){
  let calls=0;t.mock.method(globalThis,'fetch',async()=>++calls===1?Response.json({video_id:'video_123'}):calls===2?Response.json({status:'completed',url:'https://platform-outputs.agnes-ai.space/test.mp4'}):response);
  await assert.rejects(generateAgnesVideo('A paper boat','16:9',AbortSignal.timeout(1000)));assert.equal(calls,3);
 }
});

test('Agnes queue polling stops when the request is cancelled without submitting again',async t=>{
 configure(t);const controller=new AbortController();let calls=0;
 t.mock.method(globalThis,'fetch',async()=>++calls===1?Response.json({video_id:'video_123'}):Response.json({status:'queued'}));
 const pending=generateAgnesVideo('A paper boat','16:9',controller.signal);
 setTimeout(()=>controller.abort(),30);
 await assert.rejects(pending,e=>e.name==='AbortError');assert.equal(calls,2);
});
