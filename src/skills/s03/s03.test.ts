import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname, join, relative} from 'node:path';
import {test} from 'node:test';
import type {TestContext} from 'node:test';
import {fileURLToPath} from 'node:url';
import {fixtureSteps} from '../../orchestrator/fixtures.ts';
import {canonical, run} from '../../orchestrator/runtime.ts';
import type {Json, Step} from '../../orchestrator/runtime.ts';
import {sha256} from '../s01/input.ts';
import {createS03, reviewAssets} from './executor.ts';
import {loadAssetRequest} from './input.ts';

const ids = ['9a000000-0000-4000-8000-000000000001','9a000000-0000-4000-8000-000000000002',
  '9a000000-0000-4000-8000-000000000003','9a000000-0000-4000-8000-000000000004','9a000000-0000-4000-8000-000000000005'];

function setup(t: TestContext, approved = true) {
  const root = mkdtempSync(join(tmpdir(), 'agent-video-s03-'));
  t.after(() => rmSync(root, {recursive: true, force: true}));
  const save = (path: string, value: unknown) => {
    const bytes = JSON.stringify(value);
    mkdirSync(dirname(join(root, path)), {recursive: true});
    writeFileSync(join(root, path), bytes);
    return sha256(bytes);
  };
  const scriptRef = {kind:'Script',id:ids[0],revision:1,sha256:'1'.repeat(64),exportSha256:'2'.repeat(64),runId:'s01-test'};
  const shots = ['a','b'].map((key, index) => ({key, order:index+1, sceneKey:'entry', startMs:index*1000,
    endMs:(index+1)*1000, assetKeys:['plant','leaf']}));
  const raw = {issues:[], assets:[
    {key:'plant',category:'SUBJECT',parentKey:null,requirement:'One test plant'},
    {key:'leaf',category:'SUBJECT_PART',parentKey:'plant',requirement:'Leaf component'},
  ],scenes:[{key:'entry',order:1,shots}]};
  const fingerprint = sha256(canonical({policy:'s02-human-review-v1',scriptRef,storyboard:raw}));
  const board = {kind:'Storyboard',schemaVersion:1,id:ids[1],revision:1,scriptRef,
    provenance:{mode:'EXECUTION',skillId:'S02',skillVersion:'s02-v1',runId:'board-source',createdAt:'2026-12-04T00:00:00.000Z',previous:null},
    storyboard:{...raw,scenes:[{...raw.scenes[0],id:ids[2],revision:1,
      shots:shots.map((shot,index)=>({...shot,id:ids[3+index],revision:1}))}]},
    approval:approved ? {reviewer:'s03 test only',fingerprint} : null,
    validation:{technical:'PASS',quality:approved?'REVIEW_RECORDED':'PENDING_REVIEW',reviewFingerprint:fingerprint,
      handoff:{ready:approved,reason:approved?null:'REVIEW_REQUIRED'}}};
  const fixture: Step = {key:'S02',skillId:'S02',mode:'EXECUTION',version:'test-fixture',kind:'Storyboard',schemaVersions:[1],
    input:null,dependencies:[],retrySafe:true,execute:()=>({kind:'Storyboard',schemaVersion:1,id:board.id,revision:board.revision,
      provenance:{mode:'EXECUTION',inputs:{}},data:board}),validate:()=>{}};
  const upstream = run({root,runId:'board-source',mode:'EXECUTION',policy:'test',steps:[fixture]});
  const storyboard = {id:board.id,revision:1,file:'board.json',checkpoint:relative(root,upstream.checkpointPath).replaceAll('\\','/'),
    exportSha256:save('board.json',board),artifactSha256:upstream.steps[0].ref!.sha256,reviewFingerprint:fingerprint};
  const shot = (key: string) => ({shotKey:key,key:'state-'+key,label:'Test '+key,
    uses:[{layer:'plant',variant:'base'},{layer:'leaf',variant:'open'}]});
  const design = {strategy:'VECTOR_FIRST',canvas:{width:720,height:1280},style:'Test only',gradients:[],
    layers:[
      {key:'plant',requirementKey:'plant',parentKey:null as string|null,z:0,pivot:[.5,.5],
        variants:[{key:'base',shapes:[{type:'ellipse',cx:120,cy:200,rx:40,ry:40,fill:'#768c42'}]}]},
      {key:'leaf',requirementKey:'leaf',parentKey:'plant',z:1,pivot:[.45,.4],lock:{region:[.1,.1,.5,.5]},
        variants:[{key:'open',shapes:[{type:'ellipse',cx:150,cy:160,rx:60,ry:20,fill:'#577a40'}]}]},
    ],states:[shot('a'),shot('b')]};
  const request = {storyboard,design};
  const load = (value: unknown = request) => {
    save('s03.json', value);
    return loadAssetRequest(join(root,'s03.json'));
  };
  const execute = (value: unknown = request,runId = 'assets') => {
    const result = run({root,runId,mode:'EXECUTION',policy:'test',steps:[createS03(load(value),runId)]});
    const [step] = result.steps;
    const data = step.ref ? JSON.parse(readFileSync(join(dirname(result.checkpointPath),'artifacts',step.ref.sha256+'.json'),'utf8')).data : null;
    return {result,step,data};
  };
  const previous = (data: {manifest: Json; visualFiles: Record<string,string>}) => {
    const file='previous/asset-manifest.json';
    const hash=save(file,data.manifest);
    for (const [path,bytes] of Object.entries(data.visualFiles)) {
      const target=join(root,'previous',path);
      mkdirSync(dirname(target),{recursive:true});
      writeFileSync(target,bytes);
    }
    return {file,sha256:hash};
  };
  return {root,request,load,execute,previous,board};
}

