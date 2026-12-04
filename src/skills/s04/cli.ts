import {randomUUID} from 'node:crypto';
import {lstatSync,mkdirSync,readFileSync,realpathSync,writeFileSync} from 'node:fs';
import {dirname,join,resolve} from 'node:path';
import {canonical, run,StepError} from '../../orchestrator/runtime.ts';
import {object,requireValid,sha256} from '../s01/input.ts';
import {verifyArtifact} from '../s01/executor.ts';
import {buildMotion,createS04,verifyMotionPreview} from './executor.ts';
import {loadMotionRequest} from './input.ts';
import {evaluate,point} from './engine.ts';

try {
  const [path,option,...extra]=process.argv.slice(2);
  requireValid(path && !extra.length,'Usage: npm run s04:run -- <request.json> [run-id|--review-preview]');
  const input=loadMotionRequest(path);
  if(option==='--review-preview'){
    const preview=buildMotion(input,'preview','1970-01-01T00:00:00.000Z',
      ()=> '00000000-0000-4000-8000-000000000000',verifyMotionPreview(input));
    const spec=object(preview.spec,'MotionSpec');
    console.log(JSON.stringify({fingerprint:spec.reviewFingerprint,content:spec.reviewContent},null,2));
  } else {
    const runId=option??randomUUID();
    const result=run({root:'output/orchestrator-runs',runId,mode:'EXECUTION',policy:'s04-motion-review-v1',
      steps:[createS04(input,runId)]});
    const [step]=result.steps;
    const runDir=dirname(result.checkpointPath);
    const outputDirectory=join(runDir,'exports',step.ref?.sha256??step.fingerprint);
    mkdirSync(outputDirectory,{recursive:true});
    requireValid(realpathSync(outputDirectory)===resolve(outputDirectory),'Redirected export directory');
    const write=(name:string,value:string)=>{
      const target=join(outputDirectory,name);
      try {writeFileSync(target,value,{flag:'wx'});}
      catch(error){
        if((error as NodeJS.ErrnoException).code!=='EEXIST') throw error;
        requireValid(lstatSync(target).isFile(),'Existing export is not a regular file: '+name);
        const previous=readFileSync(target);
        requireValid(previous.equals(Buffer.from(value)) || (name==='validation-report.json' &&
          canonical(JSON.parse(previous.toString('utf8')))===canonical(JSON.parse(value))),
        'Existing export bytes differ: '+name);
      }
    };
    const json=(name:string,value:unknown)=>write(name,JSON.stringify(value,null,2)+'\n');
    const report={mode:result.mode,runId,step,checkpointPath:result.checkpointPath.replaceAll('\\','/'),
      outputDirectory:outputDirectory.replaceAll('\\','/')};
    const {cacheHit:_cacheHit,...pinnedStep}=step;
    if(step.state==='VERIFIED' && step.ref){
      const artifact=verifyArtifact(readFileSync(join(runDir,'artifacts',step.ref.sha256+'.json')),step.ref.sha256);
      const spec=object(artifact.data,'MotionSpec');
      const review=object(spec.reviewContent,'Motion review');
      const restored=buildMotion(input,runId,String(object(spec.provenance,'Provenance').createdAt),
        ()=>artifact.id,review.previewQa);
      const plan=restored.renderInput;
      const renderBytes=JSON.stringify(plan,null,2)+'\n';
      requireValid(sha256(renderBytes)===object(spec.reviewContent,'Motion review').draftSha256,'Render inputs do not match MotionSpec');
      json('motion-spec.json',spec);
      json('review-preview.json',{fingerprint:spec.reviewFingerprint,content:spec.reviewContent});
      if(review.previewQa) json('technical-qa-receipt.json',review.previewQa);
      write('render-props.json',JSON.stringify({motion:plan},null,2)+'\n');
      json('attachment-pivot-diagnostic.json',{units:'screen pixels',maxAttachmentError:plan.maxAttachmentError,
        evaluatedFrames:plan.evaluatedFrames,shots:plan.shots.map(shot=>{
          const size=shot.range.endFrame;
          return {key:shot.key,samples:[0,Math.floor(size/2),size-1].map(frame=>{
            const poses=evaluate(shot,frame,[plan.canvas.width/2,plan.canvas.height/2]);
            return {frame,pivots:shot.layers.map(layer=>({key:layer.key,xy:point(poses.get(layer.key)!.screen,layer.pivot)})),
              joints:shot.attachments.map(a=>({child:a.child,target:a.target,childPoint:point(poses.get(a.child)!.screen,a.anchor),
                targetPoint:point(poses.get(a.target)!.screen,a.joint)}))};
          })};
        })});
      write('motion-spec.md',[
        '# MotionSpec '+artifact.id,'','Revision '+artifact.revision,'','Review fingerprint '+spec.reviewFingerprint,'',
        ...plan.shots.map(s=>'- '+s.key+' [0, '+s.range.endFrame+') · '+s.layers.length+' layers · '+s.attachments.length+' attachments'),
        '', 'Preview for motion review. S05 editorial timing and S07 QA are outside this artifact.','',
      ].join('\n'));
      json('validation-report.json',{...report,step:pinnedStep,validation:spec.validation,
        evidence:object(spec.reviewContent,'Review').previewSha256,evaluatedFrames:plan.evaluatedFrames,
        maxAttachmentErrorPixels:plan.maxAttachmentError});
    } else {json('validation-report.json',{...report,step:pinnedStep});process.exitCode=1;}
    console.log(JSON.stringify(report,null,2));
  }
} catch(error){
  if(error instanceof StepError && error.kind==='REVIEW') console.log(JSON.stringify({state:'BLOCKED',issue:error.message}));
  else console.error((error as Error).message);
  process.exitCode=1;
}
