import {randomUUID} from 'node:crypto';
import {linkSync,lstatSync,mkdirSync,mkdtempSync,readFileSync,realpathSync,rmSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {canonical,StepError} from '../../orchestrator/runtime.ts';
import type {Json,Step} from '../../orchestrator/runtime.ts';
import {object,readInput,requireValid,sha256,string} from '../s01/input.ts';
import {digestPattern,equal,revisionValid} from '../s02/input.ts';
import {phrases,renderCaptions} from './captions.ts';
import type {Caption} from './captions.ts';
import {decodeWav,encodeWav,place,quantizeFrame,rate,stats} from './dsp.ts';
import {inspectMaster,muxPreview} from './media.ts';
import {alignmentFeedback,compileAudio,integer,mismatchDiagnostic,mismatchPrefix,roles} from './planner.ts';
import {renderAsset} from './providers.ts';
import type {Doc,loadAudioRequest} from './input.ts';
import {requiredCoverage,verifyCoverageSignals} from './coverage.ts';
import type {CueSignal} from './coverage.ts';
import type {Role} from './planner.ts';
import {approvedSoundDesign} from './sound-design.ts';
import {balanceVoice,checkVoiceWindows,maskingLevel} from './mix-intelligence.ts';

type Input=ReturnType<typeof loadAudioRequest>;
type Result=Omit<ReturnType<typeof buildMix>,'isolatedSignals'>&{isolatedSignals?:CueSignal[]};
const version='s06-v1';
const qaPolicy='s06-technical-preview-v1';
const allowedMedia=new Set(['voice.wav','music.wav','ambience.wav','sfx.wav','master-mix.wav','audio-preview.mp4']);

export function mediaPath(root:string,runId:string,checksum:string,name:string){
  requireValid(/^[a-zA-Z0-9][a-zA-Z0-9_-]*$/.test(runId)&&digestPattern.test(checksum)&&allowedMedia.has(name),
    'Invalid S06 media locator');
  return join(root,'EXECUTION',runId,'media',checksum,name);
}

function checkPinnedInputs(input:Input,plan:ReturnType<typeof compileAudio>){
  for(const asset of plan.assets){
    if(asset.provider==='IMPORTED') requireValid(sha256(readInput(input.root,asset.file))===asset.sha256,
      'Imported audio pin mismatch: '+asset.id);
  }
}

function buildMix(input:Input,root:string,runId:string,plan:ReturnType<typeof compileAudio>,
  coverage:ReturnType<typeof requiredCoverage>){
  const parent=join(root,'EXECUTION',runId,'media');
  mkdirSync(parent,{recursive:true});
  requireValid(realpathSync(parent)===resolve(parent),'Redirected S06 media location');
  const temp=mkdtempSync(join(parent,'qa-'));
  try{
    const bank=new Map(plan.assets.map(asset=>[asset.id,renderAsset(asset,{root:input.root,temp,key:asset.id})]));
    const compiled=plan.cues.map(c=>{
      const source=bank.get(c.assetId)!;
      const end=c.sourceEnd??source.samples.length/2;
      const count=end-c.sourceStart;
      requireValid(end<=source.samples.length/2&&count>0,'Audio source range outside media');
      if(c.offsetSample+count>c.limitSample) {
        const asset=plan.assets.find(a=>a.id===c.assetId)!;
        const checksum=asset.provider==='IMPORTED'?asset.sha256:sha256(encodeWav(source.samples));
        const diag=mismatchDiagnostic(input.timeline,input.timelineRef,input.plan.feedbackRound,c,count,checksum);
        throw new StepError('REVIEW',mismatchPrefix+JSON.stringify(diag));
      }
      return {...c,end,count};
    });
    const voices=compiled.filter(c=>c.role==='VOICE');
    const voiceWindows=voices.map(c=>({start:c.offsetSample,end:c.offsetSample+c.count}));
    const mixing=plan.mixing;
    const balances=new Map(mixing?voices.map((c,index)=>[c.id,balanceVoice(
      bank.get(c.assetId)!.samples.slice(c.sourceStart*2,c.end*2),mixing,temp,index,c.gainDb)] as const):[]);
    if(mixing)checkVoiceWindows(voiceWindows);
    const stems=new Map(roles.map(r=>[r,new Float32Array(plan.totalSamples*2)]));
    const toleranceSamples=Math.ceil(rate*input.fpsDenominator/input.fpsNumerator);
    const isolatedSignals:CueSignal[]=[];
    const timings=compiled.map(c=>{
      const samples=bank.get(c.assetId)!.samples;
      const signal=place(stems.get(c.role)!,{samples,from:c.sourceStart,to:c.end,offset:c.offsetSample,gainDb:balances.get(c.id)?.gainDb??c.gainDb,
        fadeIn:c.fadeIn,fadeOut:c.fadeOut,pan:c.pan,duck:c.role==='MUSIC',...(mixing?{envelope:mixing}:{})},voiceWindows);
      isolatedSignals.push({cueId:c.id,...signal});
      const onset=c.event?signal.firstActiveSample:null;
      if(c.event&&(onset===null||onset-c.offsetSample>toleranceSamples)){
        throw new StepError('REVIEW','Event onset outside one frame: '+c.id);
      }
      return {cueId:c.id,scheduledSample:c.offsetSample,sourceSampleRange:{start:c.sourceStart,end:c.end},
        endSample:c.offsetSample+c.count,onsetSample:onset,deviationMs:onset===null?null:(onset-c.offsetSample)*1000/rate,
        evidence:c.reason};
    });
    const master=new Float32Array(plan.totalSamples*2);
    for(const stem of stems.values()) for(let i=0;i<master.length;i++) master[i]+=stem[i];
    const masterPeak=stats(master);
    requireValid(masterPeak.clippedSampleFrames===0,'Premaster clipping detected');
    verifyCoverageSignals(coverage,plan,timings,master,stems,isolatedSignals);
    const media:{name:string;sha256:string;bytes:number}[]=[];
    const save=(name:string,bytes:Buffer)=>{
      const checksum=sha256(bytes), path=mediaPath(root,runId,checksum,name), dir=resolve(path,'..');
      mkdirSync(dir,{recursive:true});
      requireValid(realpathSync(dir)===dir,'Redirected S06 media digest directory');
      const staging=join(temp,name);
      writeFileSync(staging,bytes,{flag:'wx'});
      try{linkSync(staging,path);}
      catch(e){
        if((e as NodeJS.ErrnoException).code!=='EEXIST') throw e;
        requireValid(lstatSync(path).isFile()&&readFileSync(path).equals(bytes),'Existing audio media differs');
      }
      media.push({name,sha256:checksum,bytes:bytes.length});
      return path;
    };
    for(const [role,stem] of stems) if(compiled.some(c=>c.role===role)) save(role.toLowerCase()+'.wav',encodeWav(stem));
    const masterPath=save('master-mix.wav',encodeWav(master));
    const measured=inspectMaster(masterPath,plan.totalSamples);
    if(mixing)requireValid(measured.truePeakDbTP!==null&&measured.truePeakDbTP<=mixing.ceilingDbTP||masterPeak.peakDbFS===null,
      'Master exceeds configured true-peak ceiling or could not be measured');
    const mixEvidence=mixing?{policy:mixing,segments:[...balances].map(([cueId,data])=>({cueId,...data})),
      masking:maskingLevel(stems.get('VOICE')!,master.map((v,i)=>v-stems.get('VOICE')![i]),voiceWindows),
      speakerConsistency:'NOT_RUN'}:undefined;
    const sustained=compiled.filter(c=>c.role==='MUSIC'||c.role==='AMBIENCE').map(c=>({
      start:c.offsetSample+c.fadeIn,end:c.offsetSample+c.count-c.fadeOut,
    }));
    const unintendedSilence=measured.silence.filter(gap=>sustained.some(s=>
      Math.min(gap.endSample,s.end)-Math.max(gap.startSample,s.start)>=rate*.18));
    const masterQa={...measured,unintendedSilence,
      silencePolicy:'At least 180 ms below -60 dBFS; unintended within sustained music/ambience excluding planned fades'};
    const inputVideo=readInput(input.root,input.preview.file);
    requireValid(sha256(inputVideo)===input.preview.sha256,'Picture MP4 changed before mux');
    const videoPath=join(temp,'picture.mp4'), muxPath=join(temp,'mux.mp4');
    writeFileSync(videoPath,inputVideo,{flag:'wx'});
    const mux=muxPreview(videoPath,masterPath,muxPath,input.map.totalFrames,plan.totalSamples/rate);
    save('audio-preview.mp4',readFileSync(muxPath));
    const captions:Caption[]=voices.map(c=>{
      const durationFrames=Math.ceil(c.count*input.fpsNumerator/(rate*input.fpsDenominator));
      return {startFrame:c.frame,endFrame:c.frame+durationFrames,
        segmentId:c.segmentRef.id,segmentRevision:c.segmentRef.revision,text:c.spoken!};
    }).sort((a,b)=>a.startFrame-b.startFrame);
    const srt=renderCaptions(captions,input.map.totalFrames,input.fpsNumerator,input.fpsDenominator);
    const voiceTiming=voices.map(c=>({mode:'MEASURED',shotRef:c.shotRef,segmentId:c.segmentRef.id,segmentRevision:c.segmentRef.revision,
      timeline:{startFrame:c.frame,endFrame:c.endFrame},durationFrames:Math.ceil(c.count*input.fpsNumerator/(rate*input.fpsDenominator)),
      storyboardRef:input.storyboardRef,motionRef:input.motionRef,unit:'SEGMENT',wordTiming:'NOT_RUN',phrases:phrases(c.spoken!),
      silence:stats(bank.get(c.assetId)!.samples.slice(c.sourceStart*2,c.end*2)).silence}));
    const feedback=voices.length&&input.state==='PROVISIONAL'&&input.plan.compatibilityProbe!==true ? alignmentFeedback(input.timeline,input.timelineRef,
      integer(input.plan.feedbackRound,1,2,'Feedback round'),'MEASURED','ALIGNED'):null;
    const meters=Array.from({length:120},(_,i)=>{
      const start=Math.floor(i*plan.totalSamples/120),end=Math.floor((i+1)*plan.totalSamples/120);
      let peak=0;for(let j=start*2;j<end*2;j++) peak=Math.max(peak,Math.abs(master[j]));
      return Number(peak.toFixed(5));
    });
    const assetEvidence=plan.assets.map(({id,...asset})=>{
      const decoded=bank.get(id)!;
      return {id,...asset,normalizedSha256:sha256(encodeWav(decoded.samples)),
        normalizedSampleFrames:decoded.samples.length/2,format:decoded.format,codec:decoded.codec,
        generation:asset.provider==='PROCEDURAL'?'SYNTHESIZED':'IMPORTED_NORMALIZED'};
    });
    return {media,assetEvidence,timings,captions,srt,voiceTiming,feedback,meters,masterQa,mux,toleranceSamples,isolatedSignals,
      ...(mixEvidence?{mixEvidence}:{})};
  }finally{
    requireValid(realpathSync(temp)===resolve(temp)&&temp.startsWith(join(parent,'qa-')),'Invalid S06 temporary media location');
    rmSync(temp,{recursive:true,force:true});
  }
}

export function verifyFreezeReuse(draft:Doc,frozen:Doc,draftExportSha256:string,renderPropsSha256:string){
  const lineage=object(object(frozen.provenance,'Frozen provenance').previous,'Frozen predecessor');
  const content=object(frozen.reviewContent,'Frozen review');
  requireValid(draft.state==='DRAFT'&&frozen.state==='FROZEN'&&draft.id===frozen.id&&
    Number(frozen.revision)===Number(draft.revision)+1&&lineage.id===draft.id&&lineage.revision===draft.revision&&
    lineage.sha256===draftExportSha256&&draft.reviewFingerprint===frozen.reviewFingerprint&&
    equal(draft.approval,frozen.approval)&&equal(draft.reviewContent,content)&&content.draftSha256===renderPropsSha256,
  'Media reuse requires the exact approved DRAFT and unchanged frozen picture, timing and dependencies');
}

function recheckTiming(plan:ReturnType<typeof compileAudio>,result:Result){
  requireValid(result.timings.length===plan.cues.length,'Cue timing evidence count mismatch');
  for(const cue of plan.cues){
    const timing=result.timings.find(t=>t.cueId===cue.id);
    const asset=result.assetEvidence.find(a=>a.id===cue.assetId);
    requireValid(timing&&asset,'Missing verified cue timing or asset');
    const end=cue.sourceEnd??asset.normalizedSampleFrames;
    requireValid(timing.scheduledSample===cue.offsetSample&&timing.sourceSampleRange.start===cue.sourceStart&&
      timing.sourceSampleRange.end===end&&end<=asset.normalizedSampleFrames&&end>cue.sourceStart&&
      timing.endSample===cue.offsetSample+end-cue.sourceStart&&timing.endSample<=cue.limitSample,
    'Frozen cue timing differs from pin: '+cue.id);
  }
}

function makeBundle(input:Input,runId:string,at:string,id:string,plan:ReturnType<typeof compileAudio>,result:Result,
  coverage:ReturnType<typeof verifyCoverageSignals>,freezeEvidence:Json,soundDesign:ReturnType<typeof approvedSoundDesign>):
  Record<string,Json>&{id:string;revision:number}{
  const master=result.media.find(m=>m.name==='master-mix.wav')!, preview=result.media.find(m=>m.name==='audio-preview.mp4')!;
  const receipt={policy:qaPolicy,timelineRef:input.timelineRef,sourceVideoSha256:input.preview.sha256,
    audioPlanSha256:sha256(canonical(plan)),masterSha256:master.sha256,previewSha256:preview.sha256,
    audio:result.masterQa,mux:result.mux,perceptualAvSync:'NOT_RUN',
    ...(result.mixEvidence?{mixEvidence:result.mixEvidence}:{}),
    ...(freezeEvidence===null?{}:{finalAlignment:{freezeEvidence,renderPropsSha256:input.renderPropsSha256,
      assetManifestRef:object(input.timeline.reviewContent,'Frozen review').assetRef,
      mappingSha256:sha256(canonical(input.map)),frames:input.map.totalFrames,fpsNumerator:input.fpsNumerator,
      fpsDenominator:input.fpsDenominator,sampleFrames:plan.totalSamples,
      cueTimingSha256:sha256(canonical(result.timings)),coverageSha256:sha256(canonical(coverage)),
      mediaMeasurements:'REUSED_VERIFIED_BYTES',timingAndCoverage:'RECHECKED'}})};
  const tracks=roles.map(role=>({role,stem:result.media.find(m=>m.name===role.toLowerCase()+'.wav')??null,
    cues:plan.cues.filter(c=>c.role===role)}));
  const compatibilityProbe=input.plan.compatibilityProbe===true;
  const reviewContent={policy:soundDesign||compatibilityProbe||plan.cues.some(c=>c.role==='VOICE')?'s06-audio-review-v3':'s06-audio-review-v2',
    ...(compatibilityProbe?{evaluationScope:'VOICE_ONLY_COMPATIBILITY_PROBE'}:{}),
    ...(soundDesign?{soundDesign:{fingerprint:soundDesign.fingerprint,approval:soundDesign.approval,
      instruction:soundDesign.content.instruction,events:soundDesign.content.events}}:{}),
    timelineRef:input.timelineRef,scriptRef:input.scriptRef,
    storyboardRef:input.storyboardRef,motionRef:input.motionRef,state:input.state,audioIntent:input.audioIntent,tracks,
    audioAssets:result.assetEvidence,captions:result.captions,
    alignment:{timings:result.timings,eventOnsetMethod:result.isolatedSignals?'ISOLATED_POST_PROCESS':'LEGACY_PRE_PAN_AND_MIX'},
    coverage,previewQa:receipt};
  const fingerprint=sha256(canonical(reviewContent));
  const approval=checkAudioApproval(input.approval,fingerprint);
  const stage=audioRelease(input.state,input.reviewCandidate,approval);
  const {state}=stage;
  const old=input.previous?.document;
  if(old){
    const previousReview=object(old.reviewContent,'Prior audio review');
    const upstream=object(previousReview.timelineRef,'Prior audio timeline');
    requireValid(old.kind==='AudioCaptionBundle'&&old.schemaVersion===1&&revisionValid(old.revision)&&
      old.reviewFingerprint===sha256(canonical(previousReview))&&upstream.id===input.timelineRef.id&&
      revisionValid(upstream.revision)&&upstream.revision<=input.timelineRef.revision,'Invalid audio lineage');
    if(upstream.revision===input.timelineRef.revision) requireValid(equal(upstream,input.timelineRef),'Prior audio timeline pin differs');
    if(equal(previousReview,reviewContent)&&equal(old.approval,approval)&&old.state===state){
      return {...old,id,revision:old.revision};
    }
  }
  const revision=old?Number(old.revision)+1:1;
  requireValid(revisionValid(revision)&&(!old||id===old.id),'Invalid audio revision');
  return {kind:'AudioCaptionBundle',schemaVersion:1,id,revision,state,
    provenance:{mode:'EXECUTION',skillId:'S06',skillVersion:version,runId,createdAt:at,
      previous:old?{id,revision:old.revision,sha256:input.previous!.ref.exportSha256}:null},
    reviewContent,reviewFingerprint:fingerprint,approval,validation:{technical:'PASS',audioReview:approval?'REVIEW_RECORDED':'PENDING_REVIEW',
      captions:result.captions.length?'SEGMENT_ALIGNED':'NOT_APPLICABLE',captionReason:result.captions.length?null:'No approved spoken cues',
      voiceNaturalness:'NOT_RUN',speechClarity:'NOT_RUN',wordLevelAlignment:'NOT_RUN',
      transcriptReview:'NOT_RUN',pronunciation:'NOT_RUN',perceptualAvSync:'NOT_RUN',
      handoff:compatibilityProbe?{...stage.handoff,provisionalAlignmentReady:false}:stage.handoff}};
}

export function audioRelease(state:string,reviewCandidate:boolean,approval:ReturnType<typeof checkAudioApproval>){
  requireValid(!reviewCandidate||(state==='FINAL'&&!approval),'Final review candidate cannot record approval');
  requireValid(state!=='FINAL'||approval||reviewCandidate,'FINAL requires explicit audio approval');
  return {state:reviewCandidate?'FINAL_CANDIDATE':state,handoff:{provisionalAlignmentReady:state==='PROVISIONAL',
    ready:state==='FINAL'&&!!approval,productionReady:false}};
}

export function checkAudioApproval(value:Json,fingerprint:string){
  if(value===null) return null;
  const a=object(value,'Audio approval');
  requireValid(a.fingerprint===fingerprint,'Audio approval fingerprint mismatch');
  return {reviewer:string(a.reviewer,'Audio reviewer'),fingerprint};
}

function readVerifiedMedia(root:string,mediaRunId:string,result:Result,plan:ReturnType<typeof compileAudio>,frames:number){
  const names=new Set(result.media.map(m=>m.name));
  requireValid(names.size===result.media.length&&names.has('master-mix.wav')&&names.has('audio-preview.mp4')&&
    result.masterQa.fullDecode==='PASS'&&result.mux.videoPacketIntegrity==='PASS'&&result.mux.fullDecode==='PASS'&&
    result.masterQa.sampleFrames===plan.totalSamples&&result.mux.verifiedVideoPackets===frames,'Missing audio verification');
  const read=new Map<string,Float32Array>();
  for(const m of result.media){
    const p=mediaPath(root,mediaRunId,m.sha256,m.name);
    requireValid(realpathSync(p)===resolve(p)&&lstatSync(p).isFile(),'Invalid verified media path');
    const bytes=readFileSync(p);
    requireValid(bytes.length===m.bytes&&sha256(bytes)===m.sha256,'Audio media checksum mismatch');
    if(m.name.endsWith('.wav')){
      const wave=decodeWav(bytes);
      requireValid(wave.length===plan.totalSamples*2,'Verified audio duration mismatch');
      read.set(m.name,wave);
    }
  }
  const master=read.get('master-mix.wav')!;
  requireValid(stats(master).clippedSampleFrames===0,'Verified master contains clipping');
  const stems=new Map<Role,Float32Array>();
  for(const r of roles){
    const s=read.get(r.toLowerCase()+'.wav');
    if(s) stems.set(r,s);
  }
  return {master,stems};
}

export function createS06(input:Input,root:string,runId:string):Step{
  const {root:_root,script:_script,board:_board,motionContent:_motion,preview,...pins}=input;
  const plan=compileAudio(input);
  checkPinnedInputs(input,plan);
  const soundDesign=approvedSoundDesign(input,plan);
  const compatibilityProbe=input.plan.compatibilityProbe===true;
  requireValid(input.plan.compatibilityProbe===undefined||compatibilityProbe,'Invalid compatibility probe flag');
  requireValid(!compatibilityProbe||(input.state==='PROVISIONAL'&&!input.reuseMedia&&input.approval===null&&
    !soundDesign&&plan.cues.length>0&&plan.cues.every(c=>c.role==='VOICE')),
  'Compatibility probe requires unapproved PROVISIONAL voice-only execution');
  const authorizedCues=new Set(soundDesign?.content.events.map(event=>event.cueId));
  const reuse=input.reuseMedia?(()=>{
    const previous=input.previous!;
    const data=object(previous.artifactData,'Previous audio artifact');
    const result=object(data.result,'Previous media evidence') as unknown as Result;
    const review=object(previous.document.reviewContent,'Previous audio review');
    requireValid(review.evaluationScope!=='VOICE_ONLY_COMPATIBILITY_PROBE','Compatibility probe media cannot be reused for handoff');
    const reviewedDesign=review.soundDesign===undefined?null:object(review.soundDesign,'Previous sound design');
    requireValid((reviewedDesign?.fingerprint??null)===(soundDesign?.fingerprint??null),'Previous sound design approval differs');
    const qa=object(review.previewQa,'Previous audio receipt');
    const priorTimeline=input.reuseFromTimeline;
    let freezeEvidence:Json=null;
    if(priorTimeline){
      verifyFreezeReuse(priorTimeline.document,input.timeline,priorTimeline.ref.exportSha256,input.renderPropsSha256);
      const priorReviewFingerprint=string(priorTimeline.document.reviewFingerprint,'Prior editorial fingerprint');
      requireValid(equal(review.timelineRef,{...priorTimeline.ref,reviewFingerprint:priorReviewFingerprint,state:'DRAFT'})&&
        previous.document.state==='PROVISIONAL'&&
        checkAudioApproval(previous.document.approval, string(previous.document.reviewFingerprint,'Prior audio fingerprint'))&&
        object(previous.document.validation,'Previous validation').audioReview==='REVIEW_RECORDED',
      'Cross-freeze reuse requires the approved provisional bundle for that exact DRAFT');
      freezeEvidence={draftTimelineRef:review.timelineRef,provisionalBundleRef:previous.ref,
        provisionalReceiptSha256:sha256(canonical(qa))};
    }else{
      requireValid(equal(review.timelineRef,input.timelineRef)&&
        (previous.document.state===input.state||previous.document.state==='FINAL_CANDIDATE'&&input.state==='FINAL'),
      'Previous audio media is not bound to this timeline and stage');
      if(qa.finalAlignment) freezeEvidence=object(qa.finalAlignment,'Previous final alignment').freezeEvidence;
    }
    requireValid(equal(data.plan,plan)&&equal(qa.timelineRef,review.timelineRef)&&review.audioIntent===input.audioIntent&&
      equal(review.scriptRef,input.scriptRef)&&equal(review.storyboardRef,input.storyboardRef)&&equal(review.motionRef,input.motionRef)&&
      sha256(canonical(review))===previous.document.reviewFingerprint&&
      object(previous.document.validation,'Previous audio validation').technical==='PASS'&&
      qa.audioPlanSha256===sha256(canonical(plan))&&qa.sourceVideoSha256===input.preview.sha256&&
      equal(qa.audio,result.masterQa)&&equal(qa.mux,result.mux)&&
      qa.masterSha256===result.media.find(m=>m.name==='master-mix.wav')?.sha256&&
      qa.previewSha256===result.media.find(m=>m.name==='audio-preview.mp4')?.sha256,
    'Previous audio media is not bound to the exact audio plan and picture');
    return {result,freezeEvidence,mediaRunId:typeof data.mediaRunId==='string'?data.mediaRunId:previous.ref.runId};
  })():null;
  const mediaRunId=reuse?.mediaRunId??runId;
  const verify=(result:Result)=>{
    const evidence=readVerifiedMedia(root,mediaRunId,result,plan,input.map.totalFrames);
    if(reuse?.freezeEvidence) recheckTiming(plan,result);
    return verifyCoverageSignals(requiredCoverage(input,plan,authorizedCues),plan,result.timings,evidence.master,evidence.stems,result.isolatedSignals);
  };
  const upgraded=compatibilityProbe||!!soundDesign||plan.cues.some(c=>c.role==='VOICE');
  return {key:'S06',skillId:'S06',mode:'EXECUTION',kind:'AudioCaptionBundle',version:upgraded?'s06-v1.2.1':'s06-v1.1.1',schemaVersions:[1],dependencies:[],
    retrySafe:true,input:{plan,timelineRef:pins.timelineRef,scriptRef:pins.scriptRef,storyboardRef:pins.storyboardRef,
      motionRef:pins.motionRef,previous:pins.previous,state:pins.state,approval:pins.approval,audioIntent:pins.audioIntent,
      feedbackRound:input.plan.feedbackRound??null,previewSha256:preview.sha256,reuseMedia:input.reuseMedia,
      ...(upgraded?{compatibilityProbe,soundDesign: soundDesign?{fingerprint:soundDesign.fingerprint,approval:soundDesign.approval}:null}:{}),
      ...(input.state==='FINAL'?{reviewCandidate:input.reviewCandidate,reuseFromTimeline:input.reuseFromTimeline?.ref??null,
        renderPropsSha256:input.renderPropsSha256}:{}),runId},
    execute(){
      const coverageRequirements=requiredCoverage(input,plan,authorizedCues);
      const result=reuse?.result??buildMix(input,root,runId,plan,coverageRequirements);
      const coverage=verify(result);
      const id=input.previous?.ref.id??randomUUID();
      const bundle=makeBundle(input,runId,new Date().toISOString(),id,plan,result,coverage,reuse?.freezeEvidence??null,soundDesign);
      return {kind:'AudioCaptionBundle',schemaVersion:1,id,revision:bundle.revision,
        provenance:{mode:'EXECUTION',inputs:{}},data:{bundle,plan,result,mediaRunId}};
    },
    validate(artifact){
      const data=object(artifact.data,'Audio artifact'), bundle=object(data.bundle,'Audio bundle');
      requireValid(equal(data.plan,plan)&&data.mediaRunId===mediaRunId,'Audio plan or media origin mismatch');
      const result=object(data.result,'Audio result') as unknown as Result;
      const t=string(object(bundle.provenance,'Audio provenance').createdAt,'Audio timestamp');
      requireValid(Number.isFinite(Date.parse(t))&&new Date(t).toISOString()===t,'Invalid audio timestamp');
      if(reuse) requireValid(equal(result,reuse.result),'Reused media metadata mismatch');
      const expected=makeBundle(input,runId,t,artifact.id,plan,result,verify(result),reuse?.freezeEvidence??null,soundDesign);
      requireValid(expected.revision===artifact.revision&&equal(expected,bundle),'Audio bundle mismatch');
    }};
}
