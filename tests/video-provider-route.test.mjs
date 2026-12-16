import test from 'node:test';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {VIDEO_QUOTA_MESSAGE} from '../lib/videos/errors.ts';

const modules={
 'next/server':'export function after(callback){globalThis.videoRouteFixture.background.push(callback)}',
 '@/lib/auth/session':'export async function getSession(){return {supabase:globalThis.videoRouteFixture.db,user:globalThis.videoRouteFixture.user}}',
 '@/lib/videos/provider':'export function selectedVideoProvider(){return globalThis.videoRouteFixture.provider};export async function generateVideo(){throw Error("Unexpected generation during route setup")}',
 '@/lib/limits/consume':'export async function consumeRequest(){return {allowed:true}}',
};
registerHooks({resolve(specifier,context,next){return modules[specifier]?{url:'data:text/javascript,'+encodeURIComponent(modules[specifier]),shortCircuit:true}:next(specifier,context);}});
const {createVideos}=await import('../lib/videos/handlers.ts');
function setup(provider){
 const state={provider,user:{id:'owner'},background:[],queries:[],inserted:undefined};
 state.db={from(){
  const query={filters:[],columns:'',select(columns){this.columns=columns;return this},eq(name,value){this.filters.push([name,value]);return this},order(){return this},limit(){return this},in(){return this},insert(row){state.inserted=row;return this},async single(){return {data:{id:'video-job',...state.inserted}}},async maybeSingle(){return {data:{error:VIDEO_QUOTA_MESSAGE,created_at:'2026-01-01T00:00:00Z'}}},then(resolve){return Promise.resolve({data:[]}).then(resolve)}};
  state.queries.push(query);return query;
 }};
 globalThis.videoRouteFixture=state;return state;
}
const request=(origin='https://unbound.example')=>new Request('https://unbound.example/api/videos',{method:'POST',headers:{host:'unbound.example',origin,'content-type':'application/json'},body:JSON.stringify({prompt:'A paper boat',aspectRatio:'9:16'})});

test('Agnes video creation bypasses previous Hugging Face quota failures and records the selected provider',async()=>{
 const state=setup('agnes');const response=await createVideos(request());
 assert.equal(response.status,202);assert.equal(state.inserted.provider,'agnes');assert.equal(state.background.length,1);
 assert.equal(state.queries.some(query=>query.columns==='error,created_at'),false);
});
test('Hugging Face quota guard remains scoped to Hugging Face jobs',async()=>{
 const state=setup('huggingface');const response=await createVideos(request());
 assert.equal(response.status,402);assert.ok(state.queries[0].filters.some(([key,value])=>key==='provider'&&value==='huggingface'));
 assert.equal(state.inserted,undefined);assert.equal(state.background.length,0);
});
test('video creation still rejects anonymous and cross-origin requests',async()=>{
 const state=setup('agnes');assert.equal((await createVideos(request('https://attacker.example'))).status,403);
 state.user=null;assert.equal((await createVideos(request())).status,401);assert.equal(state.inserted,undefined);
});
