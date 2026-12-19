import {StepError} from '../../orchestrator/runtime.ts';
import type {Json} from '../../orchestrator/runtime.ts';
import {list,object,requireValid,string} from '../s01/input.ts';
import {digestPattern,equal} from '../s02/input.ts';
import {sourceInterval} from '../s02/plan.ts';
import {sample} from '../s04/engine.ts';
import type {Shot} from '../s04/engine.ts';
import {contains,evaluateEdit,length,overlaps,validateEditMap,validateRange} from './engine.ts';
import type {Clip,EditMap,Gap,Range,TopTint,Transition} from './engine.ts';
import type {Document,loadEditRequest} from './input.ts';
import {auditEdit,editorialProfiles} from './intelligence.ts';
import type {Genre} from './intelligence.ts';

type Input=ReturnType<typeof loadEditRequest>;
const records=(value:Json,label:string)=>list(value,label).map(v=>object(v,label));
const editorialTimingGrant='EDITORIAL_TIMING: EDITOR_PROPOSED';

function assertEditorialTimingGranted(board:Document){
  // S02 approves this source-backed claim as part of the pinned storyboard fingerprint.
  const constraints=records(board.constraints??[],'Storyboard constraints');
  const grant=constraints[0];
  const authorized=constraints.length===1&&grant.basis==='SOURCE'&&grant.text===editorialTimingGrant&&
    records(grant.sourceRefs,'Timing grant source refs').some(ref=>ref.text===editorialTimingGrant);
  if(!authorized) throw new StepError('REVIEW','Source timing is locked: approved editorial timing grant required');
  const hasLockedInterval=records(board.scenes,'Scenes').some(scene=>records(scene.shots,'Shots').some(shot=>
    records(shot.sourceRefs??[],'Shot source refs').some(ref=>sourceInterval(string(ref.text,'Source timing text'))!==null)));
  if(hasLockedInterval) throw new StepError('REVIEW','Source timing is locked by approved source intervals');
}
export function range(value:Json):Range {
  const r=object(value,'Frame range');
  requireValid(typeof r.startFrame==='number'&&typeof r.endFrame==='number','Frame range must be numeric');
  return {startFrame:r.startFrame,endFrame:r.endFrame};
}
const number=(value:unknown,label:string)=>{
  requireValid(typeof value==='number'&&Number.isSafeInteger(value)&&value>=0,'Invalid '+label);
  return value;
};

export function stillCandidates(shot:Shot,minimum:number):Range[]{
  const tracks=[shot.camera,...shot.layers.map(l=>l.track)];
  const intervals:Range[]=[];
  const end=shot.range.endFrame;
  let start=0;
  for(let frame=1;frame<=end;frame++){
    if(frame<end&&tracks.every(track=>sample(track,frame).every((n,i)=>n===sample(track,frame-1)[i]))) continue;
    if(frame-start>=minimum) intervals.push({startFrame:start,endFrame:frame});
    start=frame;
  }
  return intervals;
}

export function assessCandidate(candidate:Range,protectedRanges:{range:Range;category:string}[],visualSampleCount:number){
  for(const category of ['AUDIO_PROTECTED','ACTION_REQUIRED','INTENTIONAL_HOLD']){
    if(protectedRanges.some(p=>p.category===category&&overlaps(p.range,candidate))) return category;
  }
  return visualSampleCount>=2?'DEAD_TIME_CANDIDATE':'UNCERTAIN';
}

function sourcePlayed(map:EditMap,shotKey:string,source:Range){
  const clips=map.clips.filter(c=>c.shotKey===shotKey&&c.kind==='CLIP');
  for(let f=source.startFrame;f<source.endFrame;f++) if(!clips.some(c=>contains(c.source,f))) return false;
  return true;
}

