import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {adaptScript, capabilityProfile} from './production-input.ts';
import {dependencies, handoff, requestFor, taskIds} from './production-plan.ts';
import {creativeAuthorization, creativePackage, delegatedDecision, selectPolicy} from './director-policy.ts';
import {sha256} from '../skills/s01/input.ts';
import {nativeCreative,checkCreativeHandoff,checkCreativeRender} from './native-creative.ts';
import {canonical} from './runtime.ts';
import type {Json} from './runtime.ts';
import {taskFingerprint} from './production-routing.ts';
import {creativeEventOrder,previewSelection} from './native-preview-input.ts';
import {checkNativePreviewAssets,checkNativePreviewOrder,loadNativePreview,nativePreviewRenderer} from './native-preview.ts';
import {nativePreviewFixture} from './native-preview.fixture.ts';
import {compareRegions,parityAnchors,structuralParity} from './creative-parity.ts';
import type {Picture} from './creative-parity.ts';
import {assertAutonomousAudioRights,autonomousIntake,autonomousReceipt,autonomousAuthorization,deliverAutonomous,localAudioResources} from './autonomous-policy.ts';

const text = 'The seed rolls downhill.';
const brief = adaptScript('script.md', Buffer.from(text));
const spp = {
  version: 'SPP-1.0', canonicalScript: text, productionBrief: {genre: 'story'}, sceneProductionDirection: {},
  voicePlan: {estimatedSeconds: 2.5}, audioDirection: {}, captionsAndOnScreenText: {text: 'Opening title'},
  capabilityRequirements: [], productionHandoff: {},
};
const asPackage = (data: unknown) => adaptScript('script.json', Buffer.from(JSON.stringify(data)));

test('Creative parity finds asset, motion, semantic prop and formula regressions in all profiles',()=>{
  const layer=(key:string)=>({key,asset:{sha256:key},variant:'base',parent:null,z:1,pivot:[.5,.5],
    motionPivot:[.5,.5],placement:[0,0,1],reveal:'down',revealBand:[0,1280],track:[
    {frame:0,easing:'hold',pose:[0,0,0,1,1,0,1]},{frame:20,easing:'hold',pose:[1,0,0,1,1,1,1]},
  ]});
  for(const profile of ['EDUCATION_MOTION','QUIZ_MOTION','ANIMATED_EXPLAINER_2D']){
    const f=nativePreviewFixture(profile),pkg=nativeCreative(asPackage(f.spp),f.scope,'DIRECTOR')!;
    const picture={motion:{canvas:{width:720,height:1280},fpsNumerator:30,fpsDenominator:1,shots:[
      {key:f.shotKey,sceneRef:{key:'coin-scene'},camera:[],attachments:[],layers:[layer('waiter'),layer('menu'),layer('soup'),layer('coffee')]},
    ]},timeline:{clips:[{shotKey:f.shotKey,source:{startFrame:0,endFrame:90},timeline:{startFrame:0,endFrame:90}}]},
    typography:{fonts:[{sha256:'font'}],cues:[{id:'arrival',font:0,startFrame:43,endFrame:90,
      lines:[{text:'Formula'}],component:{placement:{x:.1,y:.2,width:.8,height:.1}}}]}} as unknown as Picture;
    assert.deepEqual(structuralParity(pkg,picture,picture,[f.shotKey]),[]);
    const retimed=structuredClone(picture);
    retimed.typography!.cues[0].startFrame+=3;
    assert.deepEqual(structuralParity(pkg,picture,retimed,[f.shotKey]),[]);
    const reveal=parityAnchors(pkg,picture,retimed,[f.shotKey]).find(a=>a.id==='arrival/reveal')!;
    assert.deepEqual([reveal.preview,reveal.final],[43,46]);
    const mutate=(edit:(p:Picture)=>void,expected:RegExp)=>{
      const next=structuredClone(picture);edit(next);
      assert.match(structuralParity(pkg,picture,next,[f.shotKey]).join('\n'),expected);
    };
    mutate(p=>p.motion.shots[0].layers.shift(),/Missing layer.*waiter/);
    mutate(p=>p.motion.shots[0].layers[1].track.pop(),/motion or visibility changed.*menu/);
    mutate(p=>{p.motion.shots[0].layers[2].track[0].pose[5]=1;},/visibility changed.*soup/);
    mutate(p=>{p.typography!.cues[0].component!.placement!.height=.41;},/layout changed.*arrival-note/);
    mutate(p=>p.typography!.cues.pop(),/Missing typography cue arrival-note/);
  }
});

