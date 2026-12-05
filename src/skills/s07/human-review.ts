import {canonical} from '../../orchestrator/runtime.ts';
import type {Json} from '../../orchestrator/runtime.ts';
import {list,object,requireValid,sha256,string} from '../s01/input.ts';
import {policy} from './qa.ts';

const requiredHuman=['visualReview','continuousPlayback','perceptualAvSync'] as const;
const requiredTechnical=['technical','picture','audio','captions'] as const;
export const reviewPolicy={version:'s07-human-review-v1',technicalPolicy:policy,requiredHuman,requiredTechnical,
  captionApplicability:'APPROVED_S06',blockingSeverity:'BLOCKING',reviewEvidence:'REVIEWER_PLAYBACK_OBSERVATION'};
export const policyFingerprint=sha256(canonical({
  ...reviewPolicy,requiredHuman:[...requiredHuman],requiredTechnical:[...requiredTechnical],
}));

function text(value:Json,label:string){
  const result=string(value,label).trim();
  requireValid(result.length>0,label+' is required');
  return result;
}

export function sameMedia(bytes:Buffer,digest:string){
  requireValid(/^[a-f0-9]{64}$/.test(digest)&&sha256(bytes)===digest,'Review MP4 checksum mismatch');
  return bytes;
}

export function humanDecision(record:Json,candidate:Record<string,Json>,mode:string,hasCaptions:boolean){
  requireValid(mode==='EXECUTION','Human review requires Runtime EXECUTION');
  const r=object(record,'Human review');
  requireValid(r.artifactId===candidate.id&&r.artifactRevision===candidate.revision&&
    r.mp4Sha256===candidate.artifactSha256&&r.reviewFingerprint===candidate.reviewFingerprint,
  'Human review does not bind exact candidate ID, revision, MP4 and fingerprint');
  requireValid(r.qaPolicyFingerprint===policyFingerprint,'Human QA policy fingerprint mismatch');
  const reviewTime=text(r.reviewTime,'Review time');
  requireValid(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(reviewTime)&&
    Number.isFinite(Date.parse(reviewTime))&&new Date(reviewTime).toISOString()===reviewTime.replace(/(?<!\.\d{3})Z$/,'.000Z'),
  'Review time must be a valid UTC timestamp');
  const reviewer=text(r.reviewer,'Reviewer');
  const environment=object(r.playbackEnvironment,'Playback environment');
  const playbackEnvironment={player:text(environment.player,'Player'),display:text(environment.display,'Display'),
    audioOutput:text(environment.audioOutput,'Audio output')};
  requireValid(r.decision==='APPROVE'||r.decision==='REJECT','Explicit approval decision is required');
  const checks=object(r.checks,'Human checks');
  requireValid(Object.keys(checks).length===requiredHuman.length,'Exact human policy checks are required');
  const observations=Object.fromEntries(requiredHuman.map(id=>{
    const c=object(checks[id],id);
    requireValid(c.status==='PASS'||c.status==='FAIL'||c.status==='NOT_RUN'||c.status==='NOT_APPLICABLE','Invalid human check status');
    requireValid(Object.keys(c).every(key=>key==='status'||key==='observation'),'Human check cannot override policy');
    return [id,{status:c.status,observation:text(c.observation,id+' playback observation')}];
  }));
  const openIssues=list(r.openIssues,'Open issues').map(item=>{
    const issue=object(item,'Open issue');
    requireValid(issue.severity==='BLOCKING'||issue.severity==='NON_BLOCKING','Unknown issue severity');
    return {id:text(issue.id,'Issue ID'),severity:issue.severity,observation:text(issue.observation,'Issue observation')};
  });
  requireValid(new Set(openIssues.map(i=>i.id)).size===openIssues.length,'Duplicate open issue ID');
  const receipt=object(candidate.receipt,'Candidate receipt');
  const checksInReceipt=list(receipt.checks,'Candidate QA checks').map(c=>object(c,'QA check'));
  const exactIds=[...requiredTechnical,...requiredHuman];
  requireValid(receipt.mode==='EXECUTION'&&receipt.policy===policy&&receipt.technical==='PASS'&&
    checksInReceipt.length===exactIds.length&&exactIds.every(id=>checksInReceipt.filter(c=>c.id===id).length===1),
  'Candidate technical QA policy or required check set mismatch');
  const technicalPass=requiredTechnical.every(id=>{
    const c=checksInReceipt.find(c=>c.id===id)!;
    return c.required===true&&(id==='captions'&&!hasCaptions?
      c.applicable===false&&c.status==='NOT_APPLICABLE'&&typeof c.reason==='string'&&Boolean(c.reason.trim()):
      c.applicable===true&&c.status==='PASS');
  });
  const humanPass=requiredHuman.every(id=>{
    const c=checksInReceipt.find(c=>c.id===id)!;
    return c.required===true&&c.applicable===true&&c.status==='NOT_RUN'&&observations[id].status==='PASS';
  });
  const ready=technicalPass&&humanPass&&r.decision==='APPROVE'&&!openIssues.some(i=>i.severity==='BLOCKING');
  const evidence={kind:'HumanReview',schemaVersion:1,artifactId:r.artifactId,artifactRevision:r.artifactRevision,
    mp4Sha256:r.mp4Sha256,reviewFingerprint:r.reviewFingerprint,qaPolicyFingerprint:policyFingerprint,reviewer,reviewTime,
    playbackEnvironment,checks:observations,openIssues,decision:r.decision};
  return {evidence,reviewSha256:sha256(canonical(evidence)),productionReady:ready,
    stage:ready?'PRODUCTION_READY':'REVIEW_CANDIDATE'};
}