test('S03 blocks an unapproved Storyboard or invalid pinned checksums', (t) => {
  const unapproved = setup(t,false);
  assert.throws(()=>unapproved.load(), /input blocked/);
  const {load,request} = setup(t);
  for (const key of ['exportSha256','artifactSha256','reviewFingerprint']) {
    assert.throws(()=>load({...request,storyboard:{...request.storyboard,[key]:'0'.repeat(64)}}), /input blocked/);
  }
});

test('S03 emits reusable real SVG, preserves entity identity across shots and stops at S03', (t) => {
  const {execute} = setup(t);
  const {result,step,data} = execute();
  assert.deepEqual(result.steps.map(({key})=>key),['S03']);
  assert.equal(step.state,'VERIFIED');
  assert.equal(data.manifest.entities.length,1);
  assert.equal(data.manifest.components[0].entityId,data.manifest.entities[0].id);
  const [first,second]=data.manifest.states;
  assert.deepEqual(first.layers,second.layers);
  assert.equal(data.manifest.reviewContent.reuse.uniquePlacedVariants,2);
  assert.equal(data.manifest.reviewContent.reuse.placementCount,4);
  for (const {path,sha256:checksum} of data.manifest.assets) {
    assert.match(data.visualFiles[path], /<ellipse /);
    assert.equal(sha256(data.visualFiles[path]),checksum);
  }
  assert.equal(data.manifest.validation.handoff.ready,false);
  assert.equal(data.manifest.validation.handoff.rigMotion,'NOT_RUN');
});

test('layer refs, cycles, invalid pivots and duplicate z-order fail validation', (t) => {
  const {execute,request} = setup(t);
  const cases: [string,(value: typeof request)=>void][] = [
    ['variant reference', (value)=>{value.design.states[0].uses[0].variant='missing';}],
    ['Missing parent', (value)=>{value.design.layers[1].parentKey='missing';}],
    ['Parent layer cycle', (value)=>{value.design.layers[0].parentKey='leaf';}],
    ['pivot coordinate', (value)=>{value.design.layers[1].pivot[0]=1.1;}],
    ['pivot coordinate', (value)=>{value.design.layers[1].pivot[0]=Number.POSITIVE_INFINITY;}],
    ['pivot coordinate', (value)=>{value.design.layers[1].pivot[0]=Number.NaN;}],
    ['sibling z-order', (value)=>{value.design.layers[1].parentKey=null;value.design.layers[1].z=0;}],
    ['Duplicate layer key', (value)=>{value.design.layers.push(value.design.layers[1]);}],
  ];
  for (const [reason, mutate] of cases) {
    const changed=structuredClone(request);
    mutate(changed);
    assert.match(execute(changed).step.issue!.message,new RegExp(reason));
  }
});

test('unsafe paint and literal SVG tags cannot enter the vector output', (t) => {
  const {execute,request} = setup(t);
  for (const fill of ['url(https://example.invalid/image.svg)','"><script>alert(1)</script>','@unknown']) {
    const changed=structuredClone(request);
    changed.design.layers[0].variants[0].shapes[0].fill=fill;
    assert.match(execute(changed).step.issue!.message,/Unsafe or unknown SVG paint/);
  }
});

test('pinned paths reject traversal and redirected input directories', (t) => {
  const {load,request,root} = setup(t);
  const outside=mkdtempSync(join(tmpdir(),'agent-video-s03-outside-'));
  t.after(() => rmSync(outside,{recursive:true,force:true}));
  writeFileSync(join(outside,'board.json'),readFileSync(join(root,'board.json')));
  symlinkSync(outside,join(root,'redirect'),'junction');
  for (const file of ['../board.json','redirect/board.json']) {
    assert.throws(()=>load({...request,storyboard:{...request.storyboard,file}}),/inside the manifest directory/);
  }
});

