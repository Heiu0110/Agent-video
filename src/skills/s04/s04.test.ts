import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdirSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname,join,relative} from 'node:path';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import type {TestContext} from 'node:test';
import {canonical,run} from '../../orchestrator/runtime.ts';
import type {Json,Step} from '../../orchestrator/runtime.ts';
import {sha256} from '../s01/input.ts';
import {createS03,reviewAssets} from '../s03/executor.ts';
import {loadAssetRequest} from '../s03/input.ts';
import {evaluate,neutral,point,sample,validateTrack} from './engine.ts';
import type {Keyframe,Pose} from './engine.ts';
import {buildMotion,createS04} from './executor.ts';
import {loadMotionRequest} from './input.ts';
import {buildPlan,frameAt} from './plan.ts';
import {checkPreviewReceipt,inspectMotionPreview,resolvePreviewTool} from './preview-qa.ts';

const id=(n:number)=>'40000000-0000-4000-8000-'+String(n).padStart(12,'0');
const k=(frame:number,pose:Pose=neutral,easing:Keyframe['easing']='linear')=>({frame,pose,easing});

function setup(t:TestContext,approved=true){
  const root=mkdtempSync(join(tmpdir(),'agent-video-s04-'));
  t.after(()=>rmSync(root,{force:true,recursive:true}));
  function write(path:string,value:string){
    const absolute=join(root,path);
    mkdirSync(dirname(absolute),{recursive:true});
    writeFileSync(absolute,value);
    return sha256(value);
  }
  const save=(path:string,value:unknown)=>write(path,JSON.stringify(value,null,2)+'\n');
  const rel=(path:string)=>relative(root,path).replaceAll('\\','/');
  const scriptRef={kind:'Script',id:id(1),revision:1,sha256:'1'.repeat(64),exportSha256:'2'.repeat(64),runId:'test'};
  const definition={issues:[],assets:[{key:'plant',category:'SUBJECT',parentKey:null,requirement:'Plant'},
    {key:'leaf',category:'SUBJECT_PART',parentKey:'plant',requirement:'Leaf'}],
    scenes:[{key:'scene',order:1,shots:[{key:'shot',order:1,sceneKey:'scene',startMs:0,endMs:1000,assetKeys:['plant','leaf']}]}]};
  const fingerprint=sha256(canonical({policy:'s02-human-review-v1',scriptRef,storyboard:definition}));
  const board={kind:'Storyboard',schemaVersion:1,id:id(2),revision:1,scriptRef,
    provenance:{mode:'EXECUTION',skillId:'S02',skillVersion:'s02-v1',runId:'board',createdAt:'2026-12-04T00:00:00.000Z',previous:null},
    storyboard:{...definition,scenes:[{...definition.scenes[0],id:id(3),revision:1,
      shots:[{...definition.scenes[0].shots[0],id:id(4),revision:1}]}]},
    approval:{reviewer:'S04 test',fingerprint},validation:{technical:'PASS',quality:'REVIEW_RECORDED',reviewFingerprint:fingerprint,
      handoff:{ready:true,reason:null}}};
  const fixture:Step={key:'S02',skillId:'S02',mode:'EXECUTION',version:'test',kind:'Storyboard',schemaVersions:[1],
    input:null,dependencies:[],retrySafe:true,execute:()=>({kind:'Storyboard',schemaVersion:1,id:board.id,revision:1,
      provenance:{mode:'EXECUTION',inputs:{}},data:board}),validate:()=>{}};
  const boardRun=run({root,runId:'board',mode:'EXECUTION',policy:'test',steps:[fixture]});
  const storyboard={id:board.id,revision:1,file:'board.json',checkpoint:rel(boardRun.checkpointPath),
    exportSha256:save('board.json',board),artifactSha256:boardRun.steps[0].ref!.sha256,reviewFingerprint:fingerprint};
  const variant={key:'base',shapes:[{type:'ellipse',cx:300,cy:300,rx:60,ry:40,fill:'#576839'}]};
  const design={strategy:'VECTOR_FIRST',canvas:{width:720,height:1280},style:'Test only',gradients:[],layers:[
    {key:'plant',parentKey:null,requirementKey:'plant',pivot:[.5,.5],z:0,variants:[variant]},
    {key:'leaf',parentKey:'plant',requirementKey:'leaf',pivot:[.5,.5],z:0,variants:[variant]}],
    states:[{key:'base',shotKey:'shot',label:'Test only',uses:[{layer:'plant',variant:'base'},{layer:'leaf',variant:'base'}]}]};
  const requestS03='assets.json';
  save(requestS03,{storyboard,design});
  const review=reviewAssets(loadAssetRequest(join(root,requestS03)));
  if(approved) save(requestS03,{storyboard,design,approval:{reviewer:'S04 test',fingerprint:review.fingerprint}});
  const assetRun=run({root,runId:'asset',mode:'EXECUTION',policy:'test',
    steps:[createS03(loadAssetRequest(join(root,requestS03)),'asset')]});
  const assetRef=assetRun.steps[0].ref!;
  const payload=JSON.parse(readFileSync(join(dirname(assetRun.checkpointPath),'artifacts',assetRef.sha256+'.json'),'utf8')).data;
  const assets={...assetRef,file:'export/asset-manifest.json',checkpoint:rel(assetRun.checkpointPath),
    exportSha256:save('export/asset-manifest.json',payload.manifest),artifactSha256:assetRef.sha256,reviewFingerprint:review.fingerprint};
  for(const [path,svg] of Object.entries(payload.visualFiles)) write('export/'+path,svg as string);
  const request={storyboard,assets,plan:{shots:[{shotKey:'shot',layers:[{layer:'plant',track:[k(0),k(29,[24,10,0,1,1,1,1])]}],
    attachments:[{child:'leaf',target:'plant',anchor:[360,640],joint:[340,620]}]}]}};
  const load=(value:unknown=request)=>{
    save('motion.json',value);
    return loadMotionRequest(join(root,'motion.json'));
  };
  return {root,load,request,write};
}

