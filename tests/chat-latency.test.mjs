import test from 'node:test';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';

const modules={
 '@/lib/auth/session':'export async function getSession(){return globalThis.chatLatency.session}',
 '@/lib/limits/consume':'export async function consumeRequest(){return globalThis.chatLatency.limit}',
 '@/lib/data/account':`export async function getDefaultModelFor(){const f=globalThis.chatLatency;f.defaults++;if(f.rejectDefault)throw Error('Unnecessary default lookup');return 'openrouter:preferred/free'}`,
 '@/lib/ai/generate':`export async function* streamWithFallback(options){globalThis.chatLatency.generations.push(options);yield {type:'text',text:'Reply'};yield {type:'done'}}`,
 '@/lib/data/conversations':`
 export async function getConversation(){const f=globalThis.chatLatency;return f.missing?null:{id:f.id,model:f.storedModel}};
 export async function createConversation(db,input){const f=globalThis.chatLatency;f.creates++;return {id:f.id,model:input.model}};
 export async function insertMessage(db,row){const f=globalThis.chatLatency;if(f.failUser&&row.role==='user')throw Error('Storage unavailable');f.messages.push(row);return {id:f.id}};
 export async function listRecentMessages(){const f=globalThis.chatLatency;f.historyReads++;return f.messages};
 export async function updateConversationModel(){globalThis.chatLatency.modelUpdates++};
 export async function insertUsage(){};
 `,
};
registerHooks({resolve(specifier,context,next){return modules[specifier]?{url:'data:text/javascript,'+encodeURIComponent(modules[specifier]),shortCircuit:true}:next(specifier,context)}});
const {POST}=await import('../app/api/chat/route.ts');
const id='11111111-1111-4111-8111-111111111111';
const chosen='openrouter:chosen/free';
function setup(){return globalThis.chatLatency={id,session:{supabase:{},user:{id:'owner'}},limit:{allowed:true},storedModel:chosen,messages:[],generations:[],defaults:0,creates:0,historyReads:0,modelUpdates:0}}
const request=body=>new Request('https://unbound.example/api/chat',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
async function send(body){const response=await POST(request(body));const text=await response.text();assert.equal(response.status,200,text);return text.trim().split('\n').map(line=>JSON.parse(line))}

test('a selected-model first turn bypasses preferences and the empty history read',async()=>{
 const f=setup();f.rejectDefault=true;
 const events=await send({content:'Hello',model:chosen});
 assert.equal(f.defaults,0);assert.equal(f.historyReads,0);
 assert.equal(f.creates,1);assert.equal(f.messages[0].role,'user');assert.equal(f.messages[1].role,'assistant');
 assert.equal(f.generations[0].model,chosen);
 assert.deepEqual(f.generations[0].turns,[{role:'user',content:'Hello'}]);
 assert.equal(events.at(-1).type,'done');
});

test('existing chats preserve DB context and update a changed model',async()=>{
 const f=setup();f.rejectDefault=true;
 f.messages=[{role:'user',content:'Earlier question'},{role:'assistant',content:'Earlier reply',status:'complete'}];
 await send({conversationId:id,content:'Follow up',model:'openrouter:another/free',history:[{role:'user',content:'Untrusted replacement'}]});
 assert.equal(f.defaults,0);assert.equal(f.creates,0);assert.equal(f.historyReads,1);assert.equal(f.modelUpdates,1);
 assert.deepEqual(f.generations[0].turns.map(t=>t.content),['Earlier question','Earlier reply','Follow up']);
});

test('retry loads the pending DB turn without inserting another user message',async()=>{
 const f=setup();f.messages=[{role:'user',content:'Pending question'}];
 await send({conversationId:id,retry:true});
 assert.equal(f.defaults,0);assert.equal(f.historyReads,1);
 assert.equal(f.messages.filter(m=>m.role==='user').length,1);
 assert.deepEqual(f.generations[0].turns,[{role:'user',content:'Pending question'}]);
});

test('missing or malformed selections still use the saved default',async()=>{
 for(const model of [undefined,'invalid model']){
  const f=setup();await send({content:'Hello',model});
  assert.equal(f.defaults,1);assert.equal(f.generations[0].model,'openrouter:preferred/free');
 }
});

test('storage failure preserves ephemeral history and current prompt',async()=>{
 const f=setup();f.failUser=true;
 const events=await send({content:'Follow up',model:chosen,history:[{role:'user',content:'Earlier'},{role:'assistant',content:'Reply'}]});
 assert.equal(events[0].persisted,false);
 assert.deepEqual(f.generations[0].turns.map(t=>t.content),['Earlier','Reply','Follow up']);
});

test('authentication, missing conversations and usage limits still block generation',async()=>{
 let f=setup();f.session.user=null;assert.equal((await POST(request({content:'Hello',model:chosen}))).status,401);assert.equal(f.generations.length,0);
 f=setup();f.missing=true;assert.equal((await POST(request({content:'Hello',conversationId:id,model:chosen}))).status,404);assert.equal(f.generations.length,0);
 f=setup();f.limit={allowed:false,reason:'rate_limited',message:'Wait'};assert.equal((await POST(request({content:'Hello',model:chosen}))).status,429);assert.equal(f.generations.length,0);assert.equal(f.creates,0);
});

test('short and detailed prompts receive provider-independent response budgets',async()=>{
 for(const model of ['openrouter:chosen/free','gemini:chosen']){
  let f=setup();await send({content:'Hello',model});
  assert.equal(f.generations[0].chatResponseMode,'short');assert.equal(f.generations[0].maxTokens,4096);
  f=setup();await send({content:'Give a comprehensive explanation of this design.',model});
  assert.equal(f.generations[0].chatResponseMode,'detailed');assert.equal(f.generations[0].maxTokens,8192);
  f=setup();await send({content:'Detailed requirements: '+ 'x'.repeat(4000),model});
  assert.equal(f.generations[0].chatResponseMode,'detailed');
 }
});