test('Creative parity tiles detect a localized visual loss despite a small global average',()=>{
  const a=Buffer.alloc(96*170*3),b=Buffer.from(a);
  for(let row=0;row<8;row++)b.fill(255,row*96*3,row*96*3+8*3);
  const regions=compareRegions(a,b,[{id:'whole',x:0,y:0,w:96,h:170},{id:'cue',x:0,y:0,w:8,h:8}]);
  assert(regions[0].meanRgbError<4);
  assert.equal(regions[1].meanRgbError,255);
});

function nativeFixture(profile='EDUCATION_MOTION'){
  const manifest={version:'NATIVE-CREATIVE-1.0',revision:1,scriptSha256:sha256(text),timing:'MEASURED_BINDINGS',limitations:[],
    components:[
      {id:'guide',kind:'CHARACTER',owner:'s03',shot:'opening',key:'guide-layer',variant:'base',dependencies:[]},
      {id:'gesture',kind:'MOTION',owner:'s04',shot:'opening',key:'guide-layer',dependencies:['guide']},
      {id:'label',kind:'LAYOUT',owner:'s07',shot:'opening',key:'intro',dependencies:['gesture']},
    ]};
  const input={...spp,productionBrief:{productionProfile:profile},sceneProductionDirection:{concept:'Illustrated opening'},
    sourceNotes:{nativeCreativePackage:manifest}};
  const track=[
    {frame:0,pose:[0,0,0,1,1,1,1],easing:'linear'},
    {frame:12,pose:[0,12,0,1,1,1,1],easing:'hold'},
  ];
  const start={$bind:{producer:'early-voice',type:'frame',path:['document','segments','0','range','startFrame']}};
  const scope={version:'DIRECTOR-SCOPE-1.0',voice:'REQUIRED',spoken:[],earlyVoice:{fps:30},recipes:{
    s02:{plan:{scenes:[{key:'intro',shots:[{key:'opening',assetKeys:['character']}]}]}},
    s03:{design:{layers:[{key:'guide-layer',requirementKey:'character',variants:[{key:'base',shapes:[]}]}],
      states:[{key:'opening-state',shotKey:'opening',uses:[{layer:'guide-layer',variant:'base'}]}]}},
    s04:{plan:{shots:[{shotKey:'opening',layers:[{layer:'guide-layer',track}]}]}},
    's05-draft':{edit:{clips:[{shotKey:'opening'}]}},
    's06-provisional':{plan:{}},
    s07:{typography:{direction:{cues:[{id:'intro',startFrame:start,endFrame:30,component:{placement:{x:.1,y:.1,width:.8,height:.1}}}]}}},
  }};
  return {manifest,input,scope,track};
}

test('Native creative scope pins unchanged script and supports the three production profiles',()=>{
  for(const profile of ['EDUCATION_MOTION','QUIZ_MOTION','ANIMATED_EXPLAINER_2D']){
    const f=nativeFixture(profile), input=asPackage(f.input);
    const built=creativePackage('native-fixture',input,{}, {}, f.scope);
    assert.equal(built.content.canonicalScript,text);
    assert.equal(built.content.nativeCreativePackage?.profile,profile);
    assert.deepEqual(built.content.nativeCreativePackage?.timingBindings,['/s07/typography/direction/cues/0/startFrame']);
    assert.equal(built.fingerprint,sha256(canonical(built.content)));
    assert.throws(()=>nativeCreative(asPackage({...f.input,canonicalScript:text+' Changed.'}),f.scope,'DIRECTOR'),/Script digest mismatch/);
  }
});

