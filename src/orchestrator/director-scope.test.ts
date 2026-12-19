import assert from 'node:assert/strict';
import {test} from 'node:test';
import {adaptScript} from './production-input.ts';
import {creativeAuthorization,creativePackage,scopedTemplates} from './director-policy.ts';
import {requestFor} from './production-plan.ts';
import {classifyCanonical} from '../skills/s01/classification.ts';
import {readManifest} from '../skills/s01/input.ts';
import {createS01,previewReview} from '../skills/s01/executor.ts';
import {run} from './runtime.ts';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {readFileSync,mkdirSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {sha256} from '../skills/s01/input.ts';

const text='Opening line exactly.';
const brief=adaptScript('script.txt',Buffer.from(text));
const recipes={s02:{plan:{title:'Opening'}},'s06-provisional':{plan:{voice:'VOICE_A'}}};
const scope={version:'DIRECTOR-SCOPE-1.0',voice:'REQUIRED',spoken:[{source:text,text}],recipes};
const pin={id:'s01',artifactSha256:'actual-digest'};

test('Late exact S02 request preserves scoped approval and verifies dependency hash',()=>{
 const early=scopedTemplates(brief,scope,{});
 const late=scopedTemplates(brief,scope,{s02:{...recipes.s02,script:pin}});
 const a=creativePackage('probe',brief,early,{},scope),b=creativePackage('probe',brief,late,{},scope);
 assert.equal(a.fingerprint,b.fingerprint);
 const approval={reviewer:'Fixture',decision:'APPROVE_AND_DELEGATE',fingerprint:a.fingerprint};
 const saved=JSON.stringify(approval);
 assert(creativeAuthorization(b,approval));
 assert.deepEqual(requestFor('s02',late.s02,brief,{s01:pin}).script,pin);
 assert.throws(()=>requestFor('s02',late.s02,brief,{s01:{...pin,artifactSha256:'changed'}}),/Conflicting upstream pin/);
 assert.equal(JSON.stringify(approval),saved);
});

test('Out-of-scope task, content and voice changes and legacy approval are rejected',()=>{
 assert.throws(()=>scopedTemplates(brief,scope,{s02:{plan:{title:'Wrong'}}}),/changes approved/);
 assert.throws(()=>scopedTemplates(brief,scope,{'s06-provisional':{plan:{voice:'VOICE_B'}}}),/changes approved/);
 assert.throws(()=>scopedTemplates(brief,scope,{s07:{}}),/outside approved/);
 const old=creativePackage('probe',brief,{});
 const next=creativePackage('probe',brief,scopedTemplates(brief,scope,{}),{},scope);
 assert.throws(()=>creativeAuthorization(next,{reviewer:'Fixture',decision:'APPROVE_AND_DELEGATE',fingerprint:old.fingerprint}),/changed/);
});

test('Semantic classification preserves speech and excludes camera and on-screen instructions',()=>{
 const mixed='Narration: Keep the door open.\n\n**Minh:** “Yes.”\n\n- **Camera:** “Track left.”\nOn-screen: CHAPTER ONE';
 const r=classifyCanonical(mixed,'REQUIRED');
 const entries=r.annotations as {kind:string;value:string;speaker?:string}[];
 assert.deepEqual(entries.map(x=>x.kind),['narration','dialogue','action','action']);
 assert.equal(entries[1].speaker,'Minh');
 assert.equal(entries[1].value,'Yes.');
 assert.throws(()=>classifyCanonical('Visual: Show an arrow.','REQUIRED',[{source:'Visual: Show an arrow.',text:'Show an arrow.'}]),/outside technical/);
 assert.equal(classifyCanonical('Action: Raise a flag.','SILENT').issues.length,0);
});

test('Technical shape and valid approval alone cannot open required-speech handoff',t=>{
 const root=mkdtempSync(join(tmpdir(),'semantic-scope-'));t.after(()=>rmSync(root,{recursive:true,force:true}));
 const request=join(root,'request.json');
 const execute=(voice:'REQUIRED'|'SILENT',explicit=false)=>{
  const data={sources:[{key:'canonical',text}],requireSemanticReview:true,
    analysis:classifyCanonical(text,voice,explicit?scope.spoken:[])};
  writeFileSync(request,JSON.stringify(data));
  const preview=previewReview(readManifest(request));
  assert.equal(preview.content.segmentMapping[0].text,text);
  writeFileSync(request,JSON.stringify({...data,analysis:{...data.analysis,approval:{reviewer:'Fixture',fingerprint:preview.fingerprint}}}));
  const runId=voice+(explicit?'-explicit':'');
  return run({root:join(root,'runtime'),mode:'EXECUTION',runId,policy:'fixture',steps:[createS01(readManifest(request),runId)]}).steps[0];
 };
 assert.equal(execute('REQUIRED').state,'BLOCKED');
 assert.equal(execute('SILENT').state,'VERIFIED');
 assert.equal(execute('REQUIRED',true).state,'VERIFIED');
});

test('Migrated Director resume preserves legacy artifact, creates revision 2 and reuses it on the next resume',t=>{
 const cwd=mkdtempSync(join(tmpdir(),'director-migration-'));t.after(()=>rmSync(cwd,{recursive:true,force:true}));
 mkdirSync(join(cwd,'output'));
 const save=(name:string,v:unknown)=>writeFileSync(join(cwd,name),JSON.stringify(v));
 writeFileSync(join(cwd,'script.txt'),text);
 const hash=sha256(text);
 save('legacy.json',{s01:{analysis:{sourceChecksums:[{key:'canonical',sha256:hash}],issues:[],
   annotations:[{kind:'action',basis:'SOURCE',value:text,evidence:[{segmentKey:JSON.stringify(['source-block','canonical',hash,0]),quote:text}]}]}}});
 save('empty.json',{});
 save('scope.json',{...scope,recipes:{}});
 const cli=fileURLToPath(new URL('./production-cli.ts',import.meta.url));
 const invoke=(...args:string[])=>{
   const c=spawnSync(process.execPath,['--disable-warning=MODULE_TYPELESS_PACKAGE_JSON',cli,'run','migration',
     'script.txt','--policy=DIRECTOR',...args],{cwd,encoding:'utf8',windowsHide:true});
   assert.equal(c.status,0,c.stderr);return JSON.parse(c.stdout);
 };
 const first=invoke('legacy.json');
 save('legacy-approval.json',{reviewer:'Synthetic test',decision:'APPROVE_AND_DELEGATE',fingerprint:first.creativeReviewFingerprint});
 const accepted=invoke('legacy.json','legacy-approval.json');
 const previous=accepted.completedTasks[0].pin;
 const file=join(cwd,'output',previous.file),original=readFileSync(file);
 const rejected=invoke('empty.json','legacy-approval.json','--scope=scope.json');
 assert.equal(rejected.status,'WAITING_CREATIVE_APPROVAL');
 assert.equal(rejected.completedTasks.length,0);
 save('new-approval.json',{reviewer:'Synthetic test',decision:'APPROVE_AND_DELEGATE',fingerprint:rejected.creativeReviewFingerprint});
 const migrated=invoke('empty.json','new-approval.json','--scope=scope.json');
 assert.equal(migrated.status,'WAITING_INPUT',JSON.stringify(migrated.engineeringIssues));
 assert.equal(migrated.completedTasks[0].pin.id,previous.id);
 assert.equal(migrated.completedTasks[0].pin.revision,2);
 assert.deepEqual(readFileSync(file),original);
 const reused=invoke('empty.json','new-approval.json','--scope=scope.json');
 assert.equal(reused.completedTasks[0].reused,true);
 assert.equal(reused.completedTasks[0].pin.artifactSha256,migrated.completedTasks[0].pin.artifactSha256);
});
