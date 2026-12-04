import {randomUUID} from 'node:crypto';
import {lstatSync,mkdirSync,readFileSync,realpathSync,writeFileSync} from 'node:fs';
import {dirname,join,resolve} from 'node:path';
import {canonical,run,StepError} from '../../orchestrator/runtime.ts';
import {object,requireValid} from '../s01/input.ts';
import {verifyArtifact} from '../s01/executor.ts';
import {loadEditRequest} from './input.ts';
import {buildTimeline,createS05} from './executor.ts';
import {evaluateEdit} from './engine.ts';

try {
  const [file,option,...extra]=process.argv.slice(2);
  requireValid(file&&!extra.length,'Usage: npm run s05:run -- <request.json> [run-id]');
  const input=loadEditRequest(file),runId=option??randomUUID();
  const result=run({root:'output/orchestrator-runs',runId,mode:'EXECUTION',policy:'s05-editorial-review-v1',steps:[createS05(input,runId)]});
  const [step]=result.steps;
  const runDir=dirname(result.checkpointPath), output=join(runDir,'exports',step.ref?.sha256??step.fingerprint);
  mkdirSync(output,{recursive:true});
  requireValid(realpathSync(output)===resolve(output),'Redirected edit export directory');
  const write=(name:string,value:string)=>{
    const path=join(output,name);
    try{writeFileSync(path,value,{flag:'wx'});}
    catch(e){
      if((e as NodeJS.ErrnoException).code!=='EEXIST') throw e;
      requireValid(lstatSync(path).isFile(),'Existing export is not a regular file: '+name);
      const old=readFileSync(path,'utf8');
      requireValid(old===value||(name==='validation-report.json'&&canonical(JSON.parse(old))===canonical(JSON.parse(value))),
        'Existing export bytes differ: '+name);
    }
  };
  const json=(name:string,value:unknown)=>write(name,JSON.stringify(value,null,2)+'\n');
  const report={mode:result.mode,runId,step,checkpointPath:result.checkpointPath.replaceAll('\\','/'),outputDirectory:output.replaceAll('\\','/')};
  const {cacheHit:_hit,...pinned}=step;
  if(step.state==='VERIFIED'&&step.ref){
    const a=verifyArtifact(readFileSync(join(runDir,'artifacts',step.ref.sha256+'.json')),step.ref.sha256);
    const spec=object(a.data,'EditTimeline'), content=object(spec.reviewContent,'Editorial content'), edit=object(content.edit,'Editorial result');
    const {props}=buildTimeline(input,runId,String(object(spec.provenance,'Timeline provenance').createdAt),()=>a.id,content.previewQa);
    json('edit-timeline.json',spec);
    json('review-preview.json',{fingerprint:spec.reviewFingerprint,content});
    json('render-props.json',props);
    json('editorial-analysis.json',edit.analysis);
    json('edit-decision-list.json',edit.decisions);
    if(edit.transitionDecisions) json('transition-decision-report.json',edit.transitionDecisions);
    const frames=new Set(props.timeline.clips.flatMap(c=>[c.timeline.startFrame,c.timeline.endFrame-1]));
    json('cut-boundary-diagnostic.json',[...frames].sort((a,b)=>a-b).map(frame=>({frame,sources:evaluateEdit(props.timeline,frame)})));
    if(content.previewQa) json('technical-qa-receipt.json',content.previewQa);
    json('validation-report.json',{...report,step:pinned,validation:spec.validation});
    write('edit-timeline.md',[
      '# EditTimeline '+a.id,'','Revision '+a.revision+' · '+spec.state,'',
      'Review fingerprint '+spec.reviewFingerprint,'',
      ...props.timeline.clips.map(c=>'- '+c.id+' · '+c.shotKey+' · ['+c.timeline.startFrame+', '+c.timeline.endFrame+')'),
      '', 'Editorial preview is silent. S06 owns audio and caption alignment.','',
    ].join('\n'));
  }else{json('validation-report.json',{...report,step:pinned});process.exitCode=1;}
  console.log(JSON.stringify(report,null,2));
}catch(e){
  if(e instanceof StepError&&e.kind==='REVIEW') console.log(JSON.stringify({state:'BLOCKED',issue:e.message}));
  else console.error((e as Error).message);
  process.exitCode=1;
}
