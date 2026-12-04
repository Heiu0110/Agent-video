import {readFileSync,realpathSync} from 'node:fs';
import {dirname,resolve} from 'node:path';
import {canonical,StepError} from '../../orchestrator/runtime.ts';
import type {Json} from '../../orchestrator/runtime.ts';
import {list,object,readInput,requireValid,sha256,string} from '../s01/input.ts';
import {digestPattern,equal,loadPinnedArtifact,revisionValid} from '../s02/input.ts';
import {loadMotionRequest} from '../s04/input.ts';
import {checkPreviewReceipt} from '../s04/preview-qa.ts';
import type {MotionProps} from '../s04/MotionPreview.tsx';
export type Document=Record<string,Json>;
export const parse=(bytes:Buffer)=>object(JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes)),'S05 document');
function pinned(root:string,value:Json,label:string){
  const pin=object(value,label);
  const file=string(pin.file,label+' file');
  const bytes=readInput(root,file);
  const hash=sha256(bytes);
  requireValid(hash===pin.sha256,label+' checksum mismatch');
  return {file,bytes,sha256:hash};
}

export function approveMotionHandoff(spec:Document,runId:string,fingerprint:Json) {
  const content=object(spec.reviewContent,'Motion review content');
  const approval=object(spec.approval,'Motion approval');
  const validation=object(spec.validation,'Motion validation');
  const handoff=object(validation.handoff,'Motion handoff');
  const provenance=object(spec.provenance,'Motion provenance');
  const expected=sha256(canonical(content));
  requireValid(spec.kind==='MotionSpec' && spec.schemaVersion===1 && revisionValid(spec.revision) &&
    provenance.mode==='EXECUTION' && provenance.skillId==='S04' && provenance.skillVersion==='s04-v1' &&
    provenance.runId===runId && typeof provenance.createdAt==='string' && Number.isFinite(Date.parse(provenance.createdAt)),
    'Invalid MotionSpec provenance');
  if(spec.revision===1) requireValid(provenance.previous===null,'Unexpected MotionSpec parent');
  else {
    const parent=object(provenance.previous,'MotionSpec parent');
    requireValid(parent.id===spec.id && parent.revision===spec.revision-1 &&
      typeof parent.sha256==='string' && digestPattern.test(parent.sha256),'Invalid MotionSpec parent');
  }
  requireValid(content.policy==='s04-motion-review-v2' && expected===fingerprint && expected===spec.reviewFingerprint &&
    approval.fingerprint===expected && string(approval.reviewer,'Motion reviewer') &&
    validation.technical==='PASS' && validation.structural==='PASS' && validation.previewTechnical==='PASS' &&
    validation.visual==='REVIEW_RECORDED' && handoff.ready===true && handoff.reason===null,'Motion review gate did not pass');
  return content;
}

