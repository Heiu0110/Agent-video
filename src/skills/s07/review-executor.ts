import {existsSync,lstatSync,mkdtempSync,readFileSync,realpathSync,renameSync,rmSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {canonical} from '../../orchestrator/runtime.ts';
import type {Artifact,Json,Step} from '../../orchestrator/runtime.ts';
import {object,requireValid,sha256,string} from '../s01/input.ts';
import {json} from '../s06/input.ts';
import {verifyReceipt} from './executor.ts';
import {humanDecision,policyFingerprint,sameMedia} from './human-review.ts';
import {directory} from './render.ts';
import type {loadRenderRequest} from './input.ts';
import {resolveAacBitrate} from './input.ts';

type Input=ReturnType<typeof loadRenderRequest>;
function checkedFiles(folder:string,files:Record<string,Json>){
  requireValid(realpathSync(folder)===resolve(folder),'Redirected S07 export directory');
  return Object.fromEntries(Object.entries(files).map(([name,digest])=>{
    requireValid(/^[a-z][a-z0-9.-]+$/.test(name),'Invalid S07 export name');
    const path=join(folder,name);
    requireValid(lstatSync(path).isFile(),'Missing S07 evidence file: '+name);
    const bytes=readFileSync(path);
    requireValid(sha256(bytes)===digest,'S07 evidence checksum mismatch: '+name);
    return [name,bytes];
  }));
}

export function createHumanReviewStep(input:Input,root:string,runId:string):Step{
  const previous=input.previous!, candidate=previous.document, ref=previous.ref;
  requireValid(candidate.stage==='REVIEW_CANDIDATE'&&candidate.productionReady===false&&candidate.approval===null,
    'Review submission requires an unreviewed VERIFIED candidate');
  const receipt=object(candidate.receipt,'Candidate receipt'), manifest=object(candidate.manifest,'Candidate manifest');
  const priorProfile=object(manifest.profile,'Candidate render profile');
  const currentProfile=object(input.profile,'Current render profile');
  requireValid(canonical(manifest.pins)===canonical(input.pins)&&
    canonical({...priorProfile,aacBitrateKbps:resolveAacBitrate(priorProfile.aacBitrateKbps)})===
    canonical({...currentProfile,aacBitrateKbps:resolveAacBitrate(currentProfile.aacBitrateKbps)}),
    'Current dependency pins differ from the candidate');
  const files=object(candidate.files,'Candidate files'), exportKey=string(candidate.exportKey,'Candidate export key');
  requireValid(exportKey===sha256(canonical(files))&&candidate.reviewFingerprint===sha256(canonical({manifest,receipt})),
    'Invalid candidate export key or review fingerprint');
  const candidateDir=join(root,'EXECUTION',ref.runId,'exports',exportKey);
  const captured=checkedFiles(candidateDir,files);
  const digest=string(candidate.artifactSha256,'Candidate MP4 SHA-256');
  requireValid(captured['final-video.mp4']&&captured['render-manifest.json']&&captured['qa-receipt.json'],'Missing candidate media or QA evidence');
  sameMedia(captured['final-video.mp4'],digest);
  verifyReceipt(receipt,digest,sha256(captured['render-manifest.json']));
  requireValid(canonical(json(captured['render-manifest.json']))===canonical(manifest)&&
    canonical(json(captured['qa-receipt.json']))===canonical(receipt),'Candidate technical receipt bytes disagree');
  const record=json(input.humanReview!.bytes);
  const decision=humanDecision(record,candidate,'EXECUTION',Boolean(input.srt||input.typography));
  const revision=ref.revision+1;
  requireValid(Number.isSafeInteger(revision),'Invalid review revision');
  const validation={state:decision.stage,technical:'PASS',approval:decision.evidence.decision,
    productionReady:decision.productionReady,reviewSha256:decision.reviewSha256};
  const issueReport=[
    ...Object.entries(decision.evidence.checks).filter(([,c])=>c.status!=='PASS').map(([id,c])=>({
      id,severity:'BLOCKING',owner:'S07',expected:'PASS',actual:c.status,evidence:c.observation})),
    ...decision.evidence.openIssues,
  ];
  if(decision.evidence.decision==='REJECT')issueReport.push({id:'approval-decision',severity:'BLOCKING',observation:'Reviewer rejected the candidate'});
  const serialize=(value:unknown)=>Buffer.from(JSON.stringify(value,null,2)+'\n');
  const exports={
    ...captured,
    'human-review.json':serialize({...decision.evidence,reviewSha256:decision.reviewSha256}),
    'validation-report.json':serialize(validation),
    'issue-report.json':serialize(issueReport),
    'qa-report.md':Buffer.from([
      '# S07 reviewed artifact','',...Object.entries(decision.evidence.checks).map(([id,c])=>'- '+id+' — '+c.status),
      '', 'Decision '+decision.evidence.decision,'', 'Technical QA evidence remains in qa-receipt.json.','',
    ].join('\n')),
  };
  const reviewFiles=Object.fromEntries(Object.entries(exports).map(([name,bytes])=>[name,sha256(bytes)]));
  const reviewExportKey=sha256(canonical(reviewFiles));
  const data:Record<string,Json>={...candidate,revision,previous:ref,exportKey:reviewExportKey,files:reviewFiles,
    approval:{decision:decision.evidence.decision,reviewSha256:decision.reviewSha256,qaPolicyFingerprint:policyFingerprint},
    stage:decision.stage,productionReady:decision.productionReady,visualReview:decision.evidence.checks.visualReview.status,
    candidateRef:ref};
  const out=join(root,'EXECUTION',runId,'exports',reviewExportKey);
  return {key:'S07',skillId:'S07',kind:'RenderArtifact',version:'s07-human-review-v1',mode:'EXECUTION',schemaVersions:[1],
    dependencies:[],retrySafe:false,input:{candidate:ref,reviewInputSha256:input.humanReview!.sha256,policyFingerprint,runId},
    execute(){
      const parent=directory(join(root,'EXECUTION',runId,'exports'));
      const staging=mkdtempSync(join(parent,'human-review-'));
      try{
        for(const [name,bytes] of Object.entries(exports)) writeFileSync(join(staging,name),bytes,{flag:'wx'});
        writeFileSync(join(staging,'render-artifact.json'),serialize(data),{flag:'wx'});
        if(!existsSync(out))renameSync(staging,out);
      }finally{rmSync(staging,{force:true,recursive:true});}
      return {id:ref.id,revision,schemaVersion:1,kind:'RenderArtifact',provenance:{mode:'EXECUTION',inputs:{}},data};
    },
    validate(artifact:Artifact){
      requireValid(artifact.id===ref.id&&artifact.revision===revision&&
        canonical(artifact.data)===canonical(data),'Reviewed artifact differs from validated human input');
    },
    verifyRenderReceipt(){
      const checked=checkedFiles(out,reviewFiles);
      sameMedia(checked['final-video.mp4'],digest);
      requireValid(lstatSync(join(out,'render-artifact.json')).isFile()&&
        canonical(json(readFileSync(join(out,'render-artifact.json'))))===canonical(data),'Reviewed export differs from Runtime artifact');
    },
  };
}
