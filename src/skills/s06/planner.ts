import {StepError} from '../../orchestrator/runtime.ts';
import type {Json} from '../../orchestrator/runtime.ts';
import {list,object,requireValid,string} from '../s01/input.ts';
import {digestPattern,equal,revisionValid} from '../s02/input.ts';
import {quantizeFrame,rate} from './dsp.ts';
import {requireMappedShot} from './input.ts';
import type {Doc,loadAudioRequest} from './input.ts';
import type {AudioAsset,Recipe} from './providers.ts';
import {resolveVoiceClaim} from './coverage.ts';
import {mixingPolicy} from './mix-intelligence.ts';

type Input=ReturnType<typeof loadAudioRequest>;
export const roles=['VOICE','MUSIC','AMBIENCE','SFX'] as const;
export type Role=typeof roles[number];
export const records=(v:Json,label:string)=>list(v,label).map(x=>object(x,label));
export function integer(v:unknown,min:number,max:number,label:string){
  requireValid(typeof v==='number'&&Number.isSafeInteger(v)&&v>=min&&v<=max,'Invalid '+label);
  return v;
}
const num=(v:unknown,min:number,max:number,label:string)=>{
  requireValid(typeof v==='number'&&Number.isFinite(v)&&v>=min&&v<=max,'Invalid '+label);
  return v;
};
const recipeNames=['DROPLET','SHELL','SOIL','BIRD','WIND','MUSIC'] satisfies Recipe[];
export function checkCueWindow(id:string,offset:number,count:number,limit:number){
  if(offset+count>limit) throw new StepError('REVIEW',id+' audio is longer than its timeline window by '+(offset+count-limit)+' samples');
}
const safeId=(v:Json)=>{
  const s=string(v,'Audio key');
  requireValid(/^[a-z][a-z0-9-]{0,60}$/.test(s),'Invalid audio key');
  return s;
};

