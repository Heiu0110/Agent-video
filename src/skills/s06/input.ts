import {readFileSync,realpathSync,statSync} from 'node:fs';
import {dirname,resolve} from 'node:path';
import {canonical,StepError} from '../../orchestrator/runtime.ts';
import type {Json} from '../../orchestrator/runtime.ts';
import {object,readInput,requireValid,sha256,string} from '../s01/input.ts';
import {validateScriptHandoff} from '../s01/executor.ts';
import {digestPattern,equal,loadPinnedArtifact} from '../s02/input.ts';
import {validateStoryboardHandoff} from '../s02/executor.ts';
import {approveMotionHandoff,loadEditRequest} from '../s05/input.ts';
import {evaluateEdit,validateEditMap} from '../s05/engine.ts';
import type {EditMap} from '../s05/engine.ts';
import {checkPreviewReceipt} from '../s04/preview-qa.ts';
export type Doc=Record<string,Json>;
export function json(bytes:Buffer){
  return object(JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes)),'S06 JSON');
}
export function pin(root:string,value:Json,label:string){
  const p=object(value,label), file=string(p.file,label+' file');
  const bytes=readInput(root,file), checksum=sha256(bytes);
  requireValid(checksum===p.sha256,label+' checksum mismatch');
  return {file,bytes,sha256:checksum};
}

export function validateTimingHandoff(t:Doc,runId:string,fingerprint:Json){
  const p=object(t.provenance,'Timeline provenance'), content=object(t.reviewContent,'Timeline review');
  const approval=object(t.approval,'Editorial approval'), v=object(t.validation,'Timeline validation');
  const handoff=object(v.handoff,'Timeline handoff');
  const digest=sha256(canonical(content));
  requireValid(t.kind==='EditTimeline'&&t.schemaVersion===1&&typeof t.revision==='number'&&
    Number.isSafeInteger(t.revision)&&t.revision>0&&p.mode==='EXECUTION'&&p.skillId==='S05'&&p.skillVersion==='s05-v1'&&p.runId===runId&&
    typeof p.createdAt==='string'&&Number.isFinite(Date.parse(p.createdAt)),'Invalid Timeline provenance');
  if(t.revision===1) requireValid(p.previous===null,'Invalid initial timeline lineage');
  else{
    const prev=object(p.previous,'Timeline previous ref');
    requireValid(prev.id===t.id&&prev.revision===t.revision-1&&typeof prev.sha256==='string'&&digestPattern.test(prev.sha256),'Invalid timeline lineage');
  }
  requireValid(content.policy==='s05-editorial-review-v1'&&digest===fingerprint&&digest===t.reviewFingerprint&&
    approval.fingerprint===digest&&string(approval.reviewer,'Editorial reviewer').trim()&&
    v.technical==='PASS'&&v.structural==='PASS'&&v.previewTechnical==='PASS'&&v.editorial==='REVIEW_RECORDED'&&
    (t.state==='DRAFT'?handoff.provisionalAlignmentReady===true&&handoff.ready===false:t.state==='FROZEN'&&handoff.ready===true),
  'Timeline is not approved for the requested alignment');
  return content;
}

export function loadSources(root:string,request:Doc){
  const script=loadPinnedArtifact(root,request.script,'S01','Script',2);
  validateScriptHandoff(script.document);
  const board=loadPinnedArtifact(root,request.storyboard,'S02','Storyboard',1);
  const storyboardRef={...board.ref,reviewFingerprint:validateStoryboardHandoff(board.document)};
  requireValid(equal(board.document.scriptRef,script.ref),'Storyboard and Script pins disagree');
  const mp=object(request.motion,'Motion pin');
  const motion=loadPinnedArtifact(root,mp,'S04','MotionSpec',1);
  const review=approveMotionHandoff(motion.document,motion.ref.runId,mp.reviewFingerprint);
  requireValid(equal(review.storyboardRef,storyboardRef),'Motion and Storyboard pins disagree');
  return {script:script.document,scriptRef:script.ref,board:object(board.document.storyboard,'Storyboard body'),storyboardRef,
    motionRef:{...motion.ref,reviewFingerprint:mp.reviewFingerprint},motionContent:review};
}

