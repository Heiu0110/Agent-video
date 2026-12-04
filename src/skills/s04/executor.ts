import {randomUUID} from 'node:crypto';
import {canonical} from '../../orchestrator/runtime.ts';
import type {Step} from '../../orchestrator/runtime.ts';
import {object,readInput,requireValid,sha256,string} from '../s01/input.ts';
import {digestPattern,equal,revisionValid,uuidPattern} from '../s02/input.ts';
import {buildPlan} from './plan.ts';
import type {loadMotionRequest} from './input.ts';
import {checkPreviewReceipt,inspectMotionPreview} from './preview-qa.ts';

type Input=ReturnType<typeof loadMotionRequest>;
const version='s04-v1';
export function buildMotion(input:Input,runId:string,createdAt:string,allocate:()=>string,receipt:unknown=null) {
  const compiled=buildPlan(input);
  const renderInput={...compiled,vectors:input.vectors};
  const draftSha256=sha256(JSON.stringify(renderInput,null,2)+'\n');
  requireValid(!input.evidence || input.evidence.draftSha256===draftSha256,'Preview is pinned to a different render input');
  const previewQa=input.evidence ? checkPreviewReceipt(receipt,input.evidence,compiled) : null;
  requireValid(input.evidence || receipt===null,'Unexpected motion preview QA receipt');
  const content={policy:'s04-motion-review-v2',storyboardRef:input.storyboardRef,assetRef:input.assetRef,
    plan:compiled,draftSha256,previewSha256:input.evidence?.sha256??null,previewQa};
  const fingerprint=sha256(canonical(content));
  const approval=input.approval===null ? null : (()=>{
    const a=object(input.approval,'Motion approval');
    requireValid(input.evidence && a.fingerprint===fingerprint,'Motion approval requires the matching plan and preview checksum');
    const reviewer=string(a.reviewer,'Motion reviewer');
    requireValid(reviewer.trim(),'Missing motion reviewer');
    return {reviewer,fingerprint};
  })();
  const validation={technical:'PASS',previewTechnical:previewQa?'PASS':'NOT_RUN',structural:'PASS',visual:approval?'REVIEW_RECORDED':'PENDING_REVIEW',
    handoff:{ready:!!approval,reason:approval?null:input.evidence?'MOTION_REVIEW_REQUIRED':'PREVIEW_REQUIRED'}};
  const previous=input.previous?.spec;
  const body={reviewContent:content,reviewFingerprint:fingerprint,approval,validation};
  let id:string, revision:number;
  if(previous){
    const prior=object(previous.provenance,'Previous motion provenance');
    const old=object(previous.reviewContent,'Previous motion review');
    const source=object(old.storyboardRef,'Previous storyboard ref');
    const asset=object(old.assetRef,'Previous asset ref');
    requireValid(previous.kind==='MotionSpec' && previous.schemaVersion===1 &&
      typeof previous.id==='string' && uuidPattern.test(previous.id) && revisionValid(previous.revision) &&
      prior.skillVersion===version && prior.mode==='EXECUTION' && prior.skillId==='S04' &&
      previous.reviewFingerprint===sha256(canonical(old)) && source.id===input.storyboardRef.id &&
      revisionValid(source.revision) && source.revision<=input.storyboardRef.revision &&
      (source.revision!==input.storyboardRef.revision || equal(source,input.storyboardRef)) &&
      asset.id===input.assetRef.id && revisionValid(asset.revision) && asset.revision<=input.assetRef.revision &&
      (asset.revision!==input.assetRef.revision || equal(asset,input.assetRef)),
    'Invalid previous MotionSpec lineage');
    if(previous.revision===1) requireValid(prior.previous===null,'Invalid initial MotionSpec provenance');
    else {
      const parent=object(prior.previous,'MotionSpec ancestor');
      requireValid(parent.id===previous.id && parent.revision===previous.revision-1 &&
        typeof parent.sha256==='string' && digestPattern.test(parent.sha256),'Invalid previous revision provenance');
    }
    if(Object.entries(body).every(([key,value])=>equal(previous[key],value))) {
      return {spec:previous,id:previous.id,revision:previous.revision,renderInput};
    }
    id=previous.id; revision=previous.revision+1;
    requireValid(revisionValid(revision),'MotionSpec revision overflow');
  } else {id=allocate(); revision=1;}
  const spec={kind:'MotionSpec',schemaVersion:1,id,revision,provenance:{mode:'EXECUTION',skillId:'S04',
    skillVersion:version,runId,createdAt,previous:previous?{id,revision:revision-1,sha256:input.previous!.sha256}:null},...body};
  return {spec,id,revision,renderInput};
}

export function createS04(input:Input,runId:string):Step {
  const snapshot=structuredClone(input);
  const {previewSource,...pinned}=snapshot;
  return {key:'S04',skillId:'S04',mode:'EXECUTION',kind:'MotionSpec',version:'s04-v1.1',schemaVersions:[1],dependencies:[],
    retrySafe:true,input:{...pinned,runId},
    execute(){
      const result=buildMotion(snapshot,runId,new Date().toISOString(),randomUUID,verifyMotionPreview(snapshot));
      return {kind:'MotionSpec',schemaVersion:1,id:result.id,revision:result.revision,provenance:{mode:'EXECUTION',inputs:{}},
        data:result.spec};
    },
    validate(artifact){
      const spec=object(artifact.data,'MotionSpec');
      const timestamp=string(object(spec.provenance,'Motion provenance').createdAt,'Motion timestamp');
      requireValid(Number.isFinite(Date.parse(timestamp)) && new Date(timestamp).toISOString()===timestamp,'Invalid motion timestamp');
      const review=object(spec.reviewContent,'Motion review');
      const expected=buildMotion(snapshot,runId,timestamp,()=>artifact.id,review.previewQa);
      requireValid(expected.id===artifact.id && expected.revision===artifact.revision && equal(expected.spec,spec),'Invalid MotionSpec artifact');
    }};
}

export function verifyMotionPreview(input:Input) {
  if(!input.evidence) return null;
  requireValid(input.previewSource,'Motion preview source is missing');
  const compiled=buildPlan(input);
  const draftSha256=sha256(JSON.stringify({...compiled,vectors:input.vectors},null,2)+'\n');
  requireValid(input.evidence.draftSha256===draftSha256,'Preview is pinned to a different render input');
  return inspectMotionPreview(readInput(input.previewSource.root,input.previewSource.file),input.evidence,compiled);
}
