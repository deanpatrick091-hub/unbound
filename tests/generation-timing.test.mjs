import test from 'node:test';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {CHAT_RESPONSE_POLICIES,chatResponseMode} from '../lib/chat/response-policy.ts';

const modules={
 '@/lib/ai/discovery':`export async function getAvailableModel(id){return {id,maxOutputTokens:16384}};export async function getAvailableModels(){return []};export async function getFirstAvailableModels(){return []};export function invalidateModelCache(){}`,
 '@/lib/ai/providers':`export function getProviderConfig(provider){return provider==='gemini'?{kind:'gemini'}:{kind:'openai-compatible'}};export function providerNotConfiguredMessage(){return 'Unavailable'}`,
 '@/lib/ai/openai-compatible':`export async function* streamOpenAICompatible(){yield {type:'text',text:'Ready'};yield {type:'done'}}`,
 '@/lib/gemini/stream':`export async function* streamGemini(){yield {type:'text',text:'Ready'};yield {type:'done'}}`,
};
registerHooks({resolve(specifier,context,next){return modules[specifier]?{url:'data:text/javascript,'+encodeURIComponent(modules[specifier]),shortCircuit:true}:next(specifier,context)}});
const {streamWithFallback}=await import('../lib/ai/generate.ts');

test('all chat providers use the same deadlines and fast answers finish immediately',async()=>{
 for(const provider of ['gemini','groq','openrouter','kilo','cohere']){
  for(const mode of ['short','detailed']){
   const original=globalThis.setTimeout;const scheduled=[];
   globalThis.setTimeout=(callback,ms,...args)=>{scheduled.push(ms);return original(callback,ms,...args)};
   try{
    const events=[];
    for await(const event of streamWithFallback({model:provider+':test/free',systemInstruction:'Help',turns:[{role:'user',content:'Hello'}],chatResponseMode:mode}))events.push(event);
    assert.deepEqual(scheduled,[CHAT_RESPONSE_POLICIES[mode].totalMs,CHAT_RESPONSE_POLICIES[mode].firstTextMs]);
    assert.deepEqual(events.map(event=>event.type),['text','done']);
   }finally{globalThis.setTimeout=original}
  }
 }
});

test('chat profiles do not alter existing Build timeouts',async()=>{
 const original=globalThis.setTimeout;const scheduled=[];
 globalThis.setTimeout=(callback,ms,...args)=>{scheduled.push(ms);return original(callback,ms,...args)};
 try{
  for await(const event of streamWithFallback({model:'openrouter:test/free',systemInstruction:'Help',turns:[{role:'user',content:'Hello'}],longRunning:true}))assert.ok(event);
  assert.deepEqual(scheduled,[285000,120000]);
 }finally{globalThis.setTimeout=original}
});

test('large and explicitly detailed requests receive more time and output capacity',()=>{
 assert.equal(chatResponseMode('Hello'),'short');
 assert.equal(chatResponseMode('x'.repeat(4000)),'detailed');
 assert.equal(chatResponseMode('Explain this in detail'),'detailed');
 assert.equal(chatResponseMode('Write a full implementation'),'detailed');
 assert.ok(CHAT_RESPONSE_POLICIES.short.totalMs<=45000);
 assert.ok(CHAT_RESPONSE_POLICIES.short.firstTextMs<=8000);
 assert.ok(CHAT_RESPONSE_POLICIES.detailed.totalMs<300000);
 assert.ok(CHAT_RESPONSE_POLICIES.detailed.maxTokens>CHAT_RESPONSE_POLICIES.short.maxTokens);
});
