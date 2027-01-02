import {spawnSync} from 'node:child_process';
import {existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync} from 'node:fs';
import {basename, join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {adaptScript, capabilityProfile} from '../../orchestrator/production-input.ts';
import {canonical} from '../../orchestrator/runtime.ts';
import {object, readInput, requireValid, sha256, string} from '../s01/input.ts';
import {loadPinnedArtifact} from '../s02/input.ts';
import {castVoicePlan, deliveryProfiles, matchesPriorVoice, technicalSpeechQa, voiceCacheKey, voices} from './voice-engine.ts';
import {inspectMaster,tool} from './media.ts';
import {decodeWav} from './dsp.ts';
import {detectVoiceIssues,voiceLicenseEligibility} from './voice-director.ts';

import {customIdentity,customProvider,customPython,customRoot} from './custom-voice.ts';

const customBridge=fileURLToPath(new URL('./omnivoice-local.py',import.meta.url));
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
  omnivoice:customProvider,
  piper:{status:'PROPOSED_FALLBACK',languages:['en-US','en-GB'],license:'Per voice model card and training chain'},
};

function main(){
  const [command,path,runId,option,...rest]=process.argv.slice(2);
  if(command==='profile'&&!path){console.log(JSON.stringify({...capabilityProfile,voiceLibrary:voices,voiceProviders:registry,
    voiceRouting:{defaultEnglishLocale:'en-US',deliveryProfiles,voiceLicenseEligibility},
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
  const voicePlan=object(brief.metadata.voicePlan,'Voice plan');
  const runtime=voicePlan.vieneuRuntime===undefined?null:object(voicePlan.vieneuRuntime,'Pinned VieNeu runtime');
  if(runtime){
    requireValid(runtime.root==='runtime/voice/vieneu'&&Object.keys(runtime).length===4,'Unexpected VieNeu runtime shape');
    requireValid(sha256(readFileSync(bridge))===runtime.adapterSha256,'VieNeu adapter checksum mismatch');
    for(const [file,digest] of [['runtime-manifest.json',runtime.manifestSha256],['model-codec-checksums.json',runtime.modelCodecSha256]]){
      requireValid(sha256(readInput(resolve('.'),String(runtime.root)+'/'+file))===digest,'VieNeu runtime pin mismatch: '+file);
    }
  }
  const activeModelRoot=runtime?resolve(String(runtime.root)):modelRoot;
  const activePython=runtime?join(activeModelRoot,'.venv/Scripts/python.exe'):python;
  const revisionReuse=voicePlan.revisionVoiceReport!==undefined;
  const loadReuse=(reusePin:typeof voicePlan.reuseEnglish)=>reusePin===undefined?null:(()=>{
    requireValid(approved&&!sample,'Voice reuse requires a verified current source');
    const ref=object(reusePin,'Prior voice report pin');
    const bytes=readInput(resolve('output'),string(ref.file,'Prior voice report'));
    requireValid(sha256(bytes)===ref.sha256,'Prior voice report checksum mismatch');
    const report=JSON.parse(bytes.toString('utf8'));
    requireValid(report.status==='TECHNICALLY_VERIFIED'&&report.scope==='VOICE_PREFLIGHT'&&Array.isArray(report.segments),'Invalid prior voice report');
    const old=loadPinnedArtifact(resolve('output'),report.sourcePin,'S01','Script',2).document;
    const validation=object(old.validation,'Prior semantic validation');
    requireValid(validation.semantic==='REVIEW_RECORDED'&&validation.reviewFingerprint===report.sourcePin.reviewFingerprint,
      'Prior voice source lacks approval');
    const index=(value:unknown)=>new Map((value as Record<string,unknown>[]).map((row,ordinal)=>[row.id,{...row,ordinal}]));
    if(revisionReuse)requireValid(Array.isArray(old.segments)&&Array.isArray(approved.segments)&&
      old.segments.length===approved.segments.length,'Revision voice reuse requires matching source block counts');
    return {report,old:index(old.segments),current:index(approved.segments)};
  })();
  const previousRevision=loadReuse(voicePlan.revisionVoiceReport);
  const englishOrigin=loadReuse(voicePlan.reuseEnglish);
  const dir=resolve('output/voice',runId);
  const results=segments.map(segment=>{
    if(brief.status!=='READY')return {segment,status:'BLOCKED',reason:'SPP capability preflight did not pass'};
    const english=segment.voice.provider==='kokoro';
    const custom=segment.voice.provider==='omnivoice';
    if(segment.pronunciation?.issues.length)
      return {segment,status:'BLOCKED',reason:'Pronunciation normalization requires review'};
    const reuse=english?(englishOrigin??previousRevision):previousRevision;
    if(english&&!existsSync(kokoroLock))return {segment,status:'BLOCKED',reason:'Kokoro runtime lock is missing'};
    if((!english&&segment.pace!==1)||segment.direction.tone!=='neutral'||segment.direction.emotion!=='neutral'){
      return {segment,status:'BLOCKED',reason:'Preset prosody required; VieNeu supports natural pace only'};
    }
    const wantsReuse=reuse&&(revisionReuse||english)&&!segment.reviewedWav;
    const reviewed=segment.reviewedWav?readInput(resolve('output'),segment.reviewedWav.file):null;
    if(reviewed)requireValid(sha256(reviewed)===segment.reviewedWav!.sha256&&technicalSpeechQa(reviewed).technical==='PASS',
      'Reviewed WAV checksum or technical QA mismatch');
    const identity=custom?customIdentity(segment.voice.id as 'CUSTOM_VN_F01'|'CUSTOM_VN_F02'):null;
    if(command==='plan'&&!wantsReuse)return {segment,status:reviewed?'REVIEWED_WAV_PIN_VERIFIED':'PLANNED'};
    const takeValue=object(brief.metadata.voicePlan,'Voice plan').takes;
    const takes=takeValue===undefined?{}:object(takeValue,'Segment takes');
    const take=Object.hasOwn(takes,segment.id)?takes[segment.id]:0;
    requireValid(typeof take==='number'&&Number.isSafeInteger(take)&&take>=0,'Invalid segment take');
    const provider=custom?registry.omnivoice:english?registry.kokoro:registry.vieneu;
    const adapter=custom?customBridge:english?kokoroBridge:bridge;
    const modelPin=identity?identity.providerPin:english?sha256(readFileSync(kokoroLock)):runtime?String(runtime.modelCodecSha256):providerPin;
    const enginePin=sha256(canonical({providerPin:modelPin,...(!english&&!custom&&runtime?{runtime}:{}),bridge:sha256(readFileSync(adapter)),provider}));
    const prior=wantsReuse?(()=>{
      const current=reuse.current.get(segment.id);
      requireValid(current,'Current reused segment is missing');
      const matches=reuse.report.segments.filter((row: {segment:typeof segment})=>
        matchesPriorVoice(reuse.old.get(row.segment.id),current,row.segment,segment,revisionReuse));
      requireValid(matches.length===1,'No exact verified WAV for source segment '+segment.id);
      const row=matches[0];
      requireValid(row.status==='TECHNICALLY_VERIFIED'&&row.take===take&&row.provenance.providerPin===modelPin&&
        row.provenance.key===voiceCacheKey(row.segment,enginePin,take),'Prior synthesis identity mismatch');
      const file='voice/cache/'+row.provenance.key+'/voice.wav';
      requireValid(row.importAsset.file===file&&sha256(readInput(resolve('output'),file))===row.importAsset.sha256,
        'Prior WAV checksum mismatch');
      return row;
    })():null;
    const key=prior?.provenance.key??voiceCacheKey(segment,enginePin,take);
    const cacheRoot=resolve('output/voice/cache'), cache=join(cacheRoot,key);
    const wav=join(cache,'voice.wav'), receipt=join(cache,'receipt.json');
    let cacheHit=false;
    try{
      if(prior){
        requireValid(existsSync(cache),'Pinned reuse cache missing');
        cacheHit=true;
      }else if(existsSync(cache)){
        cacheHit=true;
      }else{
        mkdirSync(cacheRoot,{recursive:true});
        const tmp=mkdtempSync(join(cacheRoot,'take-'));
        try{
          const candidate=join(tmp,'voice.wav');
          if(reviewed)writeFileSync(candidate,reviewed,{flag:'wx'});
          else {
            const interpreter=custom?customPython:english?join(kokoroRoot,'.venv/Scripts/python.exe'):activePython;
            requireValid(existsSync(interpreter),'Pinned offline voice environment is missing');
            const raw=english||custom?join(tmp,'native.wav'):candidate;
            const run=spawnSync(interpreter,[adapter,custom?customRoot:english?kokoroRoot:activeModelRoot,raw],{input:JSON.stringify(identity?{text:segment.pronunciation?.synthesisText??segment.text,take,profile:identity.profile,runtimePin:identity.runtimePin}:{text:segment.text,preset:segment.voice.preset,
              pace:segment.pace,language:segment.language.toLowerCase(),providerPin:modelPin,...(!english&&runtime?{runtimeManifestSha256:runtime.manifestSha256}:{})}),encoding:'utf8',timeout:custom?600_000:180_000,windowsHide:true});
            requireValid(run.status===0,run.error?.message||run.stderr.slice(-1800)||'Local voice generation failed');
            if(english||custom)tool('ffmpeg',['-v','error','-xerror','-i',raw,'-ar','48000','-ac','2','-c:a','pcm_s16le',candidate]);
          }
          const bytes=readFileSync(candidate);requireValid(technicalSpeechQa(bytes).technical==='PASS','Generated speech failed technical QA');
          const metrics=(english||custom)&&!reviewed?JSON.parse(readFileSync(join(tmp,'native.json'),'utf8')):undefined;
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
      requireValid(!reviewed||reviewed.equals(bytes),'Reviewed WAV cache differs from the approved file');
      requireValid(qa.technical==='PASS','Cached speech failed technical QA');
      const audioReview=segment.speechDirection?(()=>{
        const pcm=decodeWav(bytes);
        const edge=(a:Float32Array)=>20*Math.log10(Math.max(1e-12,...a.map(Math.abs)));
        const boundaries={startDbFS:edge(pcm.slice(0,960)),endDbFS:edge(pcm.slice(-960))};
        const m=inspectMaster(wav,qa.sampleFrames,true);
        return {rawVoice:{integratedLufs:m.integratedLufs,truePeakDbTP:m.truePeakDbTP,boundaries},
          mixedAudio:'NOT_RUN',backgroundMusicBalance:'NOT_RUN',...detectVoiceIssues(qa,boundaries)};
      })():null;
      const digest=sha256(bytes);
      return {segment,status:'TECHNICALLY_VERIFIED',cacheHit,take,qa,inference:cached.metrics??null,
        ...(audioReview?{audioReview}:{}),
        timeline:{measuredSeconds:qa.seconds,pauseAfterMs:segment.pauseMs},
        importAsset:{provider:'IMPORTED',file:'voice/cache/'+key+'/voice.wav',sha256:digest,
          source:provider.model+' '+segment.voice.preset,license:provider.license},
        provenance:{key,provider,providerPin:modelPin,...(prior?{reusedSourcePin:reuse!.report.sourcePin,reusedSegmentId:prior.segment.id}:{})}};
    }catch(error){return {segment,status:'BLOCKED',...(segment.speechDirection?{recovery:'HUMAN_REVIEW_REQUIRED'}:{}),reason:(error as Error).message};}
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
