import {randomUUID} from 'node:crypto';
import {canonical,StepError} from '../../orchestrator/runtime.ts';
import type {Step} from '../../orchestrator/runtime.ts';
import {object,readInput,requireValid,sha256,string} from '../s01/input.ts';
import {equal,revisionValid} from '../s02/input.ts';
import {checkPreviewReceipt,inspectMotionPreview} from '../s04/preview-qa.ts';
import {checkAlignment,compileEdit} from './editorial.ts';
import type {loadEditRequest} from './input.ts';

type Input=ReturnType<typeof loadEditRequest>;
const version='s05-v1';

export function prepare(input:Input){
  const edit=compileEdit(input);
  const props={motion:input.motion,timeline:edit.map};
  const draftSha256=sha256(JSON.stringify(props,null,2)+'\n');
  requireValid(!input.evidence||input.evidence.draftSha256===draftSha256,'Preview render input mismatch');
  const expected={canvas:input.motion.canvas,fpsNumerator:edit.fpsNumerator,fpsDenominator:edit.fpsDenominator,
    evaluatedFrames:edit.map.totalFrames};
  return {edit,props,draftSha256,expected};
}

export function buildTimeline(input:Input,runId:string,createdAt:string,allocate:()=>string,receipt:unknown=null){
  const {edit,props,draftSha256,expected}=prepare(input);
  const previewQa=input.evidence?checkPreviewReceipt(receipt,input.evidence,expected):null;
  const state=input.edit.state??'DRAFT';
  requireValid(state==='DRAFT'||state==='FROZEN','Invalid timeline state');
  const previous=input.previous?.document;
  const priorContent=previous?object(previous.reviewContent,'Previous timeline review'):null;
  if(priorContent){
    for(const [key,next] of [['motionRef',input.motionRef],['storyboardRef',input.storyboardRef],['assetRef',input.assetRef]] as const){
      const prior=object(priorContent[key],'Previous dependency');
      requireValid(prior.id===next.id && revisionValid(prior.revision)&&prior.revision<=next.revision &&
        (prior.revision!==next.revision||equal(prior,next)),'Previous timeline dependency lineage mismatch');
    }
  }
  const reviewCycle=previous?Number(previous.reviewCycle)+Number(previous.state==='FROZEN'&&state==='DRAFT'):1;
  requireValid(Number.isSafeInteger(reviewCycle)&&reviewCycle>0,'Invalid review cycle');
  requireValid(!(previous?.state==='FROZEN'&&input.edit.alignment!==undefined),'Open a new DRAFT before submitting alignment');
  const incomingAlignment=checkAlignment(input.edit.alignment??null,input.previous,reviewCycle,edit.voice);
  if(incomingAlignment) requireValid(input.alignmentEvidenceSha256===incomingAlignment.evidenceSha256,'Alignment evidence pin mismatch');
  // Keep the round counter across draft edits. Only a new review cycle resets it.
  const alignment=incomingAlignment??(previous?.reviewCycle===reviewCycle?previous.alignment:null);
  const content={policy:'s05-editorial-review-v1',motionRef:input.motionRef,storyboardRef:input.storyboardRef,assetRef:input.assetRef,
    sourcePreviewSha256:input.sourcePreviewSha256,edit,draftSha256,previewQa};
  const fingerprint=sha256(canonical(content));
  const approval=input.approval===null?null:(()=>{
    const a=object(input.approval,'Editorial approval');
    requireValid(previewQa&&a.fingerprint===fingerprint,'Editorial approval must match the preview and decisions');
    return {reviewer:string(a.reviewer,'Editorial reviewer'),fingerprint};
  })();
  if(state==='FROZEN'){
    if(!approval||previous?.state!=='DRAFT'||previous.reviewFingerprint!==fingerprint||
      edit.decisions.some(d=>d.decision==='REVIEW_REQUIRED')){
      throw new StepError('REVIEW','FROZEN requires approval of the exact verified draft and resolved decisions');
    }
    if(edit.audioIntent==='VOICE_REQUIRED'||edit.voice.length){
      if(!incomingAlignment||incomingAlignment.mode!=='MEASURED'||incomingAlignment.result!=='ALIGNED'){
        throw new StepError('REVIEW','FROZEN requires measured converged provisional alignment');
      }
    }
  }
  const validation={technical:'PASS',structural:'PASS',previewTechnical:previewQa?'PASS':'NOT_RUN',
    editorial:approval?'REVIEW_RECORDED':'PENDING_REVIEW',
    audioSynchronization:'NOT_RUN',handoff:{ready:state==='FROZEN',provisionalAlignmentReady:state==='DRAFT',
      requiresFinalAlignment:state==='FROZEN'&&edit.audioIntent!=='SILENT',productionReady:false}};
  const body={state,reviewCycle,reviewContent:content,reviewFingerprint:fingerprint,approval,alignment,validation};
  if(previous&&Object.entries(body).every(([key,value])=>equal(previous[key],value))){
    return {spec:previous,id:string(previous.id,'Timeline ID'),revision:Number(previous.revision),props};
  }
  const id=previous?string(previous.id,'Timeline ID'):allocate();
  const revision=previous?Number(previous.revision)+1:1;
  requireValid(revisionValid(revision),'Invalid timeline revision');
  const spec={kind:'EditTimeline',schemaVersion:1,id,revision,
    provenance:{mode:'EXECUTION',skillId:'S05',skillVersion:version,runId,createdAt,
      previous:input.previous?{id,revision:revision-1,sha256:input.previous.ref.exportSha256}:null},...body};
  return {spec,id,revision,props};
}

export function createS05(input:Input,runId:string):Step {
  const snapshot=structuredClone(input);
  const {previewSource,...pinned}=snapshot;
  return {key:'S05',skillId:'S05',mode:'EXECUTION',kind:'EditTimeline',version,schemaVersions:[1],dependencies:[],
    retrySafe:true,input:{...pinned,runId},
    execute(){
      const prepared=prepare(snapshot);
      const receipt=snapshot.evidence ? (()=>{
        requireValid(previewSource,'Missing edit preview path');
        return inspectMotionPreview(readInput(previewSource.root,previewSource.file),snapshot.evidence,prepared.expected);
      })():null;
      const r=buildTimeline(snapshot,runId,new Date().toISOString(),randomUUID,receipt);
      return {kind:'EditTimeline',schemaVersion:1,id:r.id,revision:r.revision,
        provenance:{mode:'EXECUTION',inputs:{}},data:r.spec};
    },
    validate(artifact){
      const spec=object(artifact.data,'EditTimeline');
      const provenance=object(spec.provenance,'EditTimeline provenance');
      const time=string(provenance.createdAt,'Timeline timestamp');
      requireValid(Number.isFinite(Date.parse(time))&&new Date(time).toISOString()===time,'Invalid timeline timestamp');
      const expected=buildTimeline(snapshot,runId,time,()=>artifact.id,object(spec.reviewContent,'Timeline review').previewQa);
      requireValid(expected.id===artifact.id&&expected.revision===artifact.revision&&equal(expected.spec,spec),'Invalid timeline artifact');
    }};
}
