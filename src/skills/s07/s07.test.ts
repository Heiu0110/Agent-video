import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mkdtempSync,writeFileSync,rmSync,mkdirSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {canonical,run} from '../../orchestrator/runtime.ts';
import type {Step} from '../../orchestrator/runtime.ts';
import {fixtureSteps} from '../../orchestrator/fixtures.ts';
import {sha256} from '../s01/input.ts';
import {tool} from '../s06/media.ts';
import {encodeWav} from '../s06/dsp.ts';
import {resolveAacBitrate,validateMasterSampleCount,validatePair,verifiedMedia} from './input.ts';
import {audioEncodeArgs,renderKey} from './render.ts';
import {verifyReceipt} from './executor.ts';
import {colorFidelity,levelFidelity,policy,readiness,validateMetadata,verifyReview} from './qa.ts';
import type {Check} from './qa.ts';

const timeline={id:'timeline',revision:6,state:'FROZEN',sha256:'b'.repeat(64)};
const review={timelineRef:timeline,state:'FINAL'};
const fingerprint=sha256(canonical(review));
const bundle={state:'FINAL',reviewContent:review,reviewFingerprint:fingerprint,approval:{reviewer:'FIXTURE',fingerprint},
  validation:{technical:'PASS',audioReview:'REVIEW_RECORDED'}};