test('Native creative scope blocks missing assets, motion and mismatched dependencies',()=>{
  const asset=nativeFixture();
  asset.scope.recipes.s03.design.layers=[];
  assert.throws(()=>nativeCreative(asPackage(asset.input),asset.scope,'DIRECTOR'),/asset layer/);
  const motion=nativeFixture();
  motion.scope.recipes.s04.plan.shots[0].layers=[];
  assert.throws(()=>nativeCreative(asPackage(motion.input),motion.scope,'DIRECTOR'),/authored motion/);
  const dep=nativeFixture();
  dep.manifest.components[1].dependencies=['unknown'];
  assert.throws(()=>nativeCreative(asPackage(dep.input),dep.scope,'DIRECTOR'),/dependency shot mismatch/);
  const variant=nativeFixture();
  variant.scope.recipes.s03.design.states[0].uses[0].variant='other';
  assert.throws(()=>nativeCreative(asPackage(variant.input),variant.scope,'DIRECTOR'),/variant mismatch/);
  const fixed=nativeFixture();
  fixed.manifest.timing='FIXED';
  assert.throws(()=>nativeCreative(asPackage(fixed.input),fixed.scope,'DIRECTOR'),/forbids Early Voice/);
  const misplaced=nativeFixture();
  Object.assign(misplaced.scope.recipes.s02.plan.scenes[0],{
    title:misplaced.scope.recipes.s07.typography.direction.cues[0].startFrame,
  });
  assert.throws(()=>nativeCreative(asPackage(misplaced.input),misplaced.scope,'DIRECTOR'),/non-timing field/);
});

test('Native creative handoff checks placement, actual motion and resolving within the frozen shot',()=>{
  const f=nativeFixture(), pkg=nativeCreative(asPackage(f.input),f.scope,'DIRECTOR');
  assert(pkg);
  const state={shotRef:{key:'opening'},layers:[{layerId:'guide-pin',variant:'base'}]};
  const asset={states:[state],layers:[{key:'guide-layer',id:'guide-pin'}]};
  checkCreativeHandoff(pkg,'s03',asset,{});
  assert.throws(()=>checkCreativeHandoff(pkg,'s03',{...asset,states:[{...state,layers:[]}]},{}),/layer lost/);
  const motion={reviewContent:{plan:{shots:[{key:'opening',layers:[{key:'guide-layer',variant:'base',track:f.track}]}]}}};
  checkCreativeHandoff(pkg,'s04',motion,f.scope.recipes.s04);
  assert.throws(()=>checkCreativeHandoff(pkg,'s04',JSON.parse(JSON.stringify(motion).replaceAll('"hold"','"linear"')),f.scope.recipes.s04),/motion dependency lost/);
  const render=(startFrame:number,endFrame:number)=>({typography:{direction:{cues:[{id:'intro',startFrame,endFrame}]}}});
  const timeline={reviewContent:{edit:{map:{clips:[{shotKey:'opening',timeline:{startFrame:0,endFrame:60}}]}}}};
  checkCreativeHandoff(pkg,'s05-freeze',timeline,{});
  checkCreativeRender(pkg,render(10,30),timeline);
  checkCreativeRender(pkg,render(20,40),timeline);
  assert.throws(()=>checkCreativeRender(pkg,render(55,70),timeline),/outside its approved shot/);
  assert.equal(nativeCreative(asPackage(f.input),f.scope,'DIRECTOR')?.checksum,pkg.checksum);
});

test('Native creative pin invalidation leaves existing task cache keys dependency-scoped',()=>{
  const f=nativeFixture(), input=asPackage(f.input);
  const initial=creativePackage('native-fixture',input,{}, {},f.scope);
  const pins={'s06-final':{revision:1,exportSha256:'a'}} as Record<string,Json>;
  const render=f.scope.recipes.s07;
  const reused=taskFingerprint('s07',render,pins,'DIRECTOR');
  assert.equal(taskFingerprint('s07',structuredClone(render),structuredClone(pins),'DIRECTOR'),reused);
  f.scope.recipes.s07.typography.direction.cues[0].component.placement.x=.12;
  const next=creativePackage('native-fixture',input,{}, {},f.scope);
  assert.notEqual(next.fingerprint,initial.fingerprint);
  assert.notEqual(next.content.nativeCreativePackage?.recipeSha256,initial.content.nativeCreativePackage?.recipeSha256);
  assert.notEqual(taskFingerprint('s07',render,pins,'DIRECTOR'),reused);
  assert.notEqual(taskFingerprint('s07',render,{'s06-final':{revision:2,exportSha256:'b'}},'DIRECTOR'),reused);
  assert.throws(()=>creativeAuthorization(next,{decision:'APPROVE_AND_DELEGATE',reviewer:'fixture',fingerprint:initial.fingerprint}),/package changed/);
});

