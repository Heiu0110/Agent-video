import {randomUUID} from 'node:crypto';
import {lstatSync,mkdirSync,readFileSync,realpathSync,writeFileSync} from 'node:fs';
import {dirname,join,resolve} from 'node:path';
import {canonical,run,StepError} from '../../orchestrator/runtime.ts';
import {object,requireValid,sha256} from '../s01/input.ts';
import {verifyArtifact} from '../s01/executor.ts';
import {createS06,mediaPath} from './executor.ts';
import {json,loadAudioRequest,loadSources} from './input.ts';
import {compileAudio,earlyVoice,mismatchPrefix,records} from './planner.ts';
import {phrases} from './captions.ts';
import {requiredCoverage,resolveVoiceClaim} from './coverage.ts';
import {soundDesignPreview} from './sound-design.ts';

const root='output/orchestrator-runs';
try{
  const [path,option,...rest]=process.argv.slice(2);
  requireValid(path&&!rest.length,'Usage: npm run s06:run -- <request.json> [run-id|--voice-timing|--sound-design-preview]');
  if(option==='--voice-timing'){
    const file=realpathSync(path), request=json(readFileSync(file));
    const sources=loadSources(dirname(file),request);
    const voiceTiming=earlyVoice(request,sources);
    const shots=records(sources.board.scenes,'Scenes').flatMap(scene=>records(scene.shots,'Shots'));
    console.log(JSON.stringify({mode:'ESTIMATED',voiceTiming:voiceTiming.map(v=>{
      const text=resolveVoiceClaim(sources.script,shots.find(s=>s.id===v.shotRef.id)!,v.segmentId,v.segmentRevision);
      return {...v,text,phrases:phrases(text)};
    })},null,2));
  }else if(option==='--sound-design-preview'){
    const input=loadAudioRequest(path), plan=compileAudio(input);
    const preview=soundDesignPreview(input,plan);
    requireValid(preview&&!input.reuseMedia&&input.approval===null&&input.plan.compatibilityProbe===undefined,
      'Sound design preview requires a proposed plan');
    requiredCoverage(input,plan,new Set(preview.content.events.map(event=>event.cueId)));
    console.log(JSON.stringify(preview,null,2));
  }else{
    const input=loadAudioRequest(path),runId=option??randomUUID();
    const runResult=run({root,runId,mode:'EXECUTION',policy:'s06-audio-review-v1',steps:[createS06(input,root,runId)]});
    const [step]=runResult.steps, runDir=dirname(runResult.checkpointPath);
    const out=join(runDir,'exports',step.ref?.sha256??step.fingerprint);
    mkdirSync(out,{recursive:true});
    requireValid(realpathSync(out)===resolve(out),'Redirected S06 export path');
    const write=(name:string,bytes:string)=>{
      const target=join(out,name);
      try{writeFileSync(target,bytes,{flag:'wx'});}
      catch(e){
        if((e as NodeJS.ErrnoException).code!=='EEXIST') throw e;
        requireValid(lstatSync(target).isFile(),'Invalid export target');
        const old=readFileSync(target,'utf8');
        requireValid(old===bytes||(name==='validation-report.json'&&canonical(JSON.parse(old))===canonical(JSON.parse(bytes))),
          'Existing export bytes differ: '+name);
      }
    };
    const save=(name:string,value:unknown)=>write(name,JSON.stringify(value,null,2)+'\n');
    const posix=(path:string)=>path.replaceAll('\\','/');
    const report={mode:runResult.mode,runId,step,checkpointPath:posix(runResult.checkpointPath),outputDirectory:posix(out)};
    const {cacheHit:_cacheHit,...pinned}=step;
    if(step.state==='VERIFIED'&&step.ref){
      const a=verifyArtifact(readFileSync(join(runDir,'artifacts',step.ref.sha256+'.json')),step.ref.sha256);
      const data=object(a.data,'Audio artifact'), bundle=object(data.bundle,'Bundle'), result=object(data.result,'Audio evidence');
      const review=object(bundle.reviewContent,'Audio review');
      save('audio-caption-bundle.json',bundle);
      save('audio-plan.json',data.plan);
      save('review-preview.json',{fingerprint:bundle.reviewFingerprint,content:review});
      save('technical-qa-receipt.json',review.previewQa);
      save('audio-coverage-report.json',review.coverage);
      save('captions.json',{status:Array.isArray(result.captions)&&result.captions.length?'SEGMENT_ALIGNED':'NOT_APPLICABLE',cues:result.captions});
      if(typeof result.srt==='string'&&result.srt) write('captions.srt',result.srt);
      if(Array.isArray(result.voiceTiming)&&result.voiceTiming.length) save('voice-timing.json',result.voiceTiming);
      if(result.feedback){
        save('alignment-feedback.json',result.feedback);
        save('alignment-feedback-pin.json',{file:'alignment-feedback.json',sha256:sha256(JSON.stringify(result.feedback,null,2)+'\n')});
      }
      save(input.state==='FINAL'?'final-alignment-report.json':'provisional-alignment-report.json',
        {timeline:input.timelineRef,state:bundle.state,toleranceSamples:result.toleranceSamples,
        eventTimings:review.alignment,signalEvidence:object(review.coverage,'Coverage').cueSignals,
        voiceTiming:result.voiceTiming,perceptualAvSync:'NOT_RUN'});
      requireValid(Array.isArray(result.media)&&Array.isArray(result.meters),'Invalid export media evidence');
      const media=result.media.map(v=>{
        const ref=object(v,'Media ref');
        return {...ref,file:posix(mediaPath(root,String(data.mediaRunId),String(ref.sha256),String(ref.name)))};
      });
      const peaks=result.meters.map(Number);
      const bars=peaks.map((v,i)=>`<path d="M ${36+i*7} ${136-v*100} V ${136+v*100}" stroke="#7fdbbf" stroke-width="4"/>`).join('');
      const event=Array.isArray(result.timings)?result.timings.map(v=>object(v,'Timing')).filter(v=>v.onsetSample!==null)
        .map(v=>`<path d="M ${36+Number(v.scheduledSample)/(Number(object(data.plan,'Plan').totalSamples))*833} 53 V 74" stroke="#ffc881" stroke-width="2"/>`).join(''):'';
      write('waveform-diagnostic.svg',`<svg xmlns="http://www.w3.org/2000/svg" width="914" height="240"><rect width="100%" height="100%" fill="#102b25"/><g fill="#f5ebcc" font-family="Arial"><text x="36" y="31" font-size="20">S06 · Master mix peak envelope and event markers</text><text x="36" y="218">0 s</text><text x="820" y="218">${Number(object(result.masterQa,'QA').seconds)} s</text></g><path d="M 36 136 H 869" stroke="#52776b"/>${event}${bars}</svg>\n`);
      save('validation-report.json',{...report,step:pinned,validation:bundle.validation,media});
      console.log(JSON.stringify({...report,media},null,2));
    }else{
      const message=step.issue?.message;
      if(message?.startsWith(mismatchPrefix)){
        const diagnostic=object(JSON.parse(message.slice(mismatchPrefix.length)),'Audio mismatch diagnostic');
        save('alignment-mismatch.json',diagnostic);
        if(diagnostic.s05Feedback){
          save('alignment-feedback.json',diagnostic.s05Feedback);
          save('alignment-feedback-pin.json',{file:'alignment-feedback.json',sha256:sha256(JSON.stringify(diagnostic.s05Feedback,null,2)+'\n')});
        }
      }
      save('validation-report.json',{...report,step:pinned});
      console.log(JSON.stringify(report,null,2));
      process.exitCode=1;
    }
  }
}catch(e){
  if(e instanceof StepError&&e.kind==='REVIEW') console.log(JSON.stringify({state:'BLOCKED',issue:e.message}));
  else console.error((e as Error).message);
  process.exitCode=1;
}
