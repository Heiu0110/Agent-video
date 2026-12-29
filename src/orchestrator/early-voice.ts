import {spawnSync} from 'node:child_process';
import {existsSync,mkdirSync,readFileSync,realpathSync,writeFileSync} from 'node:fs';
import {dirname,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {canonical} from './runtime.ts';
import type {Json} from './runtime.ts';
import type {Brief} from './production-plan.ts';
import {list,object,readInput,requireValid,sha256,string} from '../skills/s01/input.ts';
import {narrationExcerpts} from '../skills/s06/narration.ts';
import {decodeWav,encodeWav} from '../skills/s06/dsp.ts';
import {castVoicePlan,technicalSpeechQa} from '../skills/s06/voice-engine.ts';

import {customIdentity,customVoices} from '../skills/s06/custom-voice.ts';

export function earlyVoicePlan(brief:Brief,scopeValue:Json,script:Record<string,Json>){
  const scope=object(scopeValue,'Approved production scope'),settings=object(scope.earlyVoice,'Early voice policy');
  requireValid(scope.voice==='REQUIRED'&&brief.reference.format==='SPP-1.0','Early voice requires a narrated SPP');
  requireValid(settings.fps===30&&Object.keys(settings).every(k=>['voiceId','locale','pace','speakerId','fps','sceneKeys','tailFrames','casting','durationRangeSeconds','reuseEnglish','revisionVoiceReport','vieneuRuntime','usage','director'].includes(k)),
    'Invalid early voice policy');
  if(settings.durationRangeSeconds!==undefined){
    const range=list(settings.durationRangeSeconds,'Approved duration range');
    requireValid(range.length===2&&range.every(v=>typeof v==='number'&&Number.isFinite(v)&&v>0)&&Number(range[0])<=Number(range[1]),'Invalid approved duration range');
  }
  const tail=settings.tailFrames;
  requireValid(typeof tail==='number'&&Number.isSafeInteger(tail)&&tail>=0&&tail<=90,'Invalid approved reading tail');
  const sceneKeys=list(settings.sceneKeys,'Approved scene order');
  const excerpts=list(scope.spoken,'Approved spoken excerpts');
  requireValid(sceneKeys.length===excerpts.length&&sceneKeys.length>0,'Voice and scene coverage differ');
  const casting=settings.casting===undefined?excerpts.map(()=>settings):list(settings.casting,'Approved per-segment casting');
  requireValid(casting.length===excerpts.length,'Voice casting coverage differs from spoken excerpts');
  const seenScenes=new Set<string>();
  let priorScene:string|undefined;
  for(const key of sceneKeys){
    const scene=string(key,'Scene key');
    requireValid(scene===priorScene||!seenScenes.has(scene),'Voice scene order must be contiguous');
    seenScenes.add(scene);priorScene=scene;
  }
  const segmentIds=new Set<string>();
  const segments=excerpts.flatMap<Record<string,Json>>((value,index)=>{
    const line=object(value,'Scoped narration');
    const voice=object(casting[index],'Approved voice casting');
    requireValid((settings.director!==undefined&&voice.pace===undefined||typeof voice.pace==='number'&&Number.isFinite(voice.pace))&&typeof voice.locale==='string'&&
      typeof voice.speakerId==='string'&&voice.speakerId.trim(),'Early voice casting must be explicit');
    if(settings.casting!==undefined)requireValid(Object.keys(voice).every(k=>['voiceId','locale','pace','speakerId','pauseAfterMs','synthesisSpans','reviewedWav','codeSwitch','pronunciation','speakerRole','speechIntent','emphasisTerms','thinkingPauseMs','tone','emotion'].includes(k)),
      'Unsupported per-segment casting field');
    const matches=list(script.segments,'Verified S01 segments').map(x=>object(x,'Script segment')).filter(x=>x.text===line.source&&(line.segmentKey===undefined||x.key===line.segmentKey));
    requireValid(matches.length===1,'Scoped speech needs one exact verified source segment');
    const identity=string(matches[0].id,'Script segment ID');
    requireValid(!segmentIds.has(identity),'Duplicate early voice source segment');segmentIds.add(identity);
    const base={segmentId:matches[0].id,segmentRevision:matches[0].revision,sceneId:string(sceneKeys[index],'Scene key'),
      speakerId:voice.speakerId,...(settings.director!==undefined&&voice.voiceId===undefined?{}:{voicePreference:string(voice.voiceId,'Scoped voice ID')}),language:voice.locale,
      ...(voice.pace===undefined?{}:{speakingPace:voice.pace}),exactSpokenText:line.text,
      ...Object.fromEntries(['speakerRole','speechIntent','emphasisTerms','thinkingPauseMs','tone','emotion'].filter(key=>voice[key]!==undefined).map(key=>[key,voice[key]])),
      ...(voice.codeSwitch===true?{codeSwitch:true}:{}),
      ...(voice.pronunciation===undefined?{}:{pronunciation:voice.pronunciation}),
      ...(voice.pauseAfterMs===undefined?{}:{pauseAfterMs:voice.pauseAfterMs})};
    if(voice.synthesisSpans===undefined)return [{...base,...(voice.reviewedWav===undefined?{}:{reviewedWav:voice.reviewedWav})}];
    requireValid(voice.reviewedWav===undefined,'Reviewed WAV must cover one complete spoken unit');
    requireValid(settings.director===undefined,'Voice Director requires whole-turn casting');
    const children=list(voice.synthesisSpans,'Approved synthesis spans');
    requireValid(children.length>1,'Mixed speech needs multiple explicit spans');
    return children.map((value,childIndex)=>{
      const child=object(value,'Synthesis casting');
      requireValid(Object.keys(child).every(k=>['start','end','voiceId','locale','pace','speakerId'].includes(k)), 'Unsupported synthesis casting field');
      const start=child.start,end=child.end,text=string(line.text,'Spoken unit');
      requireValid(typeof start==='number'&&typeof end==='number'&&Number.isSafeInteger(start)&&Number.isSafeInteger(end)&&start>=0&&end>start&&end<=text.length,'Invalid synthesis span');
      return {...base,speakerId:child.speakerId??base.speakerId,voicePreference:string(child.voiceId??base.voicePreference,'Scoped synthesis voice ID'),
        language:child.locale??base.language,speakingPace:child.pace??base.speakingPace??1,
        exactSpokenText:text.slice(start,end),spokenSpan:{start,end},pauseAfterMs:childIndex===children.length-1?(base.pauseAfterMs??0):0};
    });
  });
  const voicePlan={segments,...(settings.director===undefined?{}:{director:settings.director}),...(settings.usage===undefined?{}:{usage:settings.usage}),...(settings.vieneuRuntime===undefined?{}:{vieneuRuntime:settings.vieneuRuntime}),
    ...(settings.reuseEnglish===undefined?{}:{reuseEnglish:settings.reuseEnglish}),
    ...(settings.revisionVoiceReport===undefined?{}:{revisionVoiceReport:settings.revisionVoiceReport})};
  const cast=castVoicePlan(voicePlan,script);
  const sourceOrder=list(script.segments,'Script order').map(v=>string(object(v,'Segment').id,'Segment ID'));
  for(const value of list(script.segments,'Verified script')){
    const segment=object(value,'Verified segment');
    requireValid(!narrationExcerpts(script,segment).length||segmentIds.has(string(segment.id,'Segment ID')),'Missing approved spoken source segment');
  }
  const actual=[...segmentIds].map(id=>sourceOrder.indexOf(id));
  requireValid(actual.every((at,i)=>i===0||at>actual[i-1]),'Scoped speech is not in verified script order');
  return {voicePlan,cast,tail};
}

export function measureEarlyVoice(brief:Brief,scope:Json,script:Record<string,Json>,pin:Record<string,Json>){
  const {voicePlan,cast,tail}=earlyVoicePlan(brief,scope,script);
  const root=resolve('output');
  const customIds=customVoices.filter(v=>cast.some(s=>s.voice.id===v.id)).map(v=>v.id);
  const manifest=cast.filter(s=>s.voice.provider!=='omnivoice').map(s=>s.voice.provider==='kokoro'?'voice/kokoro/runtime-lock.json':'r09.2-b02/voice-casting/model-codec-checksums.json');
  const runtime=voicePlan.vieneuRuntime===undefined?null:object(voicePlan.vieneuRuntime,'Pinned VieNeu runtime');
  const providerInputs=[...new Set(manifest)].map(p=>{
    if(!runtime||!p.startsWith('r09.2-b02/'))return sha256(readInput(root,p));
    requireValid(runtime.root==='runtime/voice/vieneu','Unexpected VieNeu runtime root');
    const manifestBytes=readInput(resolve('.'),String(runtime.root)+'/runtime-manifest.json');
    requireValid(sha256(manifestBytes)===runtime.manifestSha256,'VieNeu runtime manifest checksum mismatch');
    return sha256(manifestBytes);
  });
  const customPins=new Map(customIds.map(id=>[id,customIdentity(id).providerPin]));
  providerInputs.push(...customPins.values());
  const cli=fileURLToPath(new URL('../skills/s06/voice-cli.ts',import.meta.url));
  const packageInput={...brief.metadata,version:'SPP-1.0',canonicalScript:brief.script,voicePlan};
  const key=sha256(canonical({packageInput,pin,providerInputs,coordinator:sha256(readFileSync(fileURLToPath(import.meta.url))),runner:sha256(readFileSync(cli)),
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
      {encoding:'utf8',windowsHide:true,timeout:customIds.length?1_800_000:600_000,maxBuffer:16*1024*1024});
    requireValid(r.status===0&&!r.error,'Early voice execution failed: '+(r.error?.message??r.stderr??'').slice(-1000));
  }
  const bytes=readInput(root,pfr),report=object(JSON.parse(bytes.toString('utf8')),'Early voice report');
  requireValid(report.status==='TECHNICALLY_VERIFIED'&&report.scope==='VOICE_PREFLIGHT'&&canonical(report.sourcePin)===canonical(pin),
    'Early voice did not verify the approved script');
  let cursor=0;
  const rows=list(report.segments,'Measured speech segments');
  requireValid(rows.length===cast.length,'Early voice report coverage differs');
  const measuredRows=rows.map((row,index)=>{
    const measured=object(row,'Measured speech');
    requireValid(measured.status==='TECHNICALLY_VERIFIED'&&canonical(measured.segment)===canonical(cast[index]),'Early voice output differs from approved casting');
    const audio=object(measured.importAsset,'Verified WAV'),file=string(audio.file,'WAV file');
    requireValid(/^voice\/cache\/[a-f\d]{64}\/voice\.wav$/u.test(file),'Unexpected WAV cache locator');
    const wav=readInput(root,file);
    requireValid(sha256(wav)===audio.sha256,'Early voice WAV checksum mismatch');
    const approvedWav=cast[index].reviewedWav;
    requireValid(!approvedWav||audio.sha256===approvedWav.sha256&&sha256(readInput(root,approvedWav.file))===approvedWav.sha256,
      'Early voice differs from the approved pronunciation audition');
    const qa=technicalSpeechQa(wav);
    requireValid(qa.technical==='PASS'&&qa.sampleRate===48000,'Early voice failed measured technical QA');
    const provenance=object(measured.provenance,'Synthesis provider provenance');
    requireValid(typeof provenance.providerPin==='string'&&/^[a-f\d]{64}$/u.test(provenance.providerPin)&&
      typeof provenance.key==='string'&&file==='voice/cache/'+provenance.key+'/voice.wav','Invalid synthesis provider fingerprint');
    const customVoice=customVoices.find(v=>v.id===cast[index].voice.id);
    if(customVoice)requireValid(provenance.providerPin===customPins.get(customVoice.id),
      'Custom voice report provider pin mismatch');
    return {cast:cast[index],audio,qa,wav,provenance};
  });
  const groups:typeof measuredRows[]=[];
  for(const measured of measuredRows){
    if(groups.at(-1)?.[0].cast.id===measured.cast.id)groups.at(-1)!.push(measured);
    else groups.push([measured]);
  }
  const segments=groups.map((group,index)=>{
    const first=group[0],last=group.at(-1)!;
    const joined=group.length===1?null:joinSpeechWavs(group.map(v=>v.wav));
    let audio=first.audio;
    if(joined){
      const digest=sha256(joined),file='voice/assembled/'+digest+'/voice.wav';
      mkdirSync(dirname(resolve(root,file)),{recursive:true});
      ensureFileBytes(root,file,joined);
      audio={...audio,file,sha256:digest,source:'Exact approved multilingual synthesis spans; see child provenance'};
    }
    const qa=joined?technicalSpeechQa(joined):first.qa;
    const voiceFrames=Math.ceil(qa.sampleFrames/1600),startFrame=cursor;
    cursor+=voiceFrames+tail+Math.ceil(last.cast.pauseMs*30/1000);
    return {segmentId:first.cast.id,sceneId:first.cast.sceneId,segmentRevision:voicePlan.segments.find(v=>v.segmentId===first.cast.id)!.segmentRevision,
      synthesis:group.map(v=>({segment:v.cast,wav:v.audio,provenance:v.provenance,sampleFrames:v.qa.sampleFrames,durationMs:v.qa.seconds*1000})),
      wav:{...audio,id:'voice-'+(index+1)},sampleFrames:qa.sampleFrames,durationMs:Math.ceil(qa.sampleFrames/48),voiceFrames,
      range:{startFrame,endFrame:cursor},startMs:Math.ceil(startFrame*1000/30),endMs:Math.ceil(cursor*1000/30)};
  });
  const scenes=segments.reduce<{key:string;range:{startFrame:number;endFrame:number};startMs:number;endMs:number;segmentIndices:number[]}[]>((groups,segment,index)=>{
    const previous=groups.at(-1);
    if(previous?.key===segment.sceneId){
      previous.range.endFrame=segment.range.endFrame;previous.endMs=segment.endMs;previous.segmentIndices.push(index);
    }else groups.push({key:segment.sceneId,range:{...segment.range},startMs:segment.startMs,endMs:segment.endMs,segmentIndices:[index]});
    return groups;
  },[]);
  const settings=object(object(scope,'Scope').earlyVoice,'Voice policy');
  if(settings.durationRangeSeconds!==undefined){
    const range=list(settings.durationRangeSeconds,'Approved duration range');
    requireValid(cursor/30>=Number(range[0])&&cursor/30<=Number(range[1]),'Measured narration and reading windows exceed approved duration range');
  }
  return {document:{segments,scenes,totalFrames:cursor,scope:'MEASURED_EARLY_VOICE'},pin:{id,revision:1,artifactSha256:sha256(bytes)},
    reportFile:pfr,cacheHit:reused};
}

function ensureFileBytes(root:string,file:string,bytes:Buffer){
  const path=resolve(root,file);
  if(!existsSync(path))writeFileSync(path,bytes,{flag:'wx'});
  requireValid(realpathSync(path)===path&&readInput(root,file).equals(bytes),'Assembled speech snapshot mismatch');
}

export function joinSpeechWavs(children:Buffer[]){
  requireValid(children.length>1,'Speech assembly requires multiple children');
  const pcm=children.map(bytes=>{requireValid(technicalSpeechQa(bytes).technical==='PASS','Invalid synthesis child WAV');return decodeWav(bytes);});
  const samples=new Float32Array(pcm.reduce((sum,p)=>sum+p.length,0));
  let offset=0;for(const child of pcm){samples.set(child,offset);offset+=child.length;}
  const bytes=encodeWav(samples);
  samples.forEach((v,i)=>bytes.writeInt16LE(Math.round(v*32768),44+i*2));
  return bytes;
}