test('Native preview approval binds run, recipe, renderer, scope and evidence even on resume',t=>{
  const fixture=nativePreviewFixture(), input=asPackage(fixture.spp);
  const pkg=nativeCreative(input,fixture.scope,'DIRECTOR')!;
  const run='native-review-fixture',renderer=nativePreviewRenderer();
  const selection=previewSelection(pkg,[{shotKey:fixture.shotKey,source:{startFrame:0,endFrame:90},
    timeline:{startFrame:0,endFrame:90}}],[fixture.shotKey]);
  assert.throws(()=>previewSelection(pkg,[],[fixture.shotKey]),/cover selected native shots/);
  const eventOrder=[['coin-slide/1'],['arrival-note']];
  const assetInventory=[{path:'vectors/coin.svg',sha256:sha256('fixture vector')}];
  const key=sha256(canonical({version:'NATIVE-PREVIEW-1.0',runId:run,packageChecksum:pkg.checksum,renderer,
    selection,order:eventOrder,assets:assetInventory}));
  const root=mkdtempSync(join(tmpdir(),'native-preview-contract-'));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const locator='native-creative-preview/'+key+'/receipt.json';
  const folder=join(root,'native-creative-preview',key);
  mkdirSync(folder,{recursive:true});
  // Synthetic bytes exercise receipt integrity only. The native render proof is separate.
  const props='fixture props',mp4='fixture media',propsSha256=sha256(props),mp4Sha256=sha256(mp4);
  const receipt={version:'NATIVE-PREVIEW-1.0',runId:run,packageChecksum:pkg.checksum,recipeSha256:pkg.recipeSha256,
    revision:pkg.revision,renderer,selection,eventOrder,assetInventory,propsSha256,mp4Sha256,
    qa:{probe:'PASS',decode:'PASS',mp4Sha256,renderInputSha256:propsSha256}};
  writeFileSync(join(folder,'receipt.json'),JSON.stringify(receipt));
  writeFileSync(join(folder,'render-props.json'),props);
  writeFileSync(join(folder,'preview.mp4'),mp4);
  const preview=loadNativePreview(run,pkg,locator,root);
  const bound=creativePackage(run,input,{}, {},fixture.scope,preview);
  const approval={decision:'APPROVE_AND_DELEGATE',reviewer:'fixture',fingerprint:bound.fingerprint};
  assert.equal(creativeAuthorization(bound,approval)?.fingerprint,bound.fingerprint);
  const intake=autonomousIntake(run,input,fixture.scope,{version:'AUTONOMOUS-INTAKE-1.0',runId:run,
    scriptSha256:sha256(input.script),ownerRequestSha256:sha256('Fixture only'),channel:'English',usage:'NONCOMMERCIAL'});
  const review={previewReceiptSha256:preview.sha256,observations:[{shot:fixture.shotKey,frame:43,
    observation:'Fixture review record for contract test',decision:'ACCEPT'}]};
  const receiptAuto=autonomousReceipt(bound,intake,review);
  const authority=autonomousAuthorization(receiptAuto,receiptAuto);
  assert.equal(delegatedDecision('s02',authority,bound.fingerprint,{}).native.reviewer,'AUTONOMOUS_SYSTEM');
  assert.throws(()=>autonomousAuthorization(receiptAuto,{...receiptAuto,runId:'wrong'}),/stale or outside/);
  assert.throws(()=>autonomousReceipt(bound,intake,{...review,observations:[]}),/acceptance evidence/);
  assert.throws(()=>autonomousReceipt(bound,intake,{...review,previewReceiptSha256:'other'}),/stale/);
  const bare=creativePackage(run,input,{}, {},fixture.scope);
  assert.throws(()=>creativeAuthorization(bare,{...approval,fingerprint:bare.fingerprint}),/rendered preview receipt/);
  assert.throws(()=>loadNativePreview('other-run',pkg,locator,root),/different package or run/);
  const changed=nativePreviewFixture();
  changed.scope.recipes.s07.typography.direction.cues[0].startFrame++;
  assert.throws(()=>loadNativePreview(run,nativeCreative(asPackage(changed.spp),changed.scope,'DIRECTOR')!,locator,root),/different package/);
  checkNativePreviewAssets(preview.receipt,{reviewContent:{files:assetInventory}});
  assert.throws(()=>checkNativePreviewAssets(preview.receipt,{reviewContent:{files:[]}}),/asset bytes differ/);
  writeFileSync(join(folder,'receipt.json'),JSON.stringify({...receipt,renderer:{...renderer,composition:'IndependentDemo'}}));
  assert.throws(()=>loadNativePreview(run,pkg,locator,root),/renderer changed/);
  writeFileSync(join(folder,'receipt.json'),JSON.stringify(receipt));
  writeFileSync(join(folder,'preview.mp4'),'modified after cached review');
  assert.throws(()=>loadNativePreview(run,pkg,locator,root),/preview.mp4 checksum mismatch/);
});