test('1924 frames at 30 fps require exactly 3078400 stereo sample frames',()=>{
  const expected=3_078_400;
  const wav=encodeWav(new Float32Array(expected*2));
  assert.doesNotThrow(()=>validateMasterSampleCount(wav,expected,1924,30,1));
  assert.throws(()=>validateMasterSampleCount(wav,expected*2,1924,30,1),/sample count mismatch/);
  for(const count of [expected-1,expected+1]){
    assert.throws(()=>validateMasterSampleCount(wav,count,1924,30,1),/sample count mismatch/);
    const wrongLength=encodeWav(new Float32Array(count*2));
    assert.throws(()=>validateMasterSampleCount(wrongLength,expected,1924,30,1),/sample count mismatch/);
  }
});
test('S07 preserves S06 integer and fractional frame-rate rounding',()=>{
  for(const [frames,numerator,denominator,expected] of [[1,24,1,2000],[1,30000,1001,1602],[5,30000,1001,8008]]){
    const wav=encodeWav(new Float32Array(expected*2));
    assert.doesNotThrow(()=>validateMasterSampleCount(wav,expected,frames,numerator,denominator));
  }
});
test('only the exact approved FINAL and FROZEN pair can pass',()=>{
  assert.deepEqual(validatePair(bundle,timeline),review);
  assert.throws(()=>validatePair(bundle,{...timeline,revision:5}),/revision or checksum/);
  assert.throws(()=>validatePair(bundle,{...timeline,sha256:'c'.repeat(64)}),/revision or checksum/);
  assert.throws(()=>validatePair(bundle,{...timeline,state:'DRAFT'}),/FROZEN/);
  assert.throws(()=>validatePair({...bundle,state:'FINAL_CANDIDATE'},timeline),/approved FROZEN/);
  assert.throws(()=>validatePair({...bundle,approval:null},timeline),/Audio approval/);
});
test('media gate rejects changed, missing, escaped and corrupt media',t=>{
  const root=mkdtempSync(join(tmpdir(),'s07-test-'));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const file='corrupt.mp4', bytes=Buffer.from('broken media');
  writeFileSync(join(root,file),bytes);
  assert.deepEqual(verifiedMedia(root,file,sha256(bytes),bytes.length),bytes);
  assert.throws(()=>verifiedMedia(root,file,'0'.repeat(64),bytes.length),/checksum mismatch/);
  assert.throws(()=>verifiedMedia(root,'missing.mp4',sha256(bytes),bytes.length),/ENOENT/);
  assert.throws(()=>verifiedMedia(root,'../escape.mp4',sha256(bytes),bytes.length),/inside/);
  assert.throws(()=>tool('ffprobe',['-v','error','-show_format',join(root,file)]),/ffprobe failed/);
});
test('metadata checks reject profile and duration drift',()=>{
  const profile={container:'mp4',video:'h264',pixelFormat:'yuv420p',width:720,height:1280,fpsNumerator:30,
    fpsDenominator:1,frames:600,audio:'aac',sampleRate:48000,channels:2,fastStart:true,aacBitrateKbps:192 as const};
  const video={codec_type:'video',codec_name:'h264',pix_fmt:'yuv420p',color_range:'tv',width:720,height:1280,avg_frame_rate:'30/1',nb_read_frames:'600',duration:'20'};
  const audio={codec_type:'audio',codec_name:'aac',sample_rate:'48000',channels:2,duration:'20'};
  const format={format_name:'mov,mp4',duration:'20'};
  assert.doesNotThrow(()=>validateMetadata({streams:[video,audio],format},profile,20));
  assert.throws(()=>validateMetadata({streams:[{...video,pix_fmt:'yuvj420p'},audio],format},profile,20),/metadata/);
  assert.throws(()=>validateMetadata({streams:[{...video,color_range:'pc'},audio],format},profile,20),/metadata/);
  assert.throws(()=>validateMetadata({streams:[video,{...audio,duration:'19.9'}],format},profile,20),/duration/);
});
test('AAC bitrate defaults to 192, validates supported values and isolates cache and mux provenance',()=>{
  assert.equal(resolveAacBitrate(),192);
  for(const value of [null,128,250,384,'256']){
    assert.throws(()=>resolveAacBitrate(value),/bitrate/);
  }
  const environment={platform:process.platform,arch:process.arch,node:'test',renderer:'test',ffmpeg:'test',ffprobe:'test'};
  const keys=[192,256,320].map(value=>{
    const bitrate=resolveAacBitrate(value);
    const input={profile:{aacBitrateKbps:bitrate},pins:{renderPropsSha256:'props',
      media:[{name:'master-mix.wav',sha256:'master'}]}} as unknown as ReturnType<typeof loadRenderRequest>;
    assert.deepEqual(audioEncodeArgs(bitrate),['-c:a','aac','-profile:a','aac_low','-b:a',value+'k']);
    return renderKey(input,environment);
  });
  assert.equal(new Set(keys).size,3);
});
test('aligned level fidelity accepts AAC-sized differences but rejects proportional gain changes',()=>{
  const reference=Float32Array.from([.1,-.1,.15,-.15,.03,-.03]);
  assert.doesNotThrow(()=>levelFidelity(reference,reference.map(x=>x*.99),0,-26.24,-26.27));
  for(const gain of [-6,6]){
    const scaled=reference.map(x=>x*10**(gain/20));
    assert.throws(()=>levelFidelity(reference,scaled,0,null,null),/Audio level fidelity/);
    assert.throws(()=>levelFidelity(reference,reference,0,-26.24,-26.24+gain),/Audio level fidelity/);
  }
});
test('intentional silence and near-silence have a bounded PCM tolerance',()=>{
  const silence=new Float32Array(8);
  assert.equal(levelFidelity(silence,silence,0,null,null).silence,'SILENT');
  assert.throws(()=>levelFidelity(silence,silence.map(()=>.001),0,null,null),/Audio level fidelity/);
  const quiet=Float32Array.from([1/32768,-1/32768,1/32768,-1/32768]);
  assert.equal(levelFidelity(quiet,quiet,0,null,null).silence,'NEAR_SILENCE');
  assert.throws(()=>levelFidelity(quiet,quiet.map(x=>x*8),0,null,null),/Audio level fidelity/);
});
test('RGB check preserves small range-conversion differences and rejects grayscale with matched luma',t=>{
  const root=mkdtempSync(join(tmpdir(),'s07-color-'));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const reference=join(root,'reference.rgb'),actual=join(root,'actual.rgb');
  writeFileSync(reference,Buffer.from([170,90,40,40,120,180]));
  writeFileSync(actual,Buffer.from([169,92,42,41,119,179]));
  assert.ok(colorFidelity(actual,reference,2,3).meanRgbError<2);
  writeFileSync(actual,Buffer.from([108,108,108,103,103,103]));
  assert.throws(()=>colorFidelity(actual,reference,2,3),/Color fidelity/);
});
test('receipt and approval are bound to the exact MP4, policy and fingerprint',()=>{
  const r={artifactSha256:'video',manifestSha256:'manifest',mode:'EXECUTION',policy};
  assert.doesNotThrow(()=>verifyReceipt(r,'video','manifest'));
  assert.throws(()=>verifyReceipt(r,'other','manifest'),/bind/);
  assert.throws(()=>verifyReview({fingerprint:'other',artifactSha256:'video',policy},fingerprint,'video',policy),/fingerprint/);
  assert.throws(()=>verifyReview({fingerprint,artifactSha256:'video',policy},fingerprint,'video',policy),/humanReview record/);
});
test('required NOT_RUN, FAIL and unexplained non-applicability block production',()=>{
  const check:Check={id:'playback',applicable:true,required:true,method:'Human',measurement:null,evidence:[],status:'PASS',reason:''};
  assert.equal(readiness([check],false),false);
  assert.equal(readiness([check],true),true);
  for(const status of ['NOT_RUN','FAIL','NOT_APPLICABLE'] as const) assert.equal(readiness([{...check,status}],true),false);
  assert.equal(readiness([{...check,status:'NOT_APPLICABLE',applicable:false}],true),false);
});
test('verified Runtime receipt is revalidated on cache hit and invalidated by policy; fixture remains blocked',t=>{
  const root=mkdtempSync(join(tmpdir(),'s07-runtime-'));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const fixture=fixtureSteps().find(s=>s.key==='S07')!;
  let executions=0, checks=0;
  const step:Step={key:'S07',skillId:'S07',mode:'EXECUTION',kind:'RenderArtifact',dependencies:[],schemaVersions:[1],
    input:{},version:'FIXTURE',retrySafe:false,execute(){
      executions++;
      return {kind:'RenderArtifact',id:'test',revision:1,schemaVersion:1,provenance:{mode:'EXECUTION',inputs:{}},data:{productionReady:false}};
    },validate(){},verifyRenderReceipt(){checks++;}};
  const options={root,runId:'test',mode:'EXECUTION' as const,policy,steps:[step]};
  assert.equal(run(options).steps[0].state,'VERIFIED');
  assert.equal(run(options).steps[0].cacheHit,true);
  assert.equal(executions,1);
  assert.equal(checks,2);
  assert.equal(run({...options,policy:'new-policy'}).steps[0].cacheHit,false);
  assert.equal(executions,2);
  assert.equal(run({...options,runId:'fixture',steps:[{...fixture,mode:'EXECUTION',dependencies:[]}]}).steps[0].state,'BLOCKED');
});