export function validateVoice(item:Document,map:EditMap,shot:Shot){
  const mode=item.mode;
  requireValid(mode==='ESTIMATED'||mode==='FIXTURE'||mode==='MEASURED','Invalid VoiceTiming mode');
  requireValid(equal(item.shotRef,shot.shotRef),'VoiceTiming shot revision mismatch');
  const timing=range(item.timeline);
  validateRange(timing,map.totalFrames);
  const required=number(item.durationFrames,'voice duration');
  requireValid(required>0&&required<=length(timing),'VoiceTiming exceeds its assigned duration');
  for(let f=timing.startFrame;f<timing.endFrame;f++){
    requireValid(evaluateEdit(map,f).some(s=>s.shotKey===shot.key),'Timeline edit removes protected voice timing');
  }
  return {mode,shotKey:shot.key,segmentId:string(item.segmentId,'VoiceTiming segment'),timeline:timing,durationFrames:required};
}
export function checkAlignment(value:Json,previous:Input['previous'],reviewCycle:number,voice:ReturnType<typeof validateVoice>[]){
  if(value===null) return null;
  const feedback=object(value,'Alignment feedback');
  requireValid(previous && previous.document.state==='DRAFT','Alignment requires a previous verified DRAFT');
  const expected={id:previous.ref.id,revision:previous.ref.revision,sha256:previous.ref.exportSha256};
  if(!equal(feedback.timeline,expected)) throw new StepError('REVIEW','Alignment feedback draft revision or checksum mismatch');
  const round=number(feedback.round,'alignment round');
  const old=previous.document.alignment===null ? null:object(previous.document.alignment,'Previous alignment');
  const prior=old && old.reviewCycle===reviewCycle?Number(old.round):0;
  if(round>2) throw new StepError('REVIEW','S05–S06 loop exceeded two feedback rounds');
  requireValid(round===prior+1,'Invalid alignment round sequence');
  const mode=feedback.mode;
  requireValid(mode==='FIXTURE'||mode==='ESTIMATED'||mode==='MEASURED','Invalid alignment mode');
  requireValid(feedback.result==='ALIGNED'||feedback.result==='MISMATCH','Invalid alignment outcome');
  requireValid(voice.length>0&&voice.every(v=>v.mode===mode),'Alignment and VoiceTiming mode mismatch');
  const evidenceSha256=string(feedback.evidenceSha256,'Alignment evidence checksum');
  requireValid(digestPattern.test(evidenceSha256),'Invalid alignment evidence checksum');
  if(round===2&&feedback.result==='MISMATCH') throw new StepError('REVIEW','S05–S06 alignment did not converge');
  return {reviewCycle,round,mode,result:feedback.result,timeline:expected,evidenceSha256};
}

