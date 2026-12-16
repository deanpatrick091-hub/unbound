// Explicit diagnostic only. No keys, prompts, result URLs or provider bodies are printed.
import {agnesVideoConfig,generateAgnesVideo,AGNES_VIDEO_MODEL} from '../lib/videos/agnes.ts';
const configured=!!agnesVideoConfig();
console.log('AGNES_VIDEO_CHECK',JSON.stringify({configured,model:AGNES_VIDEO_MODEL}));
if(process.argv.includes('--live')&&configured){
 try{
  const result=await generateAgnesVideo('A red paper boat floating slowly on a calm pond in daylight.','16:9',AbortSignal.timeout(270000));
  console.log('AGNES_VIDEO_CHECK',JSON.stringify({completed:true,model:result.model,bytes:result.bytes.length,validMp4:true}));
 }catch(error){
  console.log('AGNES_VIDEO_CHECK',JSON.stringify({completed:false,status:error?.httpResponse?.status??null,timeout:['AbortError','TimeoutError'].includes(error?.name)}));
 }
}
