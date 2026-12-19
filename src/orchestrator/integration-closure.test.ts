import assert from 'node:assert/strict';
import {test} from 'node:test';
import {resolveBindings} from './runtime-bindings.ts';
import type {VerifiedSource} from './runtime-bindings.ts';
import {adaptScript} from './production-input.ts';
import {creativeAuthorization,creativePackage,scopedTemplates} from './director-policy.ts';
import {requestFor,taskIds,dependencies} from './production-plan.ts';
import {previewInput} from './technical-preview.ts';
import {earlyVoicePlan} from './early-voice.ts';
import {sha256} from '../skills/s01/input.ts';
import type {Json} from './runtime.ts';

const ref='cc626e7b-8985-4fee-b2fc-c4b679af7000';
const digest='a'.repeat(64);
const text='A lantern glows.';
const brief=adaptScript('script.txt',Buffer.from(text));
const b=(producer:string,type:string,...path:string[])=>({$bind:{producer,type,path}});
const sources:Record<string,VerifiedSource>={
 's01':{document:{segments:[{id:ref}]},pin:{id:ref,revision:1,artifactSha256:digest}},
 'early-voice':{document:{segments:[{startMs:0,endMs:1200,wav:{file:'voice/cache/'+digest+'/voice.wav',sha256:digest}}]},
   pin:{id:'early-fixture',revision:1,artifactSha256:digest}},
 's05-freeze':{document:{reviewContent:{edit:{map:{totalFrames:36}}}},pin:{id:ref,revision:2,artifactSha256:digest}},
};
const verified=(producer:string)=>{
 const s=sources[producer];assert(s,'Missing verified fixture dependency');return s;
};
const check=(file:string,hash:string)=>{ assert.match(file,/^voice\/cache\//u);assert.equal(hash,digest); };

test('Scoped nine-phase wiring resolves late nested paths and preserves approved creative fields',()=>{
 const recipes={
  s02:{plan:{scenes:[{startMs:b('early-voice','durationMs','document','segments','0','startMs'),
   endMs:b('early-voice','durationMs','document','segments','0','endMs')}]}},
  s03:{design:{title:'Lantern'}},s04:{plan:{sequence:'Lantern'}},
  's05-draft':{edit:{timing:'SOURCE_LOCKED'}},
  's06-provisional':{plan:{assets:[b('early-voice','wav','document','segments','0','wav')],
    cues:[{segmentId:b('s01','artifactId','document','segments','0','id')}]}},
  s07:{profile:{frames:b('s05-freeze','frameCount','document','reviewContent','edit','map','totalFrames'),
    width:720,height:1280,aacBitrateKbps:256}}
 };
 const scope={version:'DIRECTOR-SCOPE-1.0',voice:'REQUIRED',spoken:[{source:text,text}],recipes};
 const templates=scopedTemplates(brief,scope,{});
 const gate=creativePackage('fixture',brief,templates,{},scope);
 assert.throws(()=>creativeAuthorization(gate,{reviewer:'Fixture',decision:'APPROVE_AND_DELEGATE',fingerprint:digest}),/changed/);
 assert(creativeAuthorization(gate,{reviewer:'Test Fixture',decision:'APPROVE_AND_DELEGATE',fingerprint:gate.fingerprint}));
 assert.equal(taskIds.length,9);
 for(const [i,id] of taskIds.entries())assert(dependencies(id).every(dep=>taskIds.indexOf(dep)<i));
 assert.deepEqual(resolveBindings('s02',templates.s02,verified,check).request,{plan:{scenes:[{startMs:0,endMs:1200}]}});
 const audio=resolveBindings('s06-provisional',templates['s06-provisional'],verified,check);
 assert.equal(audio.trace.length,2);
 assert.equal(audio.trace[1].revision,1);
 const rendered=resolveBindings('s07',templates.s07,verified,check);
 assert.deepEqual(rendered.request.profile,{frames:36,width:720,height:1280,aacBitrateKbps:256});
 assert.equal(rendered.trace[0].revision,2);
 assert.equal(requestFor('s07',rendered.request,brief,{'s06-final':sources.s01.pin}).audio,sources.s01.pin);
 assert.notEqual(rendered.fingerprint,resolveBindings('s07',templates.s07,producer=>({...verified(producer),
   document:{reviewContent:{edit:{map:{totalFrames:37}}}}}),check).fingerprint);
});

test('Binding rejects future producer, smuggled creative value, missing path and invalid provenance',()=>{
 assert.throws(()=>resolveBindings('s02',{x:b('s05-freeze','revision','pin','revision')},verified,check),/outside approved/);
 assert.throws(()=>resolveBindings('s02',{x:{...b('s01','revision','pin','revision'),title:'changed'}},verified,check),/overwrite/);
 assert.throws(()=>resolveBindings('s02',{x:b('s01','revision','pin','other')},verified,check),/Missing binding path/);
 assert.throws(()=>resolveBindings('s02',{x:b('s01','revision','pin','revision')},()=>({...sources.s01,
   pin:{id:ref,revision:0,artifactSha256:digest}}),check),/provenance/);
 assert.throws(()=>resolveBindings('s06-provisional',{x:b('early-voice','wav','document','segments','0','wav')},verified,
   ()=>{throw Error('Bound file checksum mismatch');}),/checksum/);
});

test('S05 can bind the exact native producer run ID without accepting a path',()=>{
 const recipe={runId:b('s04','runId','document','provenance','runId')};
 const resolveRun=(runId:string)=>resolveBindings('s05-draft',recipe,()=>({
   ...sources.s01,document:{provenance:{runId}},
 }),check);
 assert.equal(resolveRun('r101-editor_fixture').request.runId,'r101-editor_fixture');
 assert.throws(()=>resolveRun('../other-run'),/does not match runId/);
});

test('Preview preparation checks exact native props and editorial frame mapping',()=>{
 const motion={canvas:{width:720,height:1280},fpsNumerator:30,fpsDenominator:1,evaluatedFrames:36};
 const bytes=(v:Json)=>Buffer.from(JSON.stringify(v,null,2)+'\n');
 assert.equal(previewInput('s04',{reviewContent:{draftSha256:sha256(bytes(motion))}},bytes({motion})).expected.evaluatedFrames,36);
 const edit=bytes({motion,timeline:{totalFrames:35}});
 assert.equal(previewInput('s05-draft',{reviewContent:{draftSha256:sha256(edit)}},edit).expected.evaluatedFrames,35);
 assert.throws(()=>previewInput('s05-draft',{reviewContent:{draftSha256:digest}},edit),/integrity mismatch/);
});

test('Early voice planning casts exact source narration and rejects ungrounded text without synthesis',()=>{
 const spp={...brief,reference:{...brief.reference,format:'SPP-1.0' as const}};
 const policy={voice:'REQUIRED',spoken:[{source:text,text}],earlyVoice:{voiceId:'EN_US_F01',locale:'en-US',pace:.95,
   speakerId:'narrator',fps:30,tailFrames:12,sceneKeys:['opening']}};
 const script={segments:[{id:ref,revision:2,text,key:'canonical-key',sourceRef:{key:'canonical',sha256:digest}}],
   annotations:[{kind:'narration',basis:'SOURCE',value:text,evidence:[{segmentKey:'canonical-key',sourceKey:'canonical',sha256:digest,quote:text}]}]};
 const plan=earlyVoicePlan(spp,policy,script);
 assert.equal(plan.cast[0].voice.id,'EN_US_F01');
 assert.equal(plan.voicePlan.segments[0].segmentRevision,2);
 assert.throws(()=>earlyVoicePlan(spp,{...policy,spoken:[{source:text,text:'Invented'}]},script),/approved S01 segment/);
});

test('Native Coordinator scoped run checks S01 and S02 validators before the next missing phase',async t=>{
 const {mkdtempSync,writeFileSync,mkdirSync,rmSync,readFileSync}=await import('node:fs');
 const {spawnSync}=await import('node:child_process');
 const {fileURLToPath}=await import('node:url');
 const {tmpdir}=await import('node:os');
 const {join}=await import('node:path');
 const cwd=mkdtempSync(join(tmpdir(),'agent-r108c-'));t.after(()=>rmSync(cwd,{recursive:true,force:true}));
 mkdirSync(join(cwd,'output'));
 writeFileSync(join(cwd,'script.txt'),text);
 writeFileSync(join(cwd,'empty.json'),'{}');
 const key=JSON.stringify(['source-block','canonical',sha256(text),0]);
 const sourceKeys=[key];
 const scope={version:'DIRECTOR-SCOPE-1.0',voice:'REQUIRED',spoken:[{source:text,text}],
   recipes:{s02:{plan:{title:'Lantern',assets:[],constraints:[],issues:[],scenes:[{key:'opening',order:1,title:'Opening',
     shots:[{key:'opening-shot',sceneKey:'opening',order:1,startMs:0,endMs:1000,sourceKeys,
       action:[{basis:'SOURCE',text,sourceKeys}],camera:[{basis:'DIRECTOR_DECISION',text:'Steady',sourceKeys}],setting:[],
       audio:[{basis:'SOURCE',text,sourceKeys}],composition:'Centered lantern',framing:'Wide',pacing:'Steady',assetKeys:[]}]}]}}}};
 writeFileSync(join(cwd,'scope.json'),JSON.stringify(scope));
 const cli=fileURLToPath(new URL('./production-cli.ts',import.meta.url));
 const run=(...rest:string[])=>{
   const p=spawnSync(process.execPath,['--disable-warning=MODULE_TYPELESS_PACKAGE_JSON',cli,'run','r108c-test','script.txt','empty.json',
     '--scope=scope.json','--policy=DIRECTOR',...rest],{cwd,encoding:'utf8',windowsHide:true});
   assert.equal(p.status,0,p.stderr);return JSON.parse(p.stdout);
 };
 const pending=run();
 assert.equal(pending.status,'WAITING_CREATIVE_APPROVAL');
 assert.equal(pending.completedTasks.length,0);
 const approval={reviewer:'Isolated test fixture',decision:'APPROVE_AND_DELEGATE',fingerprint:pending.creativeReviewFingerprint};
 writeFileSync(join(cwd,'approval.json'),JSON.stringify(approval));
 const result=run('approval.json');
 assert.equal(result.status,'WAITING_INPUT',JSON.stringify(result.engineeringIssues));
 assert.deepEqual(result.completedTasks.map((x:{id:string})=>x.id),['s01','s02']);
 assert.equal(result.engineeringIssues[0].task,'s03');
 const repeated=run('approval.json');
 assert.equal(repeated.execution.coordinatorCacheHits,2);
 assert.equal(readFileSync(join(cwd,'approval.json'),'utf8'),JSON.stringify(approval));
});