test('blocks unapproved S03 and mismatched pinned dependencies or SVG bytes',t=>{
  const unapproved=setup(t,false);
  assert.throws(()=>unapproved.load(),/S04 input blocked/);
  const {load,request,write}=setup(t);
  for(const field of ['exportSha256','artifactSha256','reviewFingerprint'] as const) {
    assert.throws(()=>load({...request,assets:{...request.assets,[field]:'0'.repeat(64)}}),/S04 input blocked/);
  }
  assert.throws(()=>load({...request,assets:{...request.assets,id:id(8)}}),/S04 input blocked/);
  write('export/vectors/layer-leaf--base.svg','<svg/>');
  assert.throws(()=>load(),/Asset SVG checksum mismatch/);
});

test('rejects out-of-range, nonfinite, zero scale and unordered keyframes',()=>{
  for(const bad of [[k(0),k(30)],[k(0),k(0)],[k(0),k(8),k(4)],[k(-1)],[k(2)]]) {
    assert.throws(()=>validateTrack(bad,30),/Keyframes/);
  }
  for(const n of [NaN,Infinity,0,-1]) {
    assert.throws(()=>validateTrack([k(0,[0,0,0,n,1,1,1])],30),/Invalid transform/);
  }
  assert.equal(frameAt(50,30,1),2);
  assert.equal(frameAt(20000,30,1),600);
});

test('interpolation endpoints and easing are deterministic',()=>{
  const target:Pose=[16,24,20,2,3,.5,0];
  const track=[k(0,neutral,'smooth'),k(8,target)];
  assert.deepEqual(sample(track,0),neutral);
  assert.deepEqual(sample(track,8),target);
  assert.deepEqual(sample(track,2),sample(track,2));
  assert.equal(sample(track,2)[0],2.5);
  assert.deepEqual(sample([k(0,neutral,'hold'),k(8,target)],7),neutral);
});

test('radial reveal is validated and retains authored local coordinates',t=>{
  const {load,request}=setup(t);
  const changed=structuredClone(request);
  const track=changed.plan.shots[0].layers[0];
  const reveal={origin:[300,300],radius:110,feather:16};
  Object.assign(track,{radialReveal:reveal});
  assert.deepEqual(buildPlan(load(changed)).shots[0].layers[0].radialReveal,reveal);
  reveal.feather=110;
  assert.throws(()=>buildPlan(load(changed)),/Invalid radial reveal feather/);
});