export function compileEdit(input:Input){
  const {edit,motion}=input;
  const shots=new Map(motion.shots.map(s=>[s.key,s]));
  const lengths=new Map(motion.shots.map(s=>[s.key,s.range.endFrame]));
  const fpsNumerator=number(edit.fpsNumerator??30,'FPS numerator'),fpsDenominator=number(edit.fpsDenominator??1,'FPS denominator');
  requireValid(fpsNumerator>0&&fpsDenominator>0&&fpsNumerator===motion.fpsNumerator&&fpsDenominator===motion.fpsDenominator,
    'Editorial timebase must match approved motion');
  const clips:Clip[]=records(edit.clips,'Clips').map(c=>{
    const kind=c.kind??'CLIP';
    requireValid(kind==='CLIP'||kind==='HOLD','Unknown clip kind');
    requireValid(c.speed===undefined||c.speed===1,'Retiming NOT_IMPLEMENTED');
    const topTint=c.topTint===undefined?null:(()=>{
      const t=object(c.topTint,'Editorial top tint');
      requireValid(typeof t.opacity==='number'&&typeof t.falloff==='number','Invalid top tint strength');
      return {color:string(t.color,'Top tint color'),opacity:t.opacity,falloff:t.falloff,frames:number(t.frames,'Top tint frames')} satisfies TopTint;
    })();
    return {id:string(c.id,'Clip ID'),shotKey:string(c.shotKey,'Clip shot'),source:range(c.source),timeline:range(c.timeline),kind,
      reason:kind==='HOLD'?string(c.reason,'Hold reason'):null,...(topTint?{topTint}:{})};
  });
  const gaps:Gap[]=records(edit.gaps??[],'Intentional gaps').map(g=>({timeline:range(g.timeline),reason:string(g.reason,'Gap reason')}));
  const transitions:Transition[]=records(edit.transitions??[],'Transitions').map(t=>{
    requireValid(t.kind==='DISSOLVE'||t.kind==='SLIDE'||t.kind==='FADE_COLOR','Unsupported transition');
    return {kind:t.kind,from:string(t.from,'Transition from'),to:string(t.to,'Transition to'),range:range(t.range),
      ...(t.kind==='FADE_COLOR'?{color:string(t.color,'Transition color')}:{}),
      ...(t.kind==='SLIDE'&&(t.direction==='LEFT'||t.direction==='RIGHT')?{direction:t.direction}:{})};
  });
  const map={totalFrames:number(edit.totalFrames,'Total frames'),clips,gaps,transitions};
  validateEditMap(map,lengths);
  const timing=edit.timing??'SOURCE_LOCKED';
  requireValid(timing==='SOURCE_LOCKED'||timing==='EDITOR_PROPOSED','Invalid timing constraint');
  const previousTiming=input.previous?object(object(input.previous.document.reviewContent,'Previous review').edit,'Previous edit').timing:null;
  requireValid(previousTiming!=='SOURCE_LOCKED'||timing==='SOURCE_LOCKED','Cannot downgrade the existing source timing constraint');
  if(timing==='EDITOR_PROPOSED') assertEditorialTimingGranted(input.board);
  if(timing==='SOURCE_LOCKED'){
    requireValid(map.totalFrames===motion.evaluatedFrames&&!transitions.length&&!gaps.length,'Source timing is locked');
    let offset=0;
    for(const shot of motion.shots){
      for(let f=0;f<shot.range.endFrame;f++){
        const [mapped]=evaluateEdit(map,offset+f);
        requireValid(mapped.shotKey===shot.key&&mapped.frame===f,'Source timing is locked');
      }
      offset+=shot.range.endFrame;
    }
  }
  const sources=new Map(records(input.board.scenes,'Scenes').flatMap(scene=>records(scene.shots,'Shots')
    .map(shot=>[string(shot.key,'Shot key'),shot] as const)));
  const voice=records(edit.voiceTiming??[],'VoiceTiming').map(item=>{
    const key=string(object(item.shotRef,'Voice shot ref').key,'Voice shot key');
    const shot=shots.get(key);
    requireValid(shot&&equal(item.storyboardRef,input.storyboardRef)&&equal(item.motionRef,input.motionRef),'VoiceTiming dependency mismatch');
    const voice=validateVoice(item,map,shot);
    const source=sources.get(key)!;
    const refs=records(source.sourceRefs??[],'Shot source refs');
    requireValid(refs.some(ref=>ref.id===voice.segmentId&&ref.revision===item.segmentRevision),'VoiceTiming segment revision mismatch');
    return {...voice,segmentRevision:number(item.segmentRevision,'VoiceTiming segment revision'),shotRef:shot.shotRef,
      storyboardRef:input.storyboardRef,motionRef:input.motionRef};
  });
  const decisions=records(edit.decisions,'Editorial decisions').map(item=>{
    const shotKey=string(item.shotKey,'Decision shot');
    const shot=shots.get(shotKey);
    requireValid(shot,'Unknown decision shot');
    const source=range(item.source), timeline=range(item.timeline);
    validateRange(source,shot.range.endFrame);validateRange(timeline,map.totalFrames);
    const category=string(item.category,'Editorial category');
    requireValid(['ACTION_REQUIRED','INTENTIONAL_HOLD','DEAD_TIME_CANDIDATE','AUDIO_PROTECTED','UNCERTAIN'].includes(category),
      'Invalid editorial category');
    const decision=string(item.decision,'Decision');
    requireValid(['ACCEPT','REJECT','REVIEW_REQUIRED'].includes(decision),'Invalid editorial decision');
    const actionAtRisk=string(item.actionAtRisk,'Action at risk');
    requireValid(decision!=='ACCEPT'||category==='DEAD_TIME_CANDIDATE','Cannot accept trimming protected or uncertain content');
    const reason=string(item.reason,'Editorial reason'), confidence=string(item.confidence,'Editorial confidence');
    const timingImpact=string(item.timingImpact,'Timing impact'),audioImpact=string(item.audioImpact,'Audio impact');
    const frames=list(item.frames,'Visual evidence frames').map(f=>number(f,'Evidence frame'));
    const evidence=frames.map(f=>{
      const sample=input.visual.find(v=>v.frame===f);
      requireValid(sample,'Decision lacks pinned visual sample: '+f);
      return sample;
    });
    requireValid(decision!=='ACCEPT'||evidence.length>0,'Accepted trim requires pinned visual evidence');
    if(category==='ACTION_REQUIRED'||category==='INTENTIONAL_HOLD'||category==='AUDIO_PROTECTED')
      requireValid(sourcePlayed(map,shotKey,source),'Edit removed a protected action, hold or audio interval');
    const sourceAtRisk=sources.get(shotKey)!;
    requireValid(sourceAtRisk,'Missing shot in storyboard');
    return {shotKey,shotRef:shot.shotRef,clipRefs:clips.filter(c=>c.shotKey===shotKey).map(c=>c.id),
      source,timeline,category,decision,actionAtRisk,reason,confidence,timingImpact,audioImpact,evidence};
  });
  for(const shot of motion.shots){
    requireValid(decisions.some(d=>d.shotKey===shot.key&&d.category==='ACTION_REQUIRED'),'Each shot needs an action protection decision');
  }
  const analysis=motion.shots.map((shot,index)=>{
    const source=sources.get(shot.key)!;
    const offset=motion.shots.slice(0,index).reduce((n,s)=>n+s.range.endFrame,0);
    const protectedRanges=decisions.filter(d=>d.shotKey===shot.key).map(d=>({range:d.source,category:d.category}));
    for(const v of voice.filter(v=>v.shotKey===shot.key)){
      for(let frame=v.timeline.startFrame;frame<v.timeline.endFrame;frame++){
        const mapped=evaluateEdit(map,frame).find(p=>p.shotKey===shot.key)!;
        protectedRanges.push({range:{startFrame:mapped.frame,endFrame:mapped.frame+1},category:'AUDIO_PROTECTED'});
      }
    }
    const visual=input.visual.filter(v=>v.frame>=offset&&v.frame<offset+shot.range.endFrame);
    const candidates=stillCandidates(shot,Math.max(1,Math.ceil(fpsNumerator/fpsDenominator*.4))).map(range=>({
      source:range,category:assessCandidate(range,protectedRanges,visual.length),
      evidence:'Identical adjacent authored transform, opacity and reveal samples',
    }));
    return {shotRef:shot.shotRef,action:source.action??[],direction:source.direction??null,audioIntent:source.audio??[],
      motionKeyframes:[...new Set([ ...shot.camera,...shot.layers.flatMap(l=>l.track)].map(k=>k.frame))].sort((a,b)=>a-b),
      samples:visual,candidates};
  });
  const cuts=clips.slice(1).map((c,i)=>({frame:c.timeline.startFrame,from:clips[i].id,to:c.id,
    kind:transitions.find(t=>t.to===c.id)?.kind??(clips[i].timeline.endFrame<c.timeline.startFrame?'GAP_BOUNDARY':'HARD_CUT')}));
  const transitionDecisions=edit.transitionDecisions===undefined?null:records(edit.transitionDecisions,'Transition decisions').map(d=>{
    const cut=cuts.find(c=>c.frame===d.boundary&&c.from===d.from&&c.to===d.to);
    requireValid(cut,'Unknown transition decision boundary');
    const outgoing=clips.find(c=>c.id===cut.from)!, incoming=clips.find(c=>c.id===cut.to)!;
    const selected=string(d.selected,'Selected transition');
    const choices=['HARD_CUT','MATCH_CUT','CUT_ON_ACTION','MOTION_CONTINUITY','CROSS_DISSOLVE','FADE','FADE_COLOR','SLIDE'];
    const candidates=list(d.candidates,'Transition alternatives').map(c=>string(c,'Transition candidate'));
    requireValid(candidates.includes(selected)&&candidates.every(c=>choices.includes(c)),'Invalid transition alternatives');
    const duration=number(d.durationFrames,'Transition duration');
    const dissolve=transitions.find(t=>t.from===cut.from&&t.to===cut.to);
    const renderedKind=selected==='CROSS_DISSOLVE'?'DISSOLVE':selected==='FADE_COLOR'||selected==='SLIDE'?selected:null;
    requireValid(renderedKind?dissolve?.kind===renderedKind&&duration===length(dissolve.range):
      cut.kind==='HARD_CUT'&&selected!=='FADE'&&duration===0,'Transition decision differs from timeline');
    const reason=string(d.reason,'Transition reasoning'), issue=string(d.issue,'Transition issue');
    const risk=string(d.risk,'Transition risk'), current=string(d.current,'Current transition');
    const evidence=object(d.evidence,'Transition evidence');
    requireValid(evidence.clipSha256===input.sourcePreviewSha256&&typeof evidence.measurementsSha256==='string'&&
      digestPattern.test(evidence.measurementsSha256)&&evidence.measurementsSha256===input.transitionMeasurements?.sha256&&
      typeof evidence.visual==='string'&&evidence.visual.trim(),'Unbound transition evidence');
    return {boundary:cut.frame,from:cut.from,to:cut.to,current,issue,candidates,selected,durationFrames:duration,
      treatmentFrames:incoming.topTint?.frames??0,reason,risk,evidence,
      sourceHandles:{outgoingPost:shots.get(outgoing.shotKey)!.range.endFrame-outgoing.source.endFrame,
        incomingPre:incoming.source.startFrame}};
  });
  requireValid(!transitionDecisions||new Set(transitionDecisions.map(d=>d.boundary)).size===transitionDecisions.length,
    'Duplicate transition decision');
  const audioOffsets=records(edit.audioOffsets??[],'Audio timing intents').map(value=>{
    const cut=cuts.find(c=>c.from===value.from&&c.to===value.to&&c.kind==='HARD_CUT');
    requireValid(cut&&(value.kind==='J_CUT'||value.kind==='L_CUT'),'Audio timing intent needs a hard cut');
    const delta=number(value.offsetFrames,'Audio cut offset');
    const neighbor=clips.find(c=>c.id===(value.kind==='J_CUT'?cut.from:cut.to))!;
    requireValid(delta>0&&delta<=length(neighbor.timeline),'Audio cut offset outside adjacent clip');
    return {kind:value.kind,from:cut.from,to:cut.to,cutFrame:cut.frame,
      proposedAudioFrame:cut.frame+(value.kind==='J_CUT'?-delta:delta)};
  });
  const audioIntent=edit.audioIntent??'NO_DIALOGUE_MUSIC_SFX_PENDING';
  requireValid(audioIntent==='VOICE_REQUIRED'||audioIntent==='SILENT'||audioIntent==='NO_DIALOGUE_MUSIC_SFX_PENDING',
    'Invalid audio intent');
  const tracks=[{id:'picture',kind:'VIDEO',clipIds:clips.map(c=>c.id)},
    {id:'s06-timing',kind:'AUDIO_TIMING_ONLY',clipIds:[]}];
  const pacing=edit.editorialProfile===undefined?undefined:(()=>{
    const genre=string(edit.editorialProfile,'Editorial profile') as Genre;
    requireValid(Object.hasOwn(editorialProfiles,genre),'Unknown editorial profile');
    const profile=editorialProfiles[genre];
    const windows=records(edit.readingWindows??[],'Reading windows').map(value=>{
      const text=string(value.text,'Exact text in planned reading window');
      const ref=string(value.sourceRef,'Reading evidence');
      requireValid(text.trim()&&ref.trim(),'Reading window requires text provenance');
      return {id:ref,range:range(value.range),requiredFrames:Math.ceil([...text.normalize('NFC')].length*
        fpsNumerator/(profile.readingRate*fpsDenominator))};
    });
    const receipt=auditEdit(map,lengths,windows);
    requireValid(receipt.readability.every(w=>w.status==='PASS'),'A planned reading window is too short');
    return {genre,profile,...receipt};
  })();
  return {map,tracks,fpsNumerator,fpsDenominator,timing,decisions,analysis,cuts,voice,audioIntent,
    ...(pacing?{pacing}:{}),
    ...(transitionDecisions?{transitionDecisions}:{}),
    retiming:'NOT_IMPLEMENTED',audioEdit:{status:'TIMING_CONTRACT_ONLY',offsets:audioOffsets}};
}