test('Native preview event order permits retiming but rejects an early reveal',()=>{
  const f=nativePreviewFixture(),pkg=nativeCreative(asPackage(f.spp),f.scope,'DIRECTOR')!;
  const order=(offset:number,reveal:number)=>creativeEventOrder(pkg,[{id:'arrival',startFrame:offset+reveal}],
    [{key:f.shotKey,layers:[{key:'coin',track:f.scope.recipes.s04.plan.shots[0].layers[0].track}]}],
    [{shotKey:f.shotKey,source:{startFrame:0,endFrame:90},timeline:{startFrame:offset,endFrame:offset+90}}]);
  const receipt={eventOrder:order(0,43)};
  checkNativePreviewOrder(receipt,order(20,48));
  assert.throws(()=>checkNativePreviewOrder(receipt,order(20,38)),/reveal ordering changed/);
});

test('Director uses native S01 validation after explicit consent and reuses its approved artifact', t => {
  const cwd = mkdtempSync(join(tmpdir(), 'agent-director-test-'));
  t.after(() => rmSync(cwd, {recursive: true, force: true}));
  mkdirSync(join(cwd, 'output'));
  writeFileSync(join(cwd, 'script.txt'), text);
  const digest = sha256(text);
  const requests = {s01: {analysis: {sourceChecksums: [{key: 'canonical', sha256: digest}], issues: [],
    annotations: [{kind: 'action', basis: 'SOURCE', value: text,
      evidence: [{segmentKey: JSON.stringify(['source-block', 'canonical', digest, 0]), quote: text}]}]}}};
  writeFileSync(join(cwd, 'requests.json'), JSON.stringify(requests));
  const cli = fileURLToPath(new URL('./production-cli.ts', import.meta.url));
  const run = (...more: string[]) => {
    const res = spawnSync(process.execPath, ['--disable-warning=MODULE_TYPELESS_PACKAGE_JSON', cli, 'run',
      'director', 'script.txt', 'requests.json', '--policy=DIRECTOR', ...more], {cwd, encoding: 'utf8', windowsHide: true});
    assert.equal(res.status, 0, res.stderr);
    return JSON.parse(res.stdout);
  };
  const gate = run();
  assert.equal(gate.status, 'WAITING_CREATIVE_APPROVAL');
  assert.equal(gate.completedTasks.length, 0);
  // Synthetic consent exists only inside the isolated test workspace.
  writeFileSync(join(cwd, 'consent.json'), JSON.stringify({reviewer: 'TEST FIXTURE',
    decision: 'APPROVE_AND_DELEGATE', fingerprint: gate.creativeReviewFingerprint}));
  const first = run('consent.json');
  assert.equal(first.status, 'WAITING_INPUT', JSON.stringify(first.engineeringIssues));
  assert.equal(first.completedTasks[0].id, 's01');
  assert.equal(first.qaResults[0].validation.semantic, 'REVIEW_RECORDED');
  assert.equal(first.qaResults[0].validation.reviewer, 'DIRECTOR_DELEGATE');
  const short = run('consent.json','--compact');
  const existingDir=join(cwd,'output','production','director');
  const second=JSON.parse(readFileSync(join(existingDir,'feedback.json'),'utf8'));
  assert.deepEqual(short.completedTasks,[{id:'s01',reused:true}]);
  assert.deepEqual(second.completedTasks[0].pin,first.completedTasks[0].pin);
  assert.equal(second.delegatedDecisions[0].kind, 'APPROVAL_REUSE');
  const metrics=JSON.parse(readFileSync(join(existingDir,'context-metrics.json'),'utf8'));
  assert.equal(metrics.contextBytes.emitted,metrics.contextBytes.compact);
  assert.ok(metrics.contextBytes.compact<metrics.contextBytes.full);
  assert.equal(metrics.coordinatorChildCalls,0);
  assert.equal(metrics.tokens,'NOT_MEASURED');
  const context=()=>spawnSync(process.execPath,['--disable-warning=MODULE_TYPELESS_PACKAGE_JSON',cli,'context','director','--task=s02'],
    {cwd,encoding:'utf8',windowsHide:true});
  const result=context();
  assert.equal(result.status,0,result.stderr);
  const packet=JSON.parse(result.stdout);
  assert.equal(packet.ready,true);
  assert.equal(packet.executionAuthority,'MASTER_ONLY');
  assert.deepEqual(packet.upstream,[{task:'s01',status:'VERIFIED',pin:second.completedTasks[0].pin}]);
  assert.ok(!result.stdout.includes(text));
  const file=join(cwd,'output',packet.upstream[0].pin.file);
  writeFileSync(file,'{}');
  assert.equal(context().status,1);
  requests.s01.analysis.annotations[0].value = 'seed';
  writeFileSync(join(cwd, 'requests.json'), JSON.stringify(requests));
  assert.equal(run('consent.json').status, 'WAITING_CREATIVE_APPROVAL');
});