test('locked region revision rejects changed geometry or paint, and verifies previous SVG bytes', (t) => {
  const {execute,request,previous,root} = setup(t);
  const first=execute();
  const pin=previous(first.data);
  for (const field of ['cx','fill'] as const) {
    const changed=structuredClone(request);
    if (field==='cx') changed.design.layers[1].variants[0].shapes[0].cx=151;
    else changed.design.layers[1].variants[0].shapes[0].fill='#884422';
    assert.match(execute({...changed,previous:pin}).step.issue!.message,/Locked vector geometry or attributes/);
  }
  writeFileSync(join(root,'previous',first.data.manifest.assets[0].path),'<svg/>');
  assert.throws(()=>execute({...request,previous:pin}),/Previous asset file checksum mismatch/);
});

test('empty visible layers fail while explicitly empty anchors need a useful descendant', (t) => {
  const {execute,request} = setup(t);
  const changed = structuredClone(request);
  const plant = changed.design.layers[0].variants[0];
  const painted = plant.shapes;
  plant.shapes = [];
  assert.match(execute(changed).step.issue!.message,/no useful painted geometry/);
  Object.assign(plant,{structural:true});
  assert.equal(execute(changed).step.state,'VERIFIED');
  changed.design.states[0].uses.pop();
  assert.match(execute(changed).step.issue!.message,/Missing required asset|visible painted/);
  plant.shapes = painted;
  assert.match(execute(changed).step.issue!.message,/Structural anchor must have empty geometry/);
});

test('visibility evaluates nested transforms and binds offscreen intent to human review', (t) => {
  const {execute,load,request} = setup(t);
  const changed = structuredClone(request);
  const [plant,leaf] = changed.design.states[0].uses;
  Object.assign(plant,{transform:[900,0,1]});
  Object.assign(leaf,{transform:[-900,0,1]});
  assert.match(execute(changed).step.issue!.message,/outside the canvas/);
  Object.assign(plant,{transform:[0,0,1]});
  assert.match(execute(changed).step.issue!.message,/outside the canvas/);
  Object.assign(leaf,{offscreenReason:'Intentionally exits the frame'});
  const proposal = execute(changed);
  assert.equal(proposal.step.state,'VERIFIED');
  assert.equal(proposal.data.manifest.validation.handoff.ready,false);
  const approval = {reviewer:'test only',fingerprint:reviewAssets(load(changed)).fingerprint};
  Object.assign(leaf,{offscreenReason:'Intentionally hidden until the following shot'});
  assert.match(execute({...changed,approval}).step.issue!.message,/Visual approval fingerprint mismatch/);
  const unpainted = structuredClone(request);
  unpainted.design.layers[1].variants[0].shapes[0].fill = 'none';
  assert.match(execute(unpainted).step.issue!.message,/no useful painted geometry/);
});

test('previous registry rejects altered paths, IDs, revisions and checksums despite a matching export pin', (t) => {
  const {execute,request,previous} = setup(t);
  const first = execute();
  const changed = structuredClone(request);
  changed.design.layers[0].variants[0].shapes[0].fill = '#104020';
  const second = execute({...changed,previous:previous(first.data)});
  assert.equal(second.step.state,'VERIFIED');
  const valid = previous(second.data);
  assert.equal(execute({...changed,previous:valid}).step.state,'VERIFIED');
  for (const [field,value] of Object.entries({path:'vectors/unreviewed.svg',id:ids[0],revision:1,sha256:'0'.repeat(64)})) {
    const tampered = structuredClone(second.data);
    const asset = tampered.manifest.assets.find((item:{revision:number})=>item.revision===2);
    assert.ok(asset);
    asset[field] = value;
    const pin = previous(tampered);
    assert.match(execute({...changed,previous:pin}).step.issue!.message,/previous asset registry|Previous asset reference/);
  }
});

test('resume reuses verified bytes, and unlocked edits invalidate cache and preserve IDs', (t) => {
  const {execute,request,previous} = setup(t);
  const first=execute();
  assert.equal(execute().step.cacheHit,true);
  const changed=structuredClone(request);
  changed.design.layers[0].variants[0].shapes[0].fill='#547243';
  const revised=execute({...changed,previous:previous(first.data)});
  assert.equal(revised.step.cacheHit,false);
  assert.equal(revised.data.manifest.id,first.data.manifest.id);
  assert.equal(revised.data.manifest.revision,2);
  assert.deepEqual(revised.data.manifest.entities,first.data.manifest.entities);
  assert.equal(revised.data.manifest.assets[0].id,first.data.manifest.assets[0].id);
  assert.equal(revised.data.manifest.assets[0].revision,2);
  assert.equal(revised.data.manifest.assets[1].revision,1);
});

