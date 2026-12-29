import {dirname, isAbsolute, relative, resolve, sep} from 'node:path';
import {readFileSync, realpathSync} from 'node:fs';
import {canonical} from '../../orchestrator/runtime.ts';
import {list,object,readInput,requireValid,sha256,string} from '../s01/input.ts';
import {equal,loadPinnedArtifact} from '../s02/input.ts';
import {json,loadAudioRequest,pin} from '../s06/input.ts';
import type {Doc} from '../s06/input.ts';
import {decodeWav,quantizeFrame} from '../s06/dsp.ts';
import {renderCaptions} from '../s06/captions.ts';
import type {Caption} from '../s06/captions.ts';
import {compileAudio} from '../s06/planner.ts';
import {resolveTypography} from '../../typography/input.ts';

export function locator(root:string,file:string){
  readInput(root,file);
  return realpathSync(resolve(root,file));
}
export function verifiedMedia(root:string,file:string,digest:string,length:number){
  const bytes=readInput(root,file);
  requireValid(bytes.length===length&&sha256(bytes)===digest,'S06 media checksum mismatch: '+file);
  return bytes;
}

export function resolveAacBitrate(value:unknown=192){
  requireValid(value===192||value===256||value===320,'AAC bitrate must be 192, 256 or 320 kbps');
  return value;
}

export function validateMasterSampleCount(wav:Buffer,sampleFrames:unknown,frames:number,numerator:number,denominator:number){
  const expected=quantizeFrame(frames,numerator,denominator);
  requireValid(sampleFrames===expected&&decodeWav(wav).length===expected*2,'Master sample count mismatch');
}

export function validatePair(bundle:Doc,timelineRef:Doc){
  const review=object(bundle.reviewContent,'Audio review'), approval=object(bundle.approval,'Audio approval');
  const validation=object(bundle.validation,'Audio validation'), fingerprint=sha256(canonical(review));
  requireValid(timelineRef.state==='FROZEN'&&bundle.state==='FINAL'&&review.state==='FINAL'&&
    bundle.reviewFingerprint===fingerprint&&approval.fingerprint===fingerprint&&
    string(approval.reviewer,'Audio reviewer').trim()&&validation.technical==='PASS'&&validation.audioReview==='REVIEW_RECORDED',
    'Approved FINAL audio and editorial-approved FROZEN timeline required');
  requireValid(equal(review.timelineRef,timelineRef),'Audio timeline revision or checksum differs');
  return review;
}