test('hierarchy rotates around pivot and attachment follows transformed target through camera',t=>{
  const {load}=setup(t);
  const plan=buildPlan(load());
  const shot=plan.shots[0];
  shot.layers[0].track=[k(0,[5,3,90,2,1,.5,1])];
  shot.camera=[k(0,[8,6,0,2,2,1,1])];
  const pose=evaluate(shot,0,[360,640]);
  assert.deepEqual(point(pose.get('plant')!.world,[360,640]),[365,643]);
  assert.deepEqual(point(pose.get('plant')!.world,[361,640]),[365,645]);
  assert.deepEqual(point(pose.get('leaf')!.screen,[360,640]),point(pose.get('plant')!.screen,[340,620]));
  assert.equal(pose.get('leaf')!.opacity,.5);
  assert.deepEqual(pose,evaluate(shot,0,[360,640]));
  shot.attachments.push({child:'plant',target:'leaf',anchor:[360,640],joint:[340,620]});
  assert.throws(()=>evaluate(shot,0,[360,640]),/dependency cycle/);
});

test('motion revisions keep stable ID and invalidate cache on motion or asset dependency changes',t=>{
  const {root,load,request}=setup(t);
  const original=load(), runId='motion', date='2026-12-04T00:00:00.000Z';
  const launch=(input:ReturnType<typeof loadMotionRequest>)=>run({root,runId,mode:'EXECUTION',policy:'test',
    steps:[createS04(input,runId)]});
  const first=launch(original);
  assert.equal(first.steps[0].state,'VERIFIED');
  assert.deepEqual(first.steps.map(s=>s.key),['S04']);
  assert.equal(launch(original).steps[0].cacheHit,true);
  const one=buildMotion(original,runId,date,()=>id(7));
  const altered=structuredClone(request);
  altered.plan.shots[0].layers[0].track[1].pose[0]=55;
  const modified=load(altered);
  assert.equal(launch(modified).steps[0].cacheHit,false);
  const revised=buildMotion({...modified,previous:{spec:one.spec,sha256:sha256(canonical(one.spec))}},runId,date,()=>id(8));
  assert.equal(revised.id,one.id);
  assert.equal(revised.revision,2);
  const same=buildMotion({...original,previous:{spec:one.spec,sha256:sha256(canonical(one.spec))}},runId,date,()=>id(8));
  assert.equal(same.revision,1);
  const dependency={...original,assetRef:{...original.assetRef,sha256:'a'.repeat(64)}};
  assert.equal(launch(dependency).steps[0].cacheHit,false);
});

test('CLI resumes checkpoint without rewriting the immutable report',t=>{
  const {root,load}=setup(t);
  load();
  const cli=fileURLToPath(new URL('./cli.ts',import.meta.url));
  const invoke=()=>spawnSync(process.execPath,['--disable-warning=MODULE_TYPELESS_PACKAGE_JSON',cli,'motion.json','cache'],
    {cwd:root,encoding:'utf8'});
  const first=invoke();
  assert.equal(first.status,0,first.stderr);
  const reportPath=join(root,JSON.parse(first.stdout).outputDirectory,'validation-report.json');
  const bytes=readFileSync(reportPath);
  const second=invoke();
  assert.equal(second.status,0,second.stderr);
  assert.equal(JSON.parse(second.stdout).step.cacheHit,true);
  assert.deepEqual(readFileSync(reportPath),bytes);
  const modified={...JSON.parse(bytes.toString('utf8')),evaluatedFrames:100};
  writeFileSync(reportPath,JSON.stringify(modified));
  const refused=invoke();
  assert.equal(refused.status,1);
  assert.match(refused.stderr,/Existing export bytes differ/);
  assert.equal(readFileSync(reportPath,'utf8'),JSON.stringify(modified));
});