test('CLI resumes immutable exports and refuses to overwrite a modified vector', (t) => {
  const {root,load}=setup(t);
  load();
  const cli=fileURLToPath(new URL('./cli.ts',import.meta.url));
  const invoke=()=>spawnSync(process.execPath,['--disable-warning=MODULE_TYPELESS_PACKAGE_JSON',cli,'s03.json','exports-cache'],
    {cwd:root,encoding:'utf8'});
  const first=invoke();
  assert.equal(first.status,0,first.stderr);
  const result=JSON.parse(first.stdout);
  const reportPath=join(root,result.outputDirectory,'validation-report.json');
  const reportBytes=readFileSync(reportPath);
  const repeated=invoke();
  assert.equal(repeated.status,0,repeated.stderr);
  assert.equal(JSON.parse(repeated.stdout).step.cacheHit,true);
  assert.deepEqual(readFileSync(reportPath),reportBytes);
  const vector=join(root,result.outputDirectory,'vectors','shot-a.svg');
  writeFileSync(vector,'<svg/>');
  const bad=invoke();
  assert.equal(bad.status,1);
  assert.match(bad.stderr,/Existing export bytes differ/);
  assert.equal(readFileSync(vector,'utf8'),'<svg/>');
});

test('CLI resumes reports from either path separator and rejects other drift without rewriting', (t) => {
  const {root,load}=setup(t);
  load();
  const cli=fileURLToPath(new URL('./cli.ts',import.meta.url));
  const invoke=()=>spawnSync(process.execPath,['--disable-warning=MODULE_TYPELESS_PACKAGE_JSON',cli,'s03.json','cross-platform-report'],
    {cwd:root,encoding:'utf8'});
  const first=invoke();
  assert.equal(first.status,0,first.stderr);
  const {outputDirectory}=JSON.parse(first.stdout);
  const reportPath=join(root,outputDirectory,'validation-report.json');
  const report=JSON.parse(readFileSync(reportPath,'utf8'));
  for (const separator of ['/', '\\']) {
    const foreign={...report,checkpointPath:report.checkpointPath.replaceAll(/[\\/]/g,separator),
      outputDirectory:report.outputDirectory.replaceAll(/[\\/]/g,separator)};
    const bytes=JSON.stringify(foreign);
    writeFileSync(reportPath,bytes);
    const resumed=invoke();
    assert.equal(resumed.status,0,resumed.stderr);
    assert.equal(JSON.parse(resumed.stdout).step.cacheHit,true);
    assert.equal(readFileSync(reportPath,'utf8'),bytes);
  }
  for (const drifted of [{...report,checkpointPath:report.checkpointPath+'-different'},
    {...report,validation:{...report.validation,reviewFingerprint:'different'}}]) {
    const bytes=JSON.stringify(drifted);
    writeFileSync(reportPath,bytes);
    const rejected=invoke();
    assert.equal(rejected.status,1);
    assert.match(rejected.stderr,/Existing export bytes differ/);
    assert.equal(readFileSync(reportPath,'utf8'),bytes);
  }
});

test('visual approval is invalidated by either changed SVG bytes or design review text', (t) => {
  const {execute,load,request} = setup(t);
  const approval = {reviewer:'test only',fingerprint:reviewAssets(load()).fingerprint};
  const approved=execute({...request,approval});
  assert.equal(approved.data.manifest.validation.handoff.ready,true);
  for (const field of ['style','paint']) {
    const changed=structuredClone(request);
    if (field==='style') changed.design.style='Revised test description';
    else changed.design.layers[0].variants[0].shapes[0].fill='#913524';
    assert.match(execute({...changed,approval}).step.issue!.message,/Visual approval fingerprint mismatch/);
  }
});

test('unsupported strategies stay unavailable; fixture and S07 fail-closed behavior stay isolated', (t) => {
  const {execute,load,request,root}=setup(t);
  for (const strategy of ['RASTER_SEGMENTATION','REFERENCE_COMPOSITING']) {
    assert.match(execute({...request,design:{...request.design,strategy}}).step.issue!.message,/Strategy is not implemented/);
  }
  const real=run({root,runId:'wrong-mode',mode:'SIMULATION',policy:'test',steps:[createS03(load(),'wrong-mode')]});
  assert.equal(real.steps[0].state,'BLOCKED');
  const simulation=run({root,runId:'sim',mode:'SIMULATION',policy:'test',steps:fixtureSteps()});
  assert.equal(simulation.steps.at(-1)?.state,'VERIFIED');
  const fixture=fixtureSteps().find(({key})=>key==='S07')!;
  const blocked=run({root,runId:'s07',mode:'EXECUTION',policy:'test',steps:[{...fixture,mode:'EXECUTION',dependencies:[]}]});
  assert.equal(blocked.steps[0].state,'BLOCKED');
  assert.equal(blocked.steps[0].attempts.length,0);
});