export function loadRenderRequest(path:string){
  const workspace=realpathSync(process.cwd()), file=realpathSync(path);
  const rel=relative(workspace,file);
  requireValid(rel.startsWith('output'+sep)&&!isAbsolute(rel),'S07 request must stay inside workspace output');
  const root=dirname(file), request=json(readFileSync(file));
  const audio=loadPinnedArtifact(root,request.audio,'S06','AudioCaptionBundle',1);
  const aRequest=pin(root,request.approvedAudioRequest,'Approved S06 request');
  const approved=loadAudioRequest(locator(root,aRequest.file));
  const review=validatePair(audio.document,approved.timelineRef);
  requireValid(approved.state==='FINAL'&&!approved.reviewCandidate&&equal(approved.approval,audio.document.approval)&&
    equal(review.scriptRef,approved.scriptRef)&&equal(review.storyboardRef,approved.storyboardRef)&&equal(review.motionRef,approved.motionRef),
    'Audio approval or input dependency mismatch');
  const suppliedAudio=object(request.audio,'Audio pin');
  requireValid(suppliedAudio.reviewFingerprint===audio.document.reviewFingerprint,'Audio review fingerprint pin mismatch');
  const artifact=object(audio.artifactData,'Audio Runtime payload'), result=object(artifact.result,'Audio result');
  const audioPlan=compileAudio(approved);
  requireValid(equal(audioPlan,artifact.plan),'Approved audio plan differs from Runtime evidence');
  for(const asset of audioPlan.assets){
    if(asset.provider==='IMPORTED')requireValid(sha256(readInput(approved.root,asset.file))===asset.sha256,
      'Imported audio source checksum mismatch: '+asset.id);
  }
  const receipt=pin(root,request.audioQa,'S06 technical receipt');
  const qa=json(receipt.bytes), data=object(qa.finalAlignment,'Final alignment evidence');
  requireValid(equal(qa,review.previewQa)&&equal(qa.timelineRef,approved.timelineRef)&&qa.sourceVideoSha256===approved.preview.sha256&&
    data.renderPropsSha256===approved.renderPropsSha256&&
    equal(data.assetManifestRef,object(approved.timeline.reviewContent,'Frozen review').assetRef)&&
    data.mappingSha256===sha256(canonical(approved.map))&&data.frames===approved.map.totalFrames&&
    data.fpsNumerator===approved.fpsNumerator&&data.fpsDenominator===approved.fpsDenominator&&
    data.coverageSha256===sha256(canonical(review.coverage))&&data.cueTimingSha256===sha256(canonical(result.timings))&&
    qa.audioPlanSha256===sha256(canonical(artifact.plan))&&equal(qa.audio,result.masterQa)&&equal(qa.mux,result.mux)&&
    object(qa.audio,'Master QA').fullDecode==='PASS'&&object(qa.mux,'Mux QA').videoPacketIntegrity==='PASS','Invalid S06 technical receipt binding');
  const audioRequest=json(aRequest.bytes), pinsRoot=dirname(locator(root,aRequest.file));
  const props=pin(pinsRoot,audioRequest.renderProps,'S05 render props');
  const media=list(result.media,'S06 media').map(value=>{
    const m=object(value,'Media entry'), name=string(m.name,'Media name'), sha=string(m.sha256,'Media checksum');
    requireValid(/^[a-f0-9]{64}$/.test(sha)&&/^(?:(?:voice|music|ambience|sfx|master-mix)\.wav|audio-preview\.mp4)$/.test(name)&&
      typeof artifact.mediaRunId==='string'&&/^[\w-]+$/.test(artifact.mediaRunId),'Unsafe media locator');
    const file='orchestrator-runs/EXECUTION/'+artifact.mediaRunId+'/media/'+sha+'/'+name;
    verifiedMedia(root,file,sha,Number(m.bytes));
    return {name,sha256:sha,file};
  });
  const master=media.find(m=>m.name==='master-mix.wav');
  requireValid(new Set(media.map(m=>m.name)).size===media.length&&master&&master.sha256===qa.masterSha256&&
    media.find(m=>m.name==='audio-preview.mp4')?.sha256===qa.previewSha256,'S06 master or preview binding mismatch');
  const profile=object(request.profile,'Output profile');
  const canvas=object(approved.motionContent.plan,'Motion plan').canvas;
  const {width,height}=object(canvas,'Canvas');
  const expected={container:'mp4',video:'h264',pixelFormat:'yuv420p',width,height,
    fpsNumerator:approved.fpsNumerator,fpsDenominator:approved.fpsDenominator,frames:approved.map.totalFrames,
    audio:'aac',sampleRate:48000,channels:2,fastStart:true,aacBitrateKbps:resolveAacBitrate(profile.aacBitrateKbps)};
  requireValid(equal({...profile,aacBitrateKbps:expected.aacBitrateKbps},expected)&&[width,height].every(n=>typeof n==='number'&&Number.isInteger(n)&&n>0&&n%2===0),
    'Output profile must match frozen picture and MP4/AAC policy');
  const frames=approved.map.totalFrames, seconds=frames*approved.fpsDenominator/approved.fpsNumerator;
  validateMasterSampleCount(readInput(root,master.file),data.sampleFrames,frames,approved.fpsNumerator,approved.fpsDenominator);
  const captions=list(review.captions,'Approved captions');
  const captionStatus=object(audio.document.validation,'Bundle validation').captions;
  const voice=list(result.voiceTiming,'Approved voice timing');
  requireValid((!captions.length&&!voice.length&&captionStatus==='NOT_APPLICABLE'&&approved.audioIntent!=='VOICE_REQUIRED')||
    (captions.length>0&&captionStatus==='SEGMENT_ALIGNED'&&equal(captions,result.captions)&&
      equal(captions.map(c=>object(c,'Caption').segmentId).sort(),voice.map(c=>object(c,'Voice').segmentId).sort())),
    'Caption coverage or applicability mismatch');
  const srt=renderCaptions(captions as unknown as Caption[],frames,approved.fpsNumerator,approved.fpsDenominator);
  requireValid(srt===result.srt,'Approved sidecar SRT mismatch');
  const typography=resolveTypography(request.typography,{root,captions:captions as unknown as Caption[],frames,
    measured:voice,cuts:approved.map.clips.slice(1).map(clip=>clip.timeline.startFrame),fps:approved.fpsNumerator/approved.fpsDenominator,
    width:Number(width),height:Number(height),pictureSha256:approved.preview.sha256,audioFingerprint:audio.document.reviewFingerprint});
  const pins={audio:audio.ref,audioFingerprint:audio.document.reviewFingerprint,audioRequestSha256:aRequest.sha256,s06QaSha256:receipt.sha256,
    timeline:approved.timelineRef,script:approved.scriptRef,storyboard:approved.storyboardRef,motion:approved.motionRef,
    assets:data.assetManifestRef,renderPropsSha256:props.sha256,mappingSha256:data.mappingSha256,
    pictureSha256:approved.preview.sha256,media:media.map(({name,sha256})=>({name,sha256})),
    captionsSha256:srt?sha256(srt):null,...(typography?{typographyFingerprint:typography.fingerprint}:{})};
  const previous=request.previous===undefined?null:loadPinnedArtifact(root,request.previous,'S07','RenderArtifact',1);
  const humanReview=request.humanReview===undefined?null:pin(root,request.humanReview,'Human review record');
  requireValid(!humanReview||(previous&&request.approval===undefined),'Human review requires a pinned candidate and an approval decision inside the review record');
  return {root,profile:expected,pins,props:props.bytes,master:locator(root,master.file),picture:locator(pinsRoot,approved.preview.file),
    map:approved.map,seconds,srt,coverage:review.coverage,timings:result.timings,typography,
    masterLufs:typeof object(qa.audio,'Master QA').integratedLufs==='number'?Number(object(qa.audio,'Master QA').integratedLufs):null,
    approval:request.approval??null,previous,humanReview};
}