import {humanDecision,policyFingerprint} from './human-review.ts';
import {createHumanReviewStep} from './review-executor.ts';
import type {loadRenderRequest} from './input.ts';

const reviewBytes=Buffer.from('SYNTHETIC MP4 BYTES FOR REVIEW GATE TEST ONLY');
const reviewManifest={pins:{test:true},profile:{test:true}};
const manifestBytes=Buffer.from(JSON.stringify(reviewManifest));
const reviewReceipt={policy,technical:'PASS',mode:'EXECUTION',artifactSha256:sha256(reviewBytes),manifestSha256:sha256(manifestBytes),
  checks:['technical','picture','audio','captions','visualReview','continuousPlayback','perceptualAvSync'].map((id,i)=>({
    id,required:true,applicable:id!=='captions',status:id==='captions'?'NOT_APPLICABLE':i<4?'PASS':'NOT_RUN',
    reason:id==='captions'?'Fixture has no captions':'Fixture only',
  }))};
const reviewCandidate={id:'fixture-id',revision:1,stage:'REVIEW_CANDIDATE',productionReady:false,approval:null,
  artifactSha256:sha256(reviewBytes),reviewFingerprint:sha256(canonical({manifest:reviewManifest,receipt:reviewReceipt})),
  manifest:reviewManifest,receipt:reviewReceipt};
function reviewFixture(){
  const observation={status:'PASS',observation:'Synthetic user observation for test only'};
  return {artifactId:reviewCandidate.id,artifactRevision:1,mp4Sha256:reviewCandidate.artifactSha256,
    reviewFingerprint:reviewCandidate.reviewFingerprint,qaPolicyFingerprint:policyFingerprint,reviewer:'SYNTHETIC TEST',
    reviewTime:'2026-12-05T01:00:00Z',playbackEnvironment:{player:'Fixture player',display:'Fixture display',audioOutput:'Fixture output'},
    decision:'APPROVE',openIssues:[],checks:{visualReview:{...observation},continuousPlayback:{...observation},perceptualAvSync:{...observation}}};
}

test('full human review may satisfy production policy; rejection or blocking issues prevent readiness',()=>{
  const fixture=reviewFixture();
  const outcome=humanDecision(fixture,reviewCandidate,'EXECUTION',false);
  assert.equal(outcome.productionReady,true);
  assert.equal(outcome.reviewSha256,sha256(canonical(outcome.evidence)));
  assert.equal(humanDecision({...fixture,decision:'REJECT'},reviewCandidate,'EXECUTION',false).productionReady,false);
  assert.equal(humanDecision({...fixture,openIssues:[{id:'blocker',severity:'BLOCKING',observation:'Fixture issue'}]},
    reviewCandidate,'EXECUTION',false).productionReady,false);
});

