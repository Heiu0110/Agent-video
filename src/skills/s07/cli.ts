import {randomUUID} from 'node:crypto';
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {run} from '../../orchestrator/runtime.ts';
import {object,requireValid,sha256} from '../s01/input.ts';
import {verifyArtifact} from '../s01/executor.ts';
import {loadRenderRequest} from './input.ts';
import {createS07} from './executor.ts';
import {directory,environment} from './render.ts';
import {policy} from './qa.ts';
import {createHumanReviewStep} from './review-executor.ts';
import {policyFingerprint} from './human-review.ts';

const [request,runId=randomUUID(),...rest]=process.argv.slice(2);
const root='output/orchestrator-runs';
const safe=/^[a-zA-Z0-9][a-zA-Z0-9_-]*$/.test(runId);
function issue(message:string,owner:string,dependency:string){
  const out=directory(join(root,'EXECUTION',runId,'issues'));
  const bytes=JSON.stringify({issueId:'S07-'+sha256(message).slice(0,12),severity:'BLOCKING',owner,range:null,
    expected:'Verified input or technically conforming final MP4',actual:message,dependency,evidence:[],
    resume:'Resolve the reported failure and rerun with verified pins'},null,2)+'\n';
  const file=join(out,sha256(bytes)+'.json');
  try{writeFileSync(file,bytes,{flag:'wx'});}
  catch(e){if((e as NodeJS.ErrnoException).code!=='EEXIST'||readFileSync(file,'utf8')!==bytes)throw e;}
  return file;
}
try{
  requireValid(request&&safe&&!rest.length,'Usage: npm run s07:run -- <request.json> [run-id]');
  const input=loadRenderRequest(request);
  const stepDefinition=input.humanReview?createHumanReviewStep(input,root,runId):createS07(input,environment(),root,runId);
  const result=run({root,runId,mode:'EXECUTION',policy:input.humanReview?policyFingerprint:policy,steps:[stepDefinition]});
  const step=result.steps[0];
  if(step.state!=='VERIFIED'||!step.ref){
    const message=step.issue?.message??'Unverified S07 execution';
    const issueFile=issue(message, /AAC|audio|clipping/i.test(message)?'S06':/Picture comparison/i.test(message)?'S05':'S07',request);
    console.log(JSON.stringify({...result,issueFile},null,2));process.exitCode=1;
  }else{
    const file=join(root,'EXECUTION',runId,'artifacts',step.ref.sha256+'.json');
    const data=object(verifyArtifact(readFileSync(file),step.ref.sha256).data,'Render artifact');
    console.log(JSON.stringify({...result,stage:data.stage,productionReady:data.productionReady,reviewFingerprint:data.reviewFingerprint,
      artifactSha256:data.artifactSha256,qaPolicyFingerprint:policyFingerprint,
      outputDirectory:join(root,'EXECUTION',runId,'exports',String(data.exportKey))},null,2));
  }
}catch(error){
  const message=(error as Error).message;
  const owner=/S03|SVG|AssetManifest/i.test(message)?'S03':/MotionSpec|S04/i.test(message)?'S04':
    /FROZEN|timeline|render props/i.test(message)?'S05':'S06';
  const issueFile=safe?issue(message,owner,request??'request'):null;
  console.error(JSON.stringify({state:'BLOCKED',message,issueFile},null,2));process.exitCode=1;
}
