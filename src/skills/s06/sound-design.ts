import {canonical,StepError} from '../../orchestrator/runtime.ts';
import {object,readInput,requireValid,sha256} from '../s01/input.ts';
import {pin} from './input.ts';
import type {loadAudioRequest} from './input.ts';
import {records} from './planner.ts';
import type {compileAudio} from './planner.ts';

type Input=ReturnType<typeof loadAudioRequest>;
type Plan=ReturnType<typeof compileAudio>;
const nonempty=(value:unknown,label:string)=>{
  requireValid(typeof value==='string'&&value.trim().length>0,label+' is required');
  return value;
};

export function soundDesignPreview(input:Input,plan:Plan){
  if(input.plan.soundDesign===undefined) return null;
  const design=object(input.plan.soundDesign,'Sound design');
  const source=pin(input.root,design.instruction,'Sound design instruction');
  const instruction=nonempty(design.excerpt,'User instruction excerpt');
  requireValid(new TextDecoder('utf-8',{fatal:true}).decode(source.bytes).includes(instruction),
    'Sound design instruction excerpt is missing');
  const nonVoice=plan.cues.filter(c=>c.role!=='VOICE');
  const assets=new Map(plan.assets.map(asset=>[asset.id,asset]));
  const events=records(design.events,'Sound design visual events').map(event=>{
    const cue=nonVoice.find(c=>c.id===event.cueId);
    requireValid(cue&&event.shotKey===cue.shotRef.key&&event.segmentId===cue.segmentRef.id&&
      event.segmentRevision===cue.segmentRef.revision&&event.frame===cue.frame,
    'Sound design event does not bind the cue shot, segment and frame');
    const asset=assets.get(cue.assetId)!;
    nonempty(asset.source,'Sound design asset origin');
    nonempty(asset.license,'Sound design asset license');
    if(asset.provider==='IMPORTED') requireValid(sha256(readInput(input.root,asset.file))===asset.sha256,
      'Sound design asset checksum mismatch: '+asset.id);
    return {cueId:cue.id,shotRef:cue.shotRef,segmentRef:cue.segmentRef,frame:cue.frame,
      description:nonempty(event.description,'Visual event description')};
  });
  requireValid(nonVoice.length>0&&events.length===nonVoice.length&&new Set(events.map(e=>e.cueId)).size===events.length,
    'Every sound design cue requires one visual event');
  const content={policy:'s06-sound-design-v1',scriptRef:input.scriptRef,storyboardRef:input.storyboardRef,
    motionRef:input.motionRef,timeline:{id:input.timelineRef.id,reviewFingerprint:input.timelineRef.reviewFingerprint},
    renderPropsSha256:input.renderPropsSha256,sourceVideoSha256:input.preview.sha256,mappingSha256:sha256(canonical(input.map)),
    instruction:{file:source.file,sha256:source.sha256,excerpt:instruction},events,plan};
  return {content,fingerprint:sha256(canonical(content))};
}

export function approvedSoundDesign(input:Input,plan:Plan){
  const preview=soundDesignPreview(input,plan);
  if(!preview) return null;
  const design=object(input.plan.soundDesign,'Sound design');
  if(design.approval===undefined||design.approval===null) throw new StepError('REVIEW','Sound design approval required');
  const approval=object(design.approval,'Sound design approval');
  if(approval.fingerprint!==preview.fingerprint) throw new StepError('REVIEW','Sound design approval fingerprint mismatch');
  return {...preview,approval:{reviewer:nonempty(approval.reviewer,'Sound design reviewer'),fingerprint:preview.fingerprint}};
}
