import {spawnSync} from 'node:child_process';
import {existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync} from 'node:fs';
import {basename, join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {adaptScript, capabilityProfile} from '../../orchestrator/production-input.ts';
import {canonical} from '../../orchestrator/runtime.ts';
import {object, requireValid, sha256} from '../s01/input.ts';
import {loadPinnedArtifact} from '../s02/input.ts';
import {castVoicePlan, deliveryProfiles, technicalSpeechQa, voiceCacheKey, voices} from './voice-engine.ts';
import {tool} from './media.ts';

const providerPin='aa49a51c1761914c26618f3ff46655881a38a4926584981530357397ec221d4e';
const modelRoot=resolve('output/r09.2-b02/voice-casting');
const python=join(modelRoot,'.venv/Scripts/python.exe');
const bridge=fileURLToPath(new URL('./vieneu-local.py',import.meta.url));
const kokoroRoot=resolve('output/voice/kokoro');
const kokoroLock=join(kokoroRoot,'runtime-lock.json');
const kokoroBridge=fileURLToPath(new URL('./kokoro-local.py',import.meta.url));
const registry={
  vieneu:{status:'LOCAL_PINNED',languages:['vi-VN'],model:'b5daee790bf7f94da74232259b4d8388dd2b80a7',
    codec:'ceff0d0749bfb3fa2d61149794ec6feef0d1e1ae',sdk:'3.8.7',backend:'ONNX FP32 CPU',
    license:'Apache-2.0; retain model notices',pace:[1]},
  kokoro:{status:existsSync(kokoroLock)?'LOCAL_PINNED':'INSTALL_REQUIRED',languages:['en-US','en-GB'],
    model:'Kokoro-82M v1.0 ONNX INT8 (model-files-v1.1)',sdk:'0.6.1',backend:'ONNX CPU',
    license:'Kokoro model Apache-2.0; retain model notices',pace:[.75,1.25]},
  piper:{status:'PROPOSED_FALLBACK',languages:['en-US','en-GB'],license:'Per voice model card and training chain'},
};

function main(){
  const [command,path,runId,option,...rest]=process.argv.slice(2);
  if(command==='profile'&&!path){console.log(JSON.stringify({...capabilityProfile,voiceLibrary:voices,voiceProviders:registry,
    voiceRouting:{defaultEnglishLocale:'en-US',deliveryProfiles},
    speechQuality:{asr:'NOT_VERIFIED',pronunciation:'NOT_VERIFIED',prosody:'NOT_VERIFIED'}},null,2));return;}
  requireValid((command==='plan'||command==='run')&&path&&runId&&/^[a-z0-9][a-z0-9-]{0,48}$/.test(runId)&&!rest.length,
    'Usage: voice:run -- plan|run <SPP.json> <run-id> [--sample|S01-pin.json]; or profile');
  const sample=option==='--sample';
  requireValid(command==='plan'||option,'Rendering requires an approved S01 pin or explicit test sample mode');
  const brief=adaptScript(basename(path),readFileSync(path));
  requireValid(brief.reference.format==='SPP-1.0','Voice engine needs an SPP-1.0 voice plan');
  const sourcePin=option&&!sample?JSON.parse(readFileSync(option,'utf8')):null;
  const approved=sourcePin?loadPinnedArtifact(resolve('output'),sourcePin,'S01','Script',2).document:undefined;
  if(approved){
    const validation=object(approved.validation,'Script validation');
    requireValid(validation.reviewFingerprint===sourcePin.reviewFingerprint&&validation.semantic==='REVIEW_RECORDED'&&
      object(validation.handoff,'Script handoff').ready===true,'S01 must have matching creative approval');
  }
  const segments=castVoicePlan(brief.metadata.voicePlan,approved);
  const dir=resolve('output/voice',runId);
  const results=segments.map(segment=>{
    if(brief.status!=='READY')return {segment,status:'BLOCKED',reason:'SPP capability preflight did not pass'};
    const english=segment.voice.provider==='kokoro';
    if(english&&!existsSync(kokoroLock))return {segment,status:'BLOCKED',reason:'Kokoro runtime lock is missing'};
    if((!english&&segment.pace!==1)||segment.direction.tone!=='neutral'||segment.direction.emotion!=='neutral'){
      return {segment,status:'BLOCKED',reason:'Preset prosody required; VieNeu supports natural pace only'};
    }
    if(command==='plan')return {segment,status:'PLANNED'};
    const takeValue=object(brief.metadata.voicePlan,'Voice plan').takes;
    const takes=takeValue===undefined?{}:object(takeValue,'Segment takes');
    const take=Object.hasOwn(takes,segment.id)?takes[segment.id]:0;
    requireValid(typeof take==='number'&&Number.isSafeInteger(take)&&take>=0,'Invalid segment take');
    const provider=english?registry.kokoro:registry.vieneu;
    const adapter=english?kokoroBridge:bridge;
    const modelPin=english?sha256(readFileSync(kokoroLock)):providerPin;
    const key=voiceCacheKey(segment,sha256(canonical({providerPin:modelPin,bridge:sha256(readFileSync(adapter)),provider})),take);
    const cacheRoot=resolve('output/voice/cache'), cache=join(cacheRoot,key);
    const wav=join(cache,'voice.wav'), receipt=join(cache,'receipt.json');
    let cacheHit=false;
    try{
      if(existsSync(cache)){
        cacheHit=true;
      }else{
        const interpreter=english?join(kokoroRoot,'.venv/Scripts/python.exe'):python;
        requireValid(existsSync(interpreter),'Pinned offline voice environment is missing');
        mkdirSync(cacheRoot,{recursive:true});
        const tmp=mkdtempSync(join(cacheRoot,'take-'));
        try{
          const candidate=join(tmp,'voice.wav');
          const raw=english?join(tmp,'native.wav'):candidate;
          const run=spawnSync(interpreter,[adapter,english?kokoroRoot:modelRoot,raw],{input:JSON.stringify({text:segment.text,preset:segment.voice.preset,
            pace:segment.pace,language:segment.language.toLowerCase(),providerPin:modelPin}),encoding:'utf8',timeout:180_000,windowsHide:true});
          requireValid(run.status===0,run.error?.message||run.stderr.slice(-1800)||'Local voice generation failed');
          if(english)tool('ffmpeg',['-v','error','-xerror','-i',raw,'-ar','48000','-ac','2','-c:a','pcm_s16le',candidate]);
          const bytes=readFileSync(candidate);requireValid(technicalSpeechQa(bytes).technical==='PASS','Generated speech failed technical QA');
          const metrics=english?JSON.parse(readFileSync(join(tmp,'native.json'),'utf8')):undefined;
          writeFileSync(join(tmp,'receipt.json'),JSON.stringify({key,sha256:sha256(bytes),metrics}),{flag:'wx'});
          try{renameSync(tmp,cache);}catch(error){
            if(!existsSync(cache))throw error;
            cacheHit=true;
          }
        }finally{rmSync(tmp,{recursive:true,force:true});}
      }
      const bytes=readFileSync(wav),qa=technicalSpeechQa(bytes);
      const cached=JSON.parse(readFileSync(receipt,'utf8'));
      requireValid(cached.key===key&&sha256(bytes)===cached.sha256,'Voice cache checksum mismatch');
      requireValid(qa.technical==='PASS','Cached speech failed technical QA');
      const digest=sha256(bytes);
      return {segment,status:'TECHNICALLY_VERIFIED',cacheHit,take,qa,inference:cached.metrics??null,
        timeline:{measuredSeconds:qa.seconds,pauseAfterMs:segment.pauseMs},
        importAsset:{provider:'IMPORTED',file:'voice/cache/'+key+'/voice.wav',sha256:digest,
          source:provider.model+' '+segment.voice.preset,license:provider.license},
        provenance:{key,provider,providerPin:modelPin}};
    }catch(error){return {segment,status:'BLOCKED',reason:(error as Error).message};}
  });
  const status=results.some(x=>x.status==='BLOCKED')?'BLOCKED':command==='plan'?'PLANNED':'TECHNICALLY_VERIFIED';
  const result={version:'PFR-1.0',script:brief.reference,capabilityProfileVersion:'ACP-1.0',scope:sample?'VOICE_SAMPLE':'VOICE_PREFLIGHT',
    status,sourcePin,segments:results,requirements:brief.assessments,
    limitations:['Human pronunciation, naturalness and speaker consistency review pending',
      'English education requires pronunciation review','Pauses are timeline instructions, separate from speech WAV']};
  if(command==='run'){
    mkdirSync(dir,{recursive:true});
    writeFileSync(join(dir,'PFR-1.0.json'),JSON.stringify(result,null,2)+'\n',{flag:'wx'});
  }
  console.log(JSON.stringify(result,null,2));
}
try{main();}catch(error){console.error((error as Error).message);process.exitCode=1;}