test('required playback FAIL, NOT_RUN and NOT_APPLICABLE cannot yield production readiness',()=>{
  for(const status of ['FAIL','NOT_RUN','NOT_APPLICABLE']){
    const fixture=reviewFixture();
    fixture.checks.continuousPlayback.status=status;
    assert.equal(humanDecision(fixture,reviewCandidate,'EXECUTION',false).productionReady,false);
  }
  const fixture=reviewFixture();
  fixture.checks.continuousPlayback.status='NOT_RUN';
  assert.throws(()=>humanDecision({...fixture,
    checks:{...fixture.checks,continuousPlayback:{...fixture.checks.continuousPlayback,required:false}}},
    reviewCandidate,'EXECUTION',false),/cannot override/);
});

test('human gate rejects wrong revision, MP4, candidate fingerprint, or QA policy',()=>{
  for(const patch of [{artifactRevision:2},{mp4Sha256:'wrong'},{reviewFingerprint:'wrong'}]){
    assert.throws(()=>humanDecision({...reviewFixture(),...patch},reviewCandidate,'EXECUTION',false),/exact candidate/);
  }
  assert.throws(()=>humanDecision({...reviewFixture(),qaPolicyFingerprint:'wrong'},reviewCandidate,'EXECUTION',false),/policy fingerprint/);
});

test('missing evidence or decision is rejected and SIMULATION cannot record human approval',()=>{
  const fixture=reviewFixture();
  assert.throws(()=>humanDecision({...fixture,decision:null},reviewCandidate,'EXECUTION',false),/approval decision/);
  fixture.checks.visualReview.observation=' ';
  assert.throws(()=>humanDecision(fixture,reviewCandidate,'EXECUTION',false),/playback observation/);
  assert.throws(()=>humanDecision(reviewFixture(),reviewCandidate,'SIMULATION',false),/Runtime EXECUTION/);
  const receipt={...reviewReceipt,checks:reviewReceipt.checks.map(c=>c.id==='audio'?{...c,required:false}:c)};
  assert.equal(humanDecision(reviewFixture(),{...reviewCandidate,receipt},'EXECUTION',false).productionReady,false);
});

test('Runtime review revision reuses exact published bytes without calling a renderer',t=>{
  const root=mkdtempSync(join(tmpdir(),'s07-review-test-'));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const payloads={'final-video.mp4':reviewBytes,'render-manifest.json':manifestBytes,
    'qa-receipt.json':Buffer.from(JSON.stringify(reviewReceipt))};
  const files=Object.fromEntries(Object.entries(payloads).map(([name,bytes])=>[name,sha256(bytes)]));
  const exportKey=sha256(canonical(files));
  const published=join(root,'EXECUTION','candidate','exports',exportKey);
  mkdirSync(published,{recursive:true});
  for(const [name,bytes] of Object.entries(payloads))writeFileSync(join(published,name),bytes);
  const previous={document:{...reviewCandidate,exportKey,files},ref:{id:reviewCandidate.id,revision:1,runId:'candidate'}};
  const bytes=Buffer.from(JSON.stringify(reviewFixture()));
  const input={previous,pins:reviewManifest.pins,profile:reviewManifest.profile,srt:'',
    humanReview:{bytes,sha256:sha256(bytes)}} as unknown as ReturnType<typeof loadRenderRequest>;
  const step=createHumanReviewStep(input,root,'reviewed');
  const options={root,runId:'reviewed',mode:'EXECUTION' as const,policy:policyFingerprint,steps:[step]};
  const result=run(options).steps[0];
  assert.equal(result.state,'VERIFIED');
  assert.equal(result.ref?.revision,2);
  const stored=JSON.parse(readFileSync(join(root,'EXECUTION','reviewed','artifacts',result.ref!.sha256+'.json'),'utf8'));
  assert.equal(stored.data.productionReady,true);
  assert.equal(stored.data.reviewFingerprint,reviewCandidate.reviewFingerprint);
  assert.deepEqual(readFileSync(join(root,'EXECUTION','reviewed','exports',stored.data.exportKey,'final-video.mp4')),reviewBytes);
  assert.equal(run(options).steps[0].cacheHit,true);
  writeFileSync(join(published,'final-video.mp4'),'other');
  assert.throws(()=>createHumanReviewStep(input,root,'other'),/checksum mismatch/);
});
