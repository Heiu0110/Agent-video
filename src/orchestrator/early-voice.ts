import {spawnSync} from 'node:child_process';
import {existsSync,readFileSync,realpathSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {canonical} from './runtime.ts';
import type {Json} from './runtime.ts';
import type {Brief} from './production-plan.ts';
import {list,object,readInput,requireValid,sha256,string} from '../skills/s01/input.ts';
import {castVoicePlan,technicalSpeechQa} from '../skills/s06/voice-engine.ts';

export function earlyVoicePlan(brief:Brief,scopeValue:Json,script:Record<string,Json>){
  const scope=object(scopeValue,'Approved production scope'),settings=object(scope.earlyVoice,'Early voice policy');
  requireValid(scope.voice==='REQUIRED'&&brief.reference.format==='SPP-1.0','Early voice requires a narrated SPP');
  requireValid(settings.fps===30&&Object.keys(settings).every(k=>['voiceId','locale','pace','speakerId','fps','sceneKeys','tailFrames'].includes(k)),
    'Invalid early voice policy');
  const tail=settings.tailFrames;
  requireValid(typeof settings.pace==='number'&&Number.isFinite(settings.pace)&&typeof settings.locale==='string'&&
    typeof settings.speakerId==='string'&&settings.speakerId.trim(),'Early voice casting must be explicit');
  requireValid(typeof tail==='number'&&Number.isSafeInteger(tail)&&tail>=0&&tail<=90,'Invalid approved reading tail');
  const sceneKeys=list(settings.sceneKeys,'Approved scene order');
  const excerpts=list(scope.spoken,'Approved spoken excerpts');
  requireValid(sceneKeys.length===excerpts.length&&new Set(sceneKeys).size===sceneKeys.length&&sceneKeys.length>0,'Voice and scene coverage differ');
  const segments=excerpts.map((value,index)=>{
    const line=object(value,'Scoped narration');
    const matches=list(script.segments,'Verified S01 segments').map(x=>object(x,'Script segment')).filter(x=>x.text===line.source);
    requireValid(matches.length===1,'Scoped speech needs one exact verified source segment');
    return {segmentId:matches[0].id,segmentRevision:matches[0].revision,sceneId:string(sceneKeys[index],'Scene key'),
      speakerId:settings.speakerId,voicePreference:string(settings.voiceId,'Scoped voice ID'),language:settings.locale,
      speakingPace:settings.pace,exactSpokenText:line.text};
  });
  const voicePlan={segments};
  const cast=castVoicePlan(voicePlan,script);
  return {voicePlan,cast,tail};
}

export function measureEarlyVoice(brief:Brief,scope:Json,script:Record<string,Json>,pin:Record<string,Json>){
  const {voicePlan,cast,tail}=earlyVoicePlan(brief,scope,script);
  const root=resolve('output');
  const manifest=cast.map(s=>s.voice.provider==='kokoro'?'voice/kokoro/runtime-lock.json':'r09.2-b02/voice-casting/model-codec-checksums.json');
  const providerInputs=[...new Set(manifest)].map(p=>sha256(readInput(root,p)));
  const cli=fileURLToPath(new URL('../skills/s06/voice-cli.ts',import.meta.url));
  const packageInput={...brief.metadata,version:'SPP-1.0',canonicalScript:brief.script,voicePlan};
  const key=sha256(canonical({packageInput,pin,providerInputs,runner:sha256(readFileSync(cli)),
    engine:sha256(readFileSync(fileURLToPath(new URL('../skills/s06/voice-engine.ts',import.meta.url))))}));
  const id='early-'+key.slice(0,32),pfr='voice/'+id+'/PFR-1.0.json';
  const ensureFile=(name:string,value:Json)=>{
    const bytes=Buffer.from(JSON.stringify(value,null,2)+'\n'),path=resolve(root,name);
    if(!existsSync(path))writeFileSync(path,bytes,{flag:'wx'});
    requireValid(realpathSync(path)===path&&readInput(root,name).equals(bytes),'Early voice request snapshot mismatch');
    return path;
  };
  const input=ensureFile(id+'-input.json',packageInput),source=ensureFile(id+'-pin.json',pin);
  const reused=existsSync(resolve(root,pfr));
  if(!reused){
    const r=spawnSync(process.execPath,['--disable-warning=MODULE_TYPELESS_PACKAGE_JSON',cli,'run',input,id,source],
      {encoding:'utf8',windowsHide:true,timeout:600_000,maxBuffer:16*1024*1024});
    requireValid(r.status===0&&!r.error,'Early voice execution failed: '+(r.error?.message??r.stderr??'').slice(-1000));
  }
  const bytes=readInput(root,pfr),report=object(JSON.parse(bytes.toString('utf8')),'Early voice report');
  requireValid(report.status==='TECHNICALLY_VERIFIED'&&report.scope==='VOICE_PREFLIGHT'&&canonical(report.sourcePin)===canonical(pin),
    'Early voice did not verify the approved script');
  let cursor=0;
  const rows=list(report.segments,'Measured speech segments');
  requireValid(rows.length===cast.length,'Early voice report coverage differs');
  const segments=rows.map((row,index)=>{
    const measured=object(row,'Measured speech');
    requireValid(measured.status==='TECHNICALLY_VERIFIED'&&canonical(measured.segment)===canonical(cast[index]),'Early voice output differs from approved casting');
    const audio=object(measured.importAsset,'Verified WAV'),file=string(audio.file,'WAV file');
    requireValid(/^voice\/cache\/[a-f\d]{64}\/voice\.wav$/u.test(file),'Unexpected WAV cache locator');
    const wav=readInput(root,file);
    requireValid(sha256(wav)===audio.sha256,'Early voice WAV checksum mismatch');
    const qa=technicalSpeechQa(wav);
    requireValid(qa.technical==='PASS'&&qa.sampleRate===48000,'Early voice failed measured technical QA');
    const voiceFrames=Math.ceil(qa.sampleFrames/1600),startFrame=cursor;
    cursor+=voiceFrames+tail;
    return {segmentId:cast[index].id,sceneId:cast[index].sceneId,segmentRevision:voicePlan.segments[index].segmentRevision,
      wav:{...audio,id:'voice-'+(index+1)},sampleFrames:qa.sampleFrames,durationMs:Math.ceil(qa.sampleFrames/48),voiceFrames,
      range:{startFrame,endFrame:cursor},startMs:Math.ceil(startFrame*1000/30),endMs:Math.ceil(cursor*1000/30)};
  });
  return {document:{segments,totalFrames:cursor,scope:'MEASURED_EARLY_VOICE'},pin:{id,revision:1,artifactSha256:sha256(bytes)},
    reportFile:pfr,cacheHit:reused};
}
