// One-off server-side check. Never print credentials, provider bodies or result URLs.
import {agnesVideoConfig,generateAgnesVideo,AGNES_VIDEO_MODEL} from '../lib/videos/agnes.ts';
import {selectedVideoProvider} from '../lib/videos/provider.ts';
import {boundedText} from '../lib/integrations/server.ts';
const origin='https://apihub.agnes-ai.com';
const key=process.env.AGNES_API_KEY?.trim();
const output=value=>console.log('VIDEO_DIAG',JSON.stringify(value));
output({phase:'configuration',agnesKeyPresent:!!key,keyFormatValid:!!key&&!/\s/.test(key),agnesConfigured:!!agnesVideoConfig(),selectedProvider:selectedVideoProvider(),hfTokenPresent:!!process.env.HF_TOKEN?.trim(),hfFreeTierConfirmed:process.env.HUGGINGFACE_FREE_TIER_CONFIRMED==='true',comfyEnabled:process.env.COMFYUI_VIDEO_ENABLED==='true',baseOverridePresent:!!process.env.AGNES_API_BASE_URL?.trim()});
if(process.argv.includes('--live')&&key&&!/\s/.test(key)){
 const originalFetch=globalThis.fetch;
 try{
  const catalog=await originalFetch(origin+'/v1/models',{headers:{Authorization:'Bearer '+key},signal:AbortSignal.timeout(30000),redirect:'error',cache:'no-store'});
  let modelListed=false;
  if(catalog.ok){const json=JSON.parse(await boundedText(catalog,2000000));modelListed=Array.isArray(json.data)&&json.data.some(item=>item.id===AGNES_VIDEO_MODEL);}
  else await catalog.body?.cancel();
  output({phase:'authentication',status:catalog.status,modelListed});
 }catch(error){output({phase:'authentication',networkFailure:true,timeout:['AbortError','TimeoutError'].includes(error?.name)});}
 const previousBase=process.env.AGNES_API_BASE_URL;
 process.env.AGNES_API_BASE_URL=origin+'/v1';
 globalThis.fetch=async(input,options)=>{
  const response=await originalFetch(input,options);
  if(String(input)===origin+'/v1/videos'){
   let queueFull=false;
   if(!response.ok){try{const json=JSON.parse(await boundedText(response.clone(),100000));const code=typeof json?.code==='string'?json.code:json?.error?.code;const message=typeof json?.message==='string'?json.message:json?.error?.message;queueFull=/video[\s_-]*(queue|query)[\s_-]*full|video (queue|query) is full/i.test([code,message].filter(v=>typeof v==='string').join(' '));}catch{/* Only a boolean classification is reported. */}}
   output({phase:'create',status:response.status,queueFull});
  }
  return response;
 };
 const started=Date.now();
 try{
  const result=await generateAgnesVideo('A red paper boat floating slowly on a calm pond in daylight.','16:9',AbortSignal.timeout(270000));
  output({phase:'result',completed:true,bytes:result.bytes.length,validMp4:true,elapsedMs:Date.now()-started});
 }catch(error){output({phase:'result',completed:false,status:error?.httpResponse?.status??null,timeout:['AbortError','TimeoutError'].includes(error?.name),elapsedMs:Date.now()-started});}
 finally{globalThis.fetch=originalFetch;if(previousBase===undefined)delete process.env.AGNES_API_BASE_URL;else process.env.AGNES_API_BASE_URL=previousBase;}
}