export function loadEditRequest(path:string){
  const file=realpathSync(path), root=dirname(file), request=parse(readFileSync(file));
  try{
    const pin=object(request.motion,'MotionSpec pin');
    const {document:spec,ref}=loadPinnedArtifact(root,pin,'S04','MotionSpec',1);
    const content=approveMotionHandoff(spec,ref.runId,pin.reviewFingerprint);
    const upstream=pinned(root,request.approvedMotionRequest,'Approved S04 request');
    const existing=loadMotionRequest(resolve(root,upstream.file));
    requireValid(equal(existing.storyboardRef,content.storyboardRef) && equal(existing.assetRef,content.assetRef) &&
      equal(existing.approval,spec.approval),'Motion upstream or approval mismatch');
    const props=parse(pinned(root,request.renderProps,'Render props').bytes);
    const render=object(props.motion,'Motion render data');
    requireValid(sha256(JSON.stringify(render,null,2)+'\n')===content.draftSha256 &&
      equal(render.vectors,existing.vectors),'Motion render props mismatch');
    const {vectors:_vectors,...plan}=render;
    requireValid(equal(plan,content.plan),'Motion plan and render props disagree');
    const motion=render as unknown as MotionProps['motion'];
    const evidence=pinned(root,request.motionPreview,'Motion preview');
    requireValid(evidence.sha256===content.previewSha256 && existing.evidence?.sha256===evidence.sha256 &&
      existing.evidence.draftSha256===content.draftSha256,'Motion preview binding mismatch');
    const receipt=parse(pinned(root,request.motionQa,'Motion QA receipt').bytes);
    requireValid(equal(receipt,content.previewQa),'Motion QA receipt is not the reviewed receipt');
    checkPreviewReceipt(receipt,{sha256:evidence.sha256,draftSha256:string(content.draftSha256,'Motion render digest')},motion);
    const visual=list(request.visualSamples??[],'Visual samples').map(value=>{
      const item=object(value,'Visual sample');
      const snapshot=pinned(root,item,'Visual sample');
      requireValid(Number.isInteger(item.frame) && Number(item.frame)>=0 && Number(item.frame)<motion.evaluatedFrames &&
        item.clipSha256===evidence.sha256 && snapshot.bytes.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex')),
      'Invalid visual evidence sample');
      return {frame:Number(item.frame),sha256:snapshot.sha256,clipSha256:evidence.sha256};
    });
    requireValid(new Set(visual.map(v=>v.frame)).size===visual.length,'Duplicate visual evidence sample');
    const transitionMeasurements=request.transitionMeasurements===undefined?null:(()=>{
      const pinnedMeasurements=pinned(root,request.transitionMeasurements,'Transition measurements');
      const measurements=parse(pinnedMeasurements.bytes);
      requireValid(measurements.clipSha256===evidence.sha256,'Transition measurements refer to different video bytes');
      return {sha256:pinnedMeasurements.sha256};
    })();
    const previous=request.previous===undefined?null:(()=>{
      const pin=object(request.previous,'Previous timeline ref');
      const old=loadPinnedArtifact(root,pin,'S05','EditTimeline',1);
      const provenance=object(old.document.provenance,'Prior timeline provenance');
      const content=object(old.document.reviewContent,'Prior timeline review');
      requireValid(provenance.mode==='EXECUTION' && provenance.skillId==='S05' &&
        (old.document.state==='DRAFT'||old.document.state==='FROZEN') &&
        sha256(canonical(content))===old.document.reviewFingerprint,'Invalid previous timeline');
      return {document:old.document,ref:old.ref};
    })();
    const preview=request.preview===undefined?null:(()=>{
      const p=object(request.preview,'Edit preview pin'), file=string(p.file,'Edit preview file');
      const mp4=pinned(root,p,'Edit preview MP4');
      requireValid(typeof p.draftSha256==='string' && digestPattern.test(p.draftSha256),'Invalid editor render-input pin');
      return {binding:{sha256:mp4.sha256,draftSha256:p.draftSha256},source:{root,file}};
    })();
    const alignmentEvidenceSha256=request.alignmentEvidence===undefined?null:(()=>{
      const pin=pinned(root,request.alignmentEvidence,'Alignment evidence');
      const {producer,...payload}=parse(pin.bytes);
      const {evidenceSha256,...feedback}=object(object(request.edit,'Editorial plan').alignment,'Alignment feedback');
      requireValid(producer==='S06'&&evidenceSha256===pin.sha256&&equal(payload,feedback),'Alignment payload does not match its evidence');
      return pin.sha256;
    })();
    return {motion,motionRef:{...ref,reviewFingerprint:string(spec.reviewFingerprint,'Motion review fingerprint')},
      storyboardRef:existing.storyboardRef,assetRef:existing.assetRef,board:existing.board,visual,previous,
      sourcePreviewSha256:evidence.sha256,edit:object(request.edit,'Editorial plan'),evidence:preview?.binding??null,
      previewSource:preview?.source??null,alignmentEvidenceSha256,approval:request.approval??null,
      ...(transitionMeasurements?{transitionMeasurements}:{})};
  }catch(e){throw new StepError('REVIEW','S05 input blocked: '+(e as Error).message);}
}