export function loadAudioRequest(path:string){
  const file=realpathSync(path), root=dirname(file), request=json(readFileSync(file));
  try{
    const target=object(request.timeline,'Timeline pin');
    const timeline=loadPinnedArtifact(root,target,'S05','EditTimeline',1);
    const review=validateTimingHandoff(timeline.document,timeline.ref.runId,target.reviewFingerprint);
    const sources=loadSources(root,request);
    const editRequest=pin(root,request.approvedEditRequest,'Approved S05 request');
    const verifiedEdit=loadEditRequest(resolve(root,editRequest.file));
    requireValid(equal(verifiedEdit.approval,timeline.document.approval)&&equal(verifiedEdit.assetRef,review.assetRef)&&
      equal(verifiedEdit.motionRef,sources.motionRef)&&equal(sources.motionRef,review.motionRef)&&
      equal(sources.storyboardRef,review.storyboardRef),'S05 dependency or approval mismatch');
    const props=pin(root,request.renderProps,'Edit render props');
    const edit=object(review.edit,'Reviewed edit');
    const render=json(props.bytes);
    requireValid(props.sha256===review.draftSha256&&equal(render.timeline,edit.map)&&equal(render.motion,verifiedEdit.motion),'Edit render props disagree');
    const preview=pin(root,request.editPreview,'Edit preview');
    const receipt=json(pin(root,request.editQa,'Edit QA').bytes);
    requireValid(equal(receipt,review.previewQa)&&verifiedEdit.evidence?.sha256===preview.sha256&&
      verifiedEdit.evidence.draftSha256===props.sha256,'Edit preview QA mismatch');
    const map=object(edit.map,'Timeline mapping') as unknown as EditMap;
    const fpsNumerator=Number(edit.fpsNumerator),fpsDenominator=Number(edit.fpsDenominator);
    requireValid(Number.isSafeInteger(fpsNumerator)&&fpsNumerator>0&&Number.isSafeInteger(fpsDenominator)&&fpsDenominator>0&&
      fpsNumerator===verifiedEdit.motion.fpsNumerator&&fpsDenominator===verifiedEdit.motion.fpsDenominator,'Invalid timeline timebase');
    validateEditMap(map,new Map(verifiedEdit.motion.shots.map(s=>[s.key,s.range.endFrame])));
    checkPreviewReceipt(receipt,{sha256:preview.sha256,draftSha256:props.sha256},
      {canvas:verifiedEdit.motion.canvas,fpsNumerator,fpsDenominator,evaluatedFrames:map.totalFrames});
    const state=request.state??'PROVISIONAL';
    requireValid(state==='PROVISIONAL'||state==='FINAL','Invalid audio bundle state');
    requireStage(state,timeline.document.state);
    const previous=request.previous===undefined?null:loadPinnedArtifact(root,request.previous,'S06','AudioCaptionBundle',1);
    const reuseMedia=request.reuseMedia??false;
    requireValid(typeof reuseMedia==='boolean'&&(!reuseMedia||previous),'Media reuse requires a verified previous AudioCaptionBundle');
    const reviewCandidate=request.reviewCandidate??false;
    requireValid(typeof reviewCandidate==='boolean'&&(!reviewCandidate||
      (state==='FINAL'&&request.approval==null)), 'Final review candidate requires FROZEN and no approval');
    const reuseFromTimeline=request.reuseFromTimeline===undefined?null:
      loadPinnedArtifact(root,request.reuseFromTimeline,'S05','EditTimeline',1);
    requireValid(!reuseFromTimeline||(state==='FINAL'&&reuseMedia),'Cross-freeze pin requires FINAL media reuse');
    return {root,...sources,map,fpsNumerator,fpsDenominator,state,
      timelineRef:{...timeline.ref,reviewFingerprint:target.reviewFingerprint,state:timeline.document.state},
      timeline:timeline.document,audioIntent:string(edit.audioIntent,'Audio intent'),preview:{file:preview.file,sha256:preview.sha256},
      approval:request.approval??null,plan:object(request.plan,'Audio plan'),previous,reuseMedia,reviewCandidate,
      reuseFromTimeline,renderPropsSha256:props.sha256};
  }catch(e){throw new StepError('REVIEW','S06 input blocked: '+(e as Error).message);}
}
export function requireStage(state:Json,timelineState:Json){
  requireValid(state!=='FINAL'||timelineState==='FROZEN','FINAL requires a FROZEN timeline');
}
export function requireMappedShot(map:EditMap,frame:number,key:string){
  requireValid(evaluateEdit(map,frame).some(s=>s.shotKey===key),'Audio anchor has no matching picture at frame '+frame);
}
