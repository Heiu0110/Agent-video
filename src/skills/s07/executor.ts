import {copyFileSync,existsSync,lstatSync,mkdtempSync,readFileSync,realpathSync,renameSync,rmSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {canonical} from '../../orchestrator/runtime.ts';
import type {Artifact,Json,Step} from '../../orchestrator/runtime.ts';
import {object,requireValid,sha256} from '../s01/input.ts';
import {evaluate,policy,readiness,verifyReview} from './qa.ts';
import {directory,renderKey,renderPicture} from './render.ts';
import type {Environment} from './render.ts';
import type {loadRenderRequest} from './input.ts';

type Input=ReturnType<typeof loadRenderRequest>;
const json=(value:unknown)=>JSON.stringify(JSON.parse(JSON.stringify(value)),null,2)+'\n';
export function verifyReceipt(receipt:Record<string,Json>,mp4:string,manifest:string){
  requireValid(receipt.artifactSha256===mp4&&receipt.manifestSha256===manifest&&receipt.policy===policy&&
    receipt.mode==='EXECUTION','QA receipt does not bind the final MP4 and manifest');
}
export function createS07(input:Input,env:Environment,root:string,runId:string):Step{
  const key=renderKey(input,env);
  const {aacBitrateKbps:_bitrate,...pictureProfile}=input.profile;
  const identity=sha256('S07:'+input.pins.timeline.id+':'+canonical(pictureProfile)).slice(0,32);
  const id=identity.slice(0,8)+'-'+identity.slice(8,12)+'-5'+identity.slice(13,16)+'-8'+identity.slice(17,20)+'-'+identity.slice(20);
  requireValid(!input.previous||input.previous.ref.id===id,'Previous RenderArtifact belongs to another timeline or profile');
  const revision=input.previous?input.previous.ref.revision+1:1;
  requireValid(Number.isSafeInteger(revision),'Invalid RenderArtifact revision');
  const checkPublished=(artifact:Artifact)=>{
    const data=object(artifact.data,'RenderArtifact payload');
    const manifest=object(data.manifest,'RenderManifest'), receipt=object(data.receipt,'QAReceipt'), files=object(data.files,'Export files');
    requireValid(artifact.id===id&&artifact.revision===revision&&canonical(manifest.pins)===canonical(input.pins)&&
      canonical(manifest.profile)===canonical(input.profile)&&data.productionReady===false&&data.stage==='REVIEW_CANDIDATE',
    'Render artifact differs from verified input');
    const bundle=sha256(canonical(files));
    requireValid(data.exportKey===bundle&&/^[a-f0-9]{64}$/.test(bundle),'Invalid render export key');
    const out=join(root,'EXECUTION',runId,'exports',bundle);
    requireValid(realpathSync(out)===resolve(out)&&Object.keys(files).every(n=>/^[a-z][a-z0-9.-]+$/.test(n)),'Invalid export files');
    for(const [name,digest] of Object.entries(files)){
      const path=join(out,name);
      requireValid(lstatSync(path).isFile()&&sha256(readFileSync(path))===digest,'Missing or changed S07 file: '+name);
    }
    requireValid(canonical(JSON.parse(readFileSync(join(out,'render-manifest.json'),'utf8')))===canonical(manifest)&&
      canonical(JSON.parse(readFileSync(join(out,'qa-receipt.json'),'utf8')))===canonical(receipt)&&
      data.reviewFingerprint===sha256(canonical({manifest,receipt})),'Render manifest, receipt or review fingerprint mismatch');
    verifyReceipt(receipt,String(files['final-video.mp4']),String(files['render-manifest.json']));
    requireValid(receipt.technical==='PASS'&&receipt.productionReady===false,'Technical QA gate did not pass');
  };
  return {key:'S07',skillId:'S07',version:'s07-v1',mode:'EXECUTION',kind:'RenderArtifact',schemaVersions:[1],dependencies:[],
    retrySafe:true,input:{pins:input.pins,profile:input.profile,approval:input.approval,renderKey:key,environment:env,policy,runId,
      ...(input.previous?{previous:input.previous.ref}:{})},
    execute(){
      const rendered=renderPicture(input,env,root,key);
      const parent=directory(join(root,'EXECUTION',runId,'exports')), temp=mkdtempSync(join(parent,'qa-'));
      try{
        const qa=evaluate(input,rendered.video,temp,input.typography?rendered.picture:undefined);
        const payloads=['final-video.mp4','render-manifest.json','qa-receipt.json','review-preview.json','qa-report.md',
          'validation-report.json','issue-report.json','audio-measurements.json','render-log.json','contact-sheet.bmp',
          ...(existsSync(join(temp,'cut-boundaries.bmp'))?['cut-boundaries.bmp']:[]),...(input.srt?['captions.srt']:[]),
          ...(input.typography?['typography-report.json']:[])];
        const manifest={kind:'RenderManifest',schemaVersion:1,pins:input.pins,profile:input.profile,
          captions:input.typography?{policy:'TYPOGRAPHY-1.0',mode:input.typography.captionDelivery==='SIDECAR'?
            (input.srt?'SIDECAR':'NOT_APPLICABLE'):(input.srt?'BURN_IN_AND_SIDECAR':'BURN_IN'),
            educationalOverlay:true,fingerprint:input.typography.fingerprint}:
            {policy:'approved-s06-srt-v1',mode:input.srt?'SIDECAR':'NOT_APPLICABLE',burnIn:'NOT_IMPLEMENTED'},
          provenance:rendered.record};
        const receipt={kind:'QAReceipt',schemaVersion:1,mode:'EXECUTION',policy,evaluator:input.typography?'s07-v1-typography':'s07-v1',environment:env,
          artifactSha256:rendered.record.mp4Sha256,manifestSha256:sha256(json(manifest)),
          technical:'PASS',productionReady:readiness(qa.checks,false),checks:qa.checks};
        const fingerprint=sha256(canonical({manifest,receipt} as unknown as Json));
        verifyReview(input.approval,fingerprint,rendered.record.mp4Sha256,policy);
        const issues=qa.checks.filter(c=>c.status==='NOT_RUN').map(c=>({id:c.id,severity:'REVIEW_REQUIRED',
          owner:'S07',range:{startFrame:0,endFrame:input.profile.frames},expected:'Human review PASS',
          actual:c.status,evidence:['final-video.mp4'],dependency:rendered.record.mp4Sha256,resume:c.reason}));
        const save=(name:string,value:unknown)=>writeFileSync(join(temp,name),json(value),{flag:'wx'});
        copyFileSync(rendered.video,join(temp,'final-video.mp4'));
        save('render-manifest.json',manifest);
        save('qa-receipt.json',receipt);
        save('review-preview.json',{fingerprint,manifest,receipt});
        save('validation-report.json',{state:'REVIEW_CANDIDATE',technical:'PASS',approval:null,productionReady:false});
        save('audio-measurements.json',qa.audio);
        save('render-log.json',rendered.record);
        save('issue-report.json',issues);
        writeFileSync(join(temp,'qa-report.md'),['# S07 QA','',...qa.checks.map(c=>'- '+c.id+' — '+c.status+' · '+c.reason),''].join('\n'));
        if(input.srt)writeFileSync(join(temp,'captions.srt'),input.srt,{flag:'wx'});
        if(input.typography)save('typography-report.json',{fingerprint:input.typography.fingerprint,
          fontPins:input.typography.fontPins,cues:input.typography.overlay.cues,protectedZones:input.typography.protectedZones,
          evidence:'Remotion font load and glyph bounds; final frame comparison',humanReview:'NOT_RUN'});
        for(const name of ['approved.gray','final.gray','approved.rgb','final.rgb','decoded.wav'])rmSync(join(temp,name));
        if(input.typography)for(const name of ['typography-approved.gray','typography-approved.rgb'])rmSync(join(temp,name));
        const files=Object.fromEntries(payloads.map(name=>[name,sha256(readFileSync(join(temp,name)))]));
        const exportKey=sha256(canonical(files));
        const data={kind:'RenderArtifact',id,revision,schemaVersion:1,stage:'REVIEW_CANDIDATE',render:'PASS',
          visualReview:'NOT_RUN',productionReady:false,reviewFingerprint:fingerprint,artifactSha256:rendered.record.mp4Sha256,
          approval:null,manifest,receipt,exportKey,files,...(input.previous?{previous:input.previous.ref}:{})};
        save('render-artifact.json',data);
        const out=join(parent,exportKey);
        if(!existsSync(out))renameSync(temp,out);
        requireValid(sha256(readFileSync(join(out,'render-artifact.json')))===sha256(json(data)),'RenderArtifact export differs');
        return {kind:'RenderArtifact',id,revision,schemaVersion:1,provenance:{mode:'EXECUTION',inputs:{}},data:data as unknown as Json};
      }finally{rmSync(temp,{recursive:true,force:true});}
    },
    validate(artifact){
      const data=object(artifact.data,'RenderArtifact');
      const out=join(root,'EXECUTION',runId,'exports',String(data.exportKey));
      requireValid(/^[a-f0-9]{64}$/.test(String(data.exportKey))&&realOutput(out,artifact.data),'Invalid RenderArtifact export');
    },
    verifyRenderReceipt:checkPublished,
  };
}
function realOutput(path:string,data:Json){
  const file=resolve(path,'render-artifact.json');
  return realpathSync(path)===resolve(path)&&lstatSync(file).isFile()&&
    canonical(JSON.parse(readFileSync(file,'utf8')))===canonical(data);
}