test('approval pins plan, dependency and preview checksum',t=>{
  const {load}=setup(t);
  const input=load(), date='2026-12-04T00:00:00.000Z';
  const create=(value:typeof input,receipt:unknown=null)=>buildMotion(value,'test',date,()=>id(9),receipt);
  const draft=create(input).spec;
  const content=draft.reviewContent as Record<string,Json>;
  const evidence={sha256:'a'.repeat(64),draftSha256:String(content.draftSha256)};
  const receipt={policy:'s04-preview-technical-v1',mp4Sha256:evidence.sha256,renderInputSha256:evidence.draftSha256,
    probe:'PASS',decode:'PASS',renderProvenance:'NOT_VERIFIED',
    video:{width:720,height:1280,fps:'30/1',frameCount:30,videoDuration:1,containerDuration:1,codec:'h264'}};
  const pending=create({...input,evidence},receipt).spec;
  const approval={reviewer:'test only',fingerprint:pending.reviewFingerprint};
  assert.equal((create({...input,evidence,approval},receipt).spec.validation as {handoff:{ready:boolean}}).handoff.ready,true);
  assert.throws(()=>create({...input,approval}),/matching plan/);
  assert.throws(()=>create({...input,evidence:{...evidence,sha256:'b'.repeat(64)},approval},receipt),/receipt checksum/);
  assert.throws(()=>create({...input,assetRef:{...input.assetRef,sha256:'c'.repeat(64)},evidence,approval},receipt),/matching plan/);
  const motion=structuredClone(input);
  const p=motion.plan.shots as typeof input.plan.shots & Array<{layers:Array<{track:Keyframe[]}>}>;
  p[0].layers[0].track[1].pose[0]=90;
  assert.throws(()=>create({...motion,evidence,approval}),/different render input/);
});

test('preview QA rejects a 22-byte ftyp impostor with a matching checksum',()=>{
  const fake=Buffer.alloc(22);
  fake.write('ftyp',4);
  assert.throws(()=>inspectMotionPreview(fake,{sha256:sha256(fake),draftSha256:'a'.repeat(64)},
    {canvas:{width:16,height:16},fpsNumerator:30,fpsDenominator:1,evaluatedFrames:30}),/ffprobe rejected/);
});

test('preview QA probes and decodes a real MP4, checks metadata and rejects swapped receipts',t=>{
  const root=mkdtempSync(join(tmpdir(),'agent-video-preview-fixture-'));
  t.after(()=>rmSync(root,{force:true,recursive:true}));
  const clip=join(root,'fixture.mp4');
  // A solid-color 16×16 PNG keeps the real decoder test independent of the pilot.
  const frame=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAIAAACQkWg2AAAAFElEQVR4nGOIIBEwjGoY1TB8NQAAWrwIEE+snLMAAAAASUVORK5CYII=','base64');
  const encode=spawnSync(resolvePreviewTool('ffmpeg'),['-v','error','-f','image2pipe','-vcodec','png',
    '-framerate','30','-i','pipe:0','-c:v','libx264','-pix_fmt','yuv420p',clip],
  {input:Buffer.concat(Array(30).fill(frame)),encoding:'utf8',windowsHide:true,timeout:30000});
  assert.equal(encode.status,0,encode.stderr??encode.error?.message);
  const bytes=readFileSync(clip);
  const binding={sha256:sha256(bytes),draftSha256:'a'.repeat(64)};
  const expected={canvas:{width:16,height:16},fpsNumerator:30,fpsDenominator:1,evaluatedFrames:30};
  const receipt=inspectMotionPreview(bytes,binding,expected);
  assert.equal(receipt.decode,'PASS');
  assert.equal(receipt.renderProvenance,'NOT_VERIFIED');
  for(const mismatch of [{...expected,canvas:{width:32,height:16}}, {...expected,fpsNumerator:25},
    {...expected,evaluatedFrames:29}]){
    assert.throws(()=>inspectMotionPreview(bytes,binding,mismatch),/metadata does not match/);
  }
  assert.throws(()=>checkPreviewReceipt({...receipt,video:{...receipt.video as Record<string,Json>,videoDuration:2}},
    binding,expected),/metadata does not match/);
  assert.throws(()=>checkPreviewReceipt(receipt,{...binding,sha256:'b'.repeat(64)},expected),/receipt checksum mismatch/);
  assert.throws(()=>checkPreviewReceipt(receipt,{...binding,draftSha256:'b'.repeat(64)},expected),/receipt checksum mismatch/);
});