test('Ordinary production defaults autonomous and explicit policies remain available', () => {
  const director = asPackage({...spp, productionHandoff: {policy: 'DIRECTOR'}});
  assert.equal(selectPolicy(brief), 'AUTONOMOUS_PRODUCTION');
  assert.equal(selectPolicy(director), 'DIRECTOR');
  assert.equal(selectPolicy(director, 'ENGINEERING'), 'ENGINEERING');
  assert.throws(() => selectPolicy(brief, 'PRODUCTION'), /Unsupported production policy/);
});

test('Autonomous intake requires a native chain and preserves voice and asset restrictions',()=>{
  const fixture=nativePreviewFixture();
  const input=asPackage({...fixture.spp,productionBrief:{...fixture.spp.productionBrief,contentProfile:'KNOWLEDGE_DISCOVERY'}});
  const data={version:'AUTONOMOUS-INTAKE-1.0',runId:'probe',scriptSha256:sha256(input.script),
    ownerRequestSha256:sha256('fixture'),usage:'NONCOMMERCIAL'};
  assert.equal(autonomousIntake('probe',input,fixture.scope,data).channel,'Biettuot');
  assert.throws(()=>autonomousIntake('other',input,fixture.scope,data),/does not match/);
  assert.throws(()=>autonomousIntake('probe',input,{...fixture.scope,recipes:{}},data),/complete native recipe chain/);
  assert.throws(()=>autonomousIntake('probe',input,{...fixture.scope,earlyVoice:{voiceId:'CUSTOM_VN_F01'}},
    {...data,usage:'COMMERCIAL'}),/Custom voice requires noncommercial/);
  const intake=autonomousIntake('probe',input,fixture.scope,{...data,usage:'COMMERCIAL'});
  const asset={sha256:sha256('asset'),source:'fixture origin',license:'CC0'};
  assert.throws(()=>assertAutonomousAudioRights(intake,asset),/rights evidence/);
  assert.throws(()=>assertAutonomousAudioRights(intake,{...asset,license:'CC BY-NC'}),/Restricted audio/);
  assert.doesNotThrow(()=>assertAutonomousAudioRights({...intake,rights:[{...asset,usage:'COMMERCIAL',evidence:'Fixture license'}]},asset));
});

test('Local resource selection pins provenance, filters usage and permits optional narration-only fallback',t=>{
  const root=mkdtempSync(join(tmpdir(),'local-resources-'));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  writeFileSync(join(root,'music.wav'),'fixture bytes');
  writeFileSync(join(root,'rights.txt'),'fixture license evidence');
  const entry={id:'music',role:'MUSIC',file:'music.wav',sha256:sha256('fixture bytes'),source:'fixture source',
    license:'CC BY-NC',usage:'NONCOMMERCIAL',attribution:'Fixture credit',profiles:['KNOWLEDGE'],moods:['calm'],
    evidence:{file:'rights.txt',sha256:sha256('fixture license evidence')}};
  const catalog={version:'LOCAL-AUDIO-1.0',assets:[entry]};
  const selected=localAudioResources(root,catalog,'NONCOMMERCIAL','KNOWLEDGE','calm');
  assert.equal(selected.music?.asset.provider,'IMPORTED');
  assert.equal(selected.music?.rights.attribution,'Fixture credit');
  assert.equal(localAudioResources(root,catalog,'COMMERCIAL','KNOWLEDGE','calm').fallback,'NARRATION_ONLY_IF_MUSIC_OPTIONAL');
  assert.equal(localAudioResources(root,catalog,'NONCOMMERCIAL','KNOWLEDGE','other').music,null);
  writeFileSync(join(root,'rights.txt'),'changed');
  assert.throws(()=>localAudioResources(root,catalog,'NONCOMMERCIAL','KNOWLEDGE','calm'),/checksum mismatch/);
});