export function compileAudio(input:Input){
  const {fpsNumerator:n,fpsDenominator:d}=input;
  const totalSamples=quantizeFrame(input.map.totalFrames,n,d);
  requireValid(totalSamples>0&&totalSamples<=rate*180,'Audio timeline outside supported length');
  const semantics=records(input.board.scenes,'Scenes').flatMap(scene=>records(scene.shots,'Shots'));
  const segments=new Map(records(input.script.segments,'Segments').map(s=>[s.id,s]));
  const assets=new Map<string,AudioAsset>();
  for(const entry of records(input.plan.assets,'Audio assets')){
    const id=safeId(entry.id);
    requireValid(!assets.has(id),'Duplicate audio asset');
    const source=string(entry.source,'Audio origin'),license=string(entry.license,'Audio license');
    if(entry.provider==='IMPORTED'){
      const digest=string(entry.sha256,'Imported checksum');
      requireValid(digestPattern.test(digest),'Invalid imported checksum');
      assets.set(id,{provider:'IMPORTED',file:string(entry.file,'Imported audio file'),sha256:digest,source,license});
    }else{
      requireValid(entry.provider==='PROCEDURAL'&&recipeNames.includes(entry.recipe as Recipe),'Unknown audio provider or recipe');
      assets.set(id,{provider:'PROCEDURAL',source,license,recipe:entry.recipe as Recipe,
        seed:integer(entry.seed,0,2**32-1,'recipe seed'),frames:integer(entry.frames,1,totalSamples,'recipe samples')});
    }
  }
  const ids=new Set<string>();
  const cues=records(input.plan.cues,'Audio cues').map(c=>{
    const id=safeId(c.id);
    requireValid(!ids.has(id),'Duplicate audio cue');ids.add(id);
    const assetId=safeId(c.assetId),asset=assets.get(assetId);
    requireValid(asset&&roles.includes(c.role as Role),'Unknown audio asset or track');
    const role=c.role as Role;
    requireValid(input.audioIntent!=='SILENT','SILENT timeline cannot contain audio cues');
    requireValid(role!=='VOICE'||input.audioIntent==='VOICE_REQUIRED'&&asset.provider==='IMPORTED','Voice requires a voice timeline and imported audio');
    const shotKey=string(c.shotKey,'Cue shot key'),shot=semantics.find(s=>s.key===shotKey);
    requireValid(shot&&revisionValid(shot.revision),'Unknown cue shot');
    const frame=integer(c.frame,0,input.map.totalFrames-1,'cue anchor frame');
    requireMappedShot(input.map,frame,shotKey);
    const ref=segments.get(c.segmentId);
    requireValid(ref&&ref.revision===c.segmentRevision,'Audio source segment mismatch');
    const related=records(shot.audio??[],'Approved audio intent').some(a=>records(a.sourceRefs,'Audio refs')
      .some(s=>s.id===ref.id&&s.revision===ref.revision));
    const pictureRef=records(shot.sourceRefs??[],'Shot source refs').some(s=>
      s.id===ref.id&&s.revision===ref.revision&&s.text===ref.text);
    requireValid(related||(role!=='VOICE'&&input.plan.soundDesign!==undefined&&pictureRef),
      'Audio cue is outside approved shot audio intent');
    const endFrame=integer(c.endFrame??input.map.totalFrames,frame+1,input.map.totalFrames,'cue limit frame');
    if(role==='VOICE'){
      for(let f=frame+1;f<endFrame;f++) requireMappedShot(input.map,f,shotKey);
    }
    const sourceStart=integer(c.sourceStart??0,0,totalSamples,'source sample start');
    const sourceEnd=c.sourceEnd===undefined?null:integer(c.sourceEnd,sourceStart+1,rate*180,'source sample end');
    const event=c.event??false;
    requireValid(typeof event==='boolean','Invalid cue event');
    const offsetSample=quantizeFrame(frame,n,d),limitSample=quantizeFrame(endFrame,n,d);
    const pan=num(c.pan??0,-1,1,'pan'),gainDb=num(c.gainDb??0,-70,6,'gain');
    const fadeIn=integer(c.fadeIn??0,0,totalSamples,'fade in'),fadeOut=integer(c.fadeOut??0,0,totalSamples,'fade out');
    const reason=string(c.evidence,'Cue event evidence');
    const spoken=role==='VOICE'?resolveVoiceClaim(input.script,shot,ref.id,ref.revision):null;
    return {id,assetId,role,frame,endFrame,offsetSample,limitSample,sourceStart,sourceEnd,pan,gainDb,fadeIn,fadeOut,event,reason,
      shotRef:{id:string(shot.id,'Shot ID'),key:shotKey,revision:shot.revision},
      segmentRef:{id:string(ref.id,'Segment ID'),revision:Number(ref.revision)},spoken};
  });
  if(input.audioIntent==='VOICE_REQUIRED') requireValid(cues.some(c=>c.role==='VOICE'),'Voice timeline has no imported voice');
  requireValid(assets.size===new Set(cues.map(c=>c.assetId)).size,'Unused audio source asset');
  const mixing=mixingPolicy(input.plan.mixing);
  return {assets:[...assets].map(([id,asset])=>({id,...asset})),cues,totalSamples,sampleRate:rate,channels:2,
    ...(mixing?{mixing}:{})};
}

export function alignmentFeedback(timeline:Doc,ref:{id:string;revision:number;exportSha256:string},round:number,
  mode:'MEASURED'|'ESTIMATED'|'FIXTURE',result:'ALIGNED'|'MISMATCH'){
  requireValid(timeline.state==='DRAFT','Alignment feedback must target DRAFT');
  const previous=timeline.alignment===null||timeline.alignment===undefined?null:object(timeline.alignment,'S05 previous alignment');
  const prior=previous?.reviewCycle===timeline.reviewCycle?Number(previous?.round??0):0;
  requireValid(round===prior+1&&round>=1&&round<=2,'Alignment exceeds two feedback rounds or is out of sequence');
  return {producer:'S06',timeline:{id:ref.id,revision:ref.revision,sha256:ref.exportSha256},round,mode,result};
}