test('Autonomous local delivery needs parity, exact bytes and a free or identical destination',t=>{
  const root=mkdtempSync(join(tmpdir(),'autonomous-delivery-'));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const digest=sha256('media');
  writeFileSync(join(root,'source.mp4'),'media');
  for(const status of ['FAIL','NOT_EVALUATED'])assert.throws(()=>deliverAutonomous(root,'English','probe','source.mp4',digest,{status}),/parity PASS/);
  const delivered=deliverAutonomous(root,'English','probe','source.mp4',digest,{status:'PASS'});
  assert.equal(delivered.file,'Kho Video/English/probe.mp4');
  assert.deepEqual(deliverAutonomous(root,'English','probe','source.mp4',digest,{status:'PASS'}),delivered);
  writeFileSync(join(root,'source.mp4'),'another');
  assert.throws(()=>deliverAutonomous(root,'English','probe','source.mp4',sha256('another'),{status:'PASS'}),/conflicts/);
  assert.equal(readFileSync(join(root,delivered.file),'utf8'),'media');
});

test('Director consent binds script, creative scope, media, and production run', () => {
  const tasks = {s04: {plan: {frames: 90}, preview: {file: 'clip.mp4', sha256: 'a'.repeat(64)}}};
  const p = creativePackage('one', brief, tasks);
  const approval = {decision: 'APPROVE_AND_DELEGATE', reviewer: 'Test fixture', fingerprint: p.fingerprint};
  assert.equal(creativeAuthorization(p, undefined), null);
  const auth = creativeAuthorization(p, approval)!;
  assert.equal(delegatedDecision('s04', auth, 'b'.repeat(64), {}).native.reviewer, 'DIRECTOR_DELEGATE');
  assert.equal(delegatedDecision('s05-freeze', auth, 'b'.repeat(64), {}, true).kind, 'APPROVAL_REUSE');
  assert.throws(() => delegatedDecision('s07', auth, 'b'.repeat(64), {}), /cannot be delegated/);
  assert.throws(() => creativeAuthorization(creativePackage('other', brief, tasks), approval), /changed/);
  assert.throws(() => creativeAuthorization(creativePackage('one',
    adaptScript('script.txt', Buffer.from('New words.')), tasks), approval), /changed/);
  assert.throws(() => creativeAuthorization(creativePackage('one', brief, {
    s04: {...tasks.s04, plan: {frames: 91}},
  }), approval), /changed/);
  assert.throws(() => creativeAuthorization(creativePackage('one', brief, {
    s04: {...tasks.s04, preview: {...tasks.s04.preview, sha256: 'c'.repeat(64)}},
  }), approval), /changed/);
  assert.throws(() => creativePackage('one', brief, {s01: {analysis: {approval}}}), /must not supply/);
  assert.throws(() => creativeAuthorization(p, {...approval, decision: 'APPROVE'}), /delegation/);
});

test('raw TXT and Markdown enter S01 with semantic review enabled', () => {
  for (const name of ['script.txt', 'script.md']) {
    const input = adaptScript(name, Buffer.from(text));
    assert.deepEqual(requestFor('s01', {}, input, {}), {sources: [{key: 'canonical', text}], requireSemanticReview: true});
  }
  assert.throws(() => requestFor('s01', {sources: [{key: 'other', text}]}, brief, {}), /canonical script/);
});

test('SPP separates canonical text, metadata and estimated timing', () => {
  const parsed = asPackage(spp);
  assert.deepEqual(parsed.metadata.voicePlan, {estimatedSeconds: 2.5});
  assert.equal(JSON.stringify(requestFor('s01', {}, parsed, {})).includes('Opening title'), false);
  assert.throws(() => asPackage({...spp, approval: {}}), /Unexpected SPP field/);
  assert.throws(() => asPackage({...spp, audioDirection: 'not an object'}), /Audio|audioDirection/);
  assert.equal(capabilityProfile.version, 'ACP-1.0');
});