export const mismatchPrefix='S06_ALIGNMENT_MISMATCH ';
export function mismatchDiagnostic(timeline:Doc,ref:{id:string;revision:number;exportSha256:string},round:unknown,
  cue:{id:string;role:Role;shotRef:Json;segmentRef:Json;offsetSample:number;limitSample:number},
  requiredSamples:number,audioAssetSha256:string,mode:'MEASURED'|'FIXTURE'='MEASURED'){
  const availableSamples=cue.limitSample-cue.offsetSample,overflowSamples=requiredSamples-availableSamples;
  requireValid(overflowSamples>0&&digestPattern.test(audioAssetSha256),'Invalid audio overflow evidence');
  const feedbackRound=typeof round==='number'&&Number.isSafeInteger(round)&&round>=1&&round<=2?round:null;
  let s05Feedback=null;
  if(cue.role==='VOICE'&&timeline.state==='DRAFT'&&feedbackRound!==null){
    try{s05Feedback=alignmentFeedback(timeline,ref,feedbackRound,mode,'MISMATCH');}
    catch(e){if(!(e instanceof StepError)) throw e;}
  }
  return {state:'BLOCKED',kind:'AUDIO_WINDOW_OVERFLOW',mode,timeline:{id:ref.id,revision:ref.revision,sha256:ref.exportSha256},
    cueId:cue.id,shotRef:cue.shotRef,segmentRef:cue.segmentRef,audioAssetSha256,availableSamples,requiredSamples,overflowSamples,
    overflowMs:overflowSamples*1000/rate,feedbackRound,s05Feedback,
    recommendedResolution:cue.role==='VOICE'?'Review a natural shorter take of the approved line or ask S05 to evaluate available timing authority.':
      'Select a shorter licensed cue or adjust its authorized audio window. Preserve source-locked picture timing.'};
}

export function earlyVoice(request:Doc, sources:{script:Doc;board:Doc;storyboardRef:Json;motionRef:Json}){
  const segments=records(sources.script.segments,'Segments'), shots=records(sources.board.scenes,'Scenes')
    .flatMap(s=>records(s.shots,'Shots'));
  return records(request.voice,'Early voice cues').map(c=>{
    const shotRef=object(c.shotRef,'Voice shot ref');
    const shot=shots.find(s=>s.id===shotRef.id&&s.key===shotRef.key&&s.revision===shotRef.revision);
    const seg=segments.find(s=>s.id===c.segmentId&&s.revision===c.segmentRevision);
    requireValid(shot&&seg&&records(shot.audio??[],'Approved audio').some(a=>records(a.sourceRefs,'Audio refs')
      .some(s=>s.id===c.segmentId&&s.revision===c.segmentRevision)),'Early voice ref mismatch');
    const timeline=object(c.timeline,'Voice window'), start=integer(timeline.startFrame,0,18000,'Voice start');
    const end=integer(timeline.endFrame,start+1,18000,'Voice end');
    const durationFrames=integer(c.durationFrames,1,18000,'Voice estimate');
    const text=string(seg.text,'Approved voice source');
    const deliveryHints=records(c.deliveryHints??[],'Voice delivery hints').map(hint=>{
      const anchor=string(hint.anchor,'Delivery hint anchor');
      requireValid(text.includes(anchor),'Delivery hint is outside the approved segment');
      requireValid(hint.kind==='PRONUNCIATION'||hint.kind==='EMPHASIS'||hint.kind==='PAUSE','Invalid delivery hint');
      return {anchor,kind:hint.kind,value:hint.kind==='PAUSE'?integer(hint.value,0,3000,'Pause ms'):
        string(hint.value,'Delivery note')};
    });
    return {mode:'ESTIMATED',shotRef,segmentId:c.segmentId,segmentRevision:c.segmentRevision,
      storyboardRef:sources.storyboardRef,motionRef:sources.motionRef,timeline:{startFrame:start,endFrame:end},
      durationFrames,text,deliveryHints};
  });
}