test('required capabilities gate production; unknown optional capabilities are exposed', () => {
  assert.equal(asPackage({...spp, capabilityRequirements: [{id: 'burn-in-captions', priority: 'REQUIRED'}]}).status, 'CONDITIONAL_READY');
  assert.equal(asPackage({...spp, capabilityRequirements: [{id: 'unsupported-typography-capability', priority: 'REQUIRED'}]}).status, 'BLOCKED');
  assert.equal(asPackage({...spp, capabilityRequirements: [{id: 'bilingual-captions', priority: 'REQUIRED'}]}).status, 'CONDITIONAL_READY');
  const optional = asPackage({...spp, capabilityRequirements: [{id: 'future-provider', priority: 'OPTIONAL'}]});
  assert.equal(optional.status, 'READY');
  assert.equal(optional.assessments[0].status, 'UNKNOWN');
});

test('dependency order is topological and upstream pins cannot be overridden', () => {
  for (const [index, id] of taskIds.entries()) {
    assert.ok(dependencies(id).every(dep => taskIds.indexOf(dep) < index));
  }
  assert.ok(dependencies('s05-freeze').includes('s06-provisional'));
  assert.throws(() => requestFor('s02', {}, brief, {}), /Missing verified upstream/);
  const fixturePin = {id: 'test-ref', revision: 1};
  assert.deepEqual(requestFor('s02', {}, brief, {s01: fixturePin}), {script: fixturePin});
  assert.throws(() => requestFor('s02', {script: {id: 'different'}}, brief, {s01: fixturePin}), /Conflicting upstream pin/);
});

test('technical PASS is insufficient for provisional and final audio handoff', () => {
  const validation = {technical: 'PASS', audioReview: 'PENDING_REVIEW',
    handoff: {ready: true, provisionalAlignmentReady: true}};
  assert.equal(handoff('s06-provisional', {state: 'PROVISIONAL', validation}), false);
  assert.equal(handoff('s06-final', {state: 'FINAL_CANDIDATE', validation}), false);
  assert.equal(handoff('s06-final', {state: 'FINAL', validation: {...validation, audioReview: 'REVIEW_RECORDED'}}), true);
  assert.equal(handoff('s07', {stage: 'PRODUCTION_READY', productionReady: true, receipt: {technical: 'PASS'}}), false);
});

test('real S01 executor blocks unapproved input and coordinator exports feedback and fails closed on corruption', t => {
  const cwd = mkdtempSync(join(tmpdir(), 'agent-production-test-'));
  t.after(() => rmSync(cwd, {recursive: true, force: true}));
  mkdirSync(join(cwd, 'output'));
  writeFileSync(join(cwd, 'script.txt'), text);
  const cli = fileURLToPath(new URL('./production-cli.ts', import.meta.url));
  const run = () => spawnSync(process.execPath, ['--disable-warning=MODULE_TYPELESS_PACKAGE_JSON', cli, 'run', 'test', 'script.txt','--policy=ENGINEERING'],
    {cwd, encoding: 'utf8', windowsHide: true});
  const first = run();
  assert.equal(first.status, 0, first.stderr);
  const feedback = JSON.parse(first.stdout);
  const dir = join(cwd, 'output', 'production', 'test');
  assert.deepEqual(JSON.parse(readFileSync(join(dir, 'feedback.json'), 'utf8')), feedback);
  assert.equal(feedback.status, 'WAITING_APPROVAL');
  assert.equal(feedback.engineeringIssues[0].report.mode, 'EXECUTION');
  assert.equal(feedback.engineeringIssues[0].report.step.state, 'BLOCKED');
  assert.deepEqual(feedback.completedTasks, []);
  assert.equal(feedback.actualNarrationTiming, null);
  const second = run();
  assert.equal(second.status, 0, second.stderr);
  assert.equal(JSON.parse(second.stdout).engineeringIssues[0].report.step.attempts.length, 1);
  const checkpoint = join(dir, 'checkpoint.json');
  const document = JSON.parse(readFileSync(checkpoint, 'utf8'));
  writeFileSync(checkpoint, JSON.stringify({...document, sha256: 'corrupt'}));
  const corrupt = run();
  assert.equal(corrupt.status, 1);
  assert.match(corrupt.stderr, /Invalid production checkpoint/);
});
