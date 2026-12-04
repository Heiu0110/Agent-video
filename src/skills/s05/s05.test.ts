import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {canonical,run} from '../../orchestrator/runtime.ts';
import type {Json} from '../../orchestrator/runtime.ts';
import {fixtureSteps} from '../../orchestrator/fixtures.ts';
import {sha256} from '../s01/input.ts';
import {neutral} from '../s04/engine.ts';
import type {Shot} from '../s04/engine.ts';
import {evaluateEdit,validateEditMap} from './engine.ts';
import type {Clip,EditMap} from './engine.ts';
import {assessCandidate,checkAlignment,compileEdit,stillCandidates,validateVoice} from './editorial.ts';
import {buildTimeline,createS05,prepare} from './executor.ts';
import {approveMotionHandoff} from './input.ts';
import type {loadEditRequest} from './input.ts';
type Input=ReturnType<typeof loadEditRequest>;
const id=(n:number)=>'50000000-0000-4000-8000-'+String(n).padStart(12,'0');
const r=(startFrame:number,endFrame:number)=>({startFrame,endFrame});
const sha='a'.repeat(64),time='2026-12-04T00:00:00.000Z';
const timingGrant='EDITORIAL_TIMING: EDITOR_PROPOSED';
const shot=(key='shot'):Shot=>({key,shotRef:{key,id:id(1),revision:1},sceneRef:{key:'scene',id:id(2),revision:1},
  sourceMs:[0,1000],range:{startFrame:0,endFrame:30},camera:[{frame:0,pose:neutral,easing:'linear'}],layers:[],attachments:[]});
const clip=(key:string,from=0,to=30,start=0):Clip=>({id:key,shotKey:'shot',source:r(from,to),timeline:r(start,start+to-from),kind:'CLIP',reason:null});
const map=(clips:Clip[],totalFrames=30):EditMap=>({clips,totalFrames,gaps:[],transitions:[]});

function fixture():Input{
  const s=shot();
  const motion={canvas:{width:720,height:1280},fpsNumerator:30,fpsDenominator:1,evaluatedFrames:30,shots:[s],vectors:{}};
  const motionRef={kind:'MotionSpec' as const,id:id(3),revision:1,sha256:sha,exportSha256:sha,runId:'mock',reviewFingerprint:sha};
  const storyboardRef={kind:'Storyboard' as const,id:id(4),revision:1,sha256:sha,exportSha256:sha,runId:'mock',reviewFingerprint:sha};
  return {motion,motionRef,storyboardRef,assetRef:{...storyboardRef,kind:'AssetManifest',id:id(5)},
    board:{constraints:[{basis:'SOURCE',text:timingGrant,sourceRefs:[{id:'grant',revision:1,text:timingGrant}]}],
      scenes:[{shots:[{key:'shot',sourceRefs:[{id:'seg',revision:1,text:'A protected action'}],action:['A protected action']}]}]},
    visual:[],sourcePreviewSha256:sha,previous:null,previewSource:null,evidence:null,alignmentEvidenceSha256:null,approval:null,
    edit:{timing:'EDITOR_PROPOSED',audioIntent:'SILENT',totalFrames:30,clips:[clip('one')],decisions:[
      {shotKey:'shot',source:r(4,8),timeline:r(4,8),category:'ACTION_REQUIRED',decision:'REJECT',reason:'Keep action',
        confidence:'HIGH',actionAtRisk:'small gesture',timingImpact:'none',audioImpact:'none',frames:[]}]}};
}
const build=(input:Input,receipt:unknown=null)=>buildTimeline(input,'run',time,()=>id(9),receipt);
function previous(result:ReturnType<typeof build>):Input['previous']{
  return {document:result.spec,ref:{kind:'EditTimeline',id:result.id,revision:result.revision,sha256:sha,exportSha256:sha,runId:'mock'}};
}

test('approved upstream checks fingerprint, provenance and review even when ready is true',()=>{
  const content={policy:'s04-motion-review-v2',goal:'test'};
  const fingerprint=sha256(canonical(content));
  const spec={kind:'MotionSpec',schemaVersion:1,id:id(3),revision:1,reviewContent:content,reviewFingerprint:fingerprint,
    provenance:{mode:'EXECUTION',skillId:'S04',skillVersion:'s04-v1',runId:'mock',createdAt:time,previous:null},
    approval:{reviewer:'fixture',fingerprint},validation:{technical:'PASS',structural:'PASS',previewTechnical:'PASS',
      visual:'REVIEW_RECORDED',handoff:{ready:true,reason:null}}};
  assert.deepEqual(approveMotionHandoff(spec,'mock',fingerprint),content);
  assert.throws(()=>approveMotionHandoff({...spec,approval:null},'mock',fingerprint),/approval/);
  assert.throws(()=>approveMotionHandoff({...spec,reviewContent:{...content,goal:'tampered'}},'mock',fingerprint),/review gate/);
  assert.throws(()=>approveMotionHandoff(spec,'other',fingerprint),/provenance/);
});

test('split, trim and hold map source frames precisely at exclusive boundaries',()=>{
  const a=clip('a',2,7), b=clip('b',7,10,5);
  const hold:Clip={...clip('hold',9,10,8),kind:'HOLD',reason:'Keep a beat',timeline:r(8,12)};
  const e=map([a,b,hold],12);
  validateEditMap(e,new Map([['shot',30]]));
  assert.equal(evaluateEdit(e,0)[0].frame,2);assert.equal(evaluateEdit(e,5)[0].frame,7);
  assert.equal(evaluateEdit(e,11)[0].frame,9);
  assert.deepEqual(evaluateEdit(e,5),evaluateEdit(e,5));
  assert.throws(()=>evaluateEdit(e,12),/outside/);
  assert.throws(()=>validateEditMap(map([clip('a',0,31)],31),new Map([['shot',30]])),/Invalid frame range/);
});

test('fresh timeline cannot reorder source clips by declaring EDITOR_PROPOSED',t=>{
  const input=fixture(), other=shot('second');
  other.shotRef.id=id(11);
  input.motion.shots.push(other);
  input.motion.evaluatedFrames=60;
  input.board={constraints:[],scenes:[{shots:[
    {key:'shot',sourceRefs:[],action:['First']},{key:'second',sourceRefs:[],action:['Second']},
  ]}]};
  input.edit.totalFrames=60;
  input.edit.clips=[{...clip('second'),shotKey:'second'},clip('first',0,30,30)];
  const original=(input.edit.decisions as Record<string,Json>[])[0];
  input.edit.decisions=[original,{...original,shotKey:'second'}];
  const root=mkdtempSync(join(tmpdir(),'agent-video-s05-timing-'));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const result=run({root,runId:'fresh',mode:'EXECUTION',policy:'test',steps:[createS05(input,'fresh')]});
  assert.equal(result.steps[0].state,'BLOCKED');
  assert.match(result.steps[0].issue!.message,/approved editorial timing grant required/);
  assert.equal(result.steps[0].ref,undefined);
});

test('source-backed editorial timing grant permits trim unless approved intervals lock timing',()=>{
  const input=fixture();
  input.edit.totalFrames=26;
  input.edit.clips=[clip('one',2,28)];
  const result=compileEdit(input);
  assert.equal(result.timing,'EDITOR_PROPOSED');
  assert.equal(evaluateEdit(result.map,0)[0].frame,2);
  assert.equal(evaluateEdit(result.map,25)[0].frame,27);
  input.board.scenes=[{shots:[{key:'shot',sourceRefs:[{id:'timing',revision:1,text:'0–1 seconds'}]}]}];
  assert.throws(()=>compileEdit(input),/locked by approved source intervals/);
});

test('gaps, malformed overlap and total frames are rejected; an exact dissolve works',()=>{
  const lengths=new Map([['shot',30]]);
  const a=clip('a',0,12), b=clip('b',0,12,9);
  const edit=map([a,b],21);
  assert.throws(()=>validateEditMap(edit,lengths),/Undeclared overlap/);
  edit.transitions=[{from:'a',to:'b',range:r(9,11),kind:'DISSOLVE'}];
  assert.throws(()=>validateEditMap(edit,lengths),/exact overlap/);
  edit.transitions[0].range=r(9,12);
  validateEditMap(edit,lengths);
  assert.deepEqual(evaluateEdit(edit,9).map(x=>x.opacity),[1,.25]);
  const gap=map([clip('a',0,8)],9);
  assert.throws(()=>validateEditMap(gap,lengths),/Unintended gap/);
  gap.gaps=[{timeline:r(8,9),reason:'Editorial black beat'}];
  validateEditMap(gap,lengths);
  assert.deepEqual(evaluateEdit(gap,8),[]);
});

test('an incoming light ramp preserves the hard-cut source map and invalidates the old preview binding',()=>{
  const baseline=map([clip('a',0,12),clip('b',12,30,12)]);
  const changed=structuredClone(baseline);
  changed.clips[1].topTint={color:'#889a7f',falloff:.55,opacity:.62,frames:8};
  validateEditMap(changed,new Map([['shot',30]]));
  for(let frame=0;frame<30;frame++){
    const [{tint:_,...mapped}]=evaluateEdit(changed,frame);
    assert.deepEqual(mapped,evaluateEdit(baseline,frame)[0]);
  }
  assert.equal(evaluateEdit(changed,12)[0].tint?.opacity,.62);
  assert.equal(evaluateEdit(changed,19)[0].tint?.opacity,0);
  assert.equal(evaluateEdit(changed,20)[0].tint,undefined);
  changed.clips[1].topTint.frames=19;
  assert.throws(()=>validateEditMap(changed,new Map([['shot',30]])),/Invalid editorial top tint/);
  const input=fixture();
  const draftSha256=prepare(input).draftSha256;
  input.edit.clips=[{...clip('one'),topTint:{color:'#889a7f',falloff:.55,opacity:.62,frames:8}}];
  assert.throws(()=>prepare({...input,evidence:{sha256:sha,draftSha256}}),/Preview render input mismatch/);
});

test('editorial stress: static tail is only a candidate, hold and small essential gesture are protected',()=>{
  const s=shot();
  s.camera=[{frame:0,pose:neutral,easing:'hold'},{frame:8,pose:[.1,0,0,1,1,1,1],easing:'hold'}];
  assert.deepEqual(stillCandidates(s,5),[r(0,8),r(8,30)]);
  assert.equal(assessCandidate(r(8,30),[],2),'DEAD_TIME_CANDIDATE');
  assert.equal(assessCandidate(r(8,30),[],1),'UNCERTAIN');
  assert.equal(assessCandidate(r(0,8),[{range:r(0,5),category:'INTENTIONAL_HOLD'}],2),'INTENTIONAL_HOLD');
  assert.equal(assessCandidate(r(8,30),[{range:r(8,9),category:'ACTION_REQUIRED'}],2),'ACTION_REQUIRED');
  assert.equal(assessCandidate(r(8,30),[{range:r(14,29),category:'AUDIO_PROTECTED'}],2),'AUDIO_PROTECTED');
  const input=fixture();
  input.edit.clips=[clip('bad',8,30)];input.edit.totalFrames=22;
  assert.throws(()=>compileEdit(input),/removed a protected action/);
});

test('fixture VoiceTiming too long and stale shot revision are rejected',()=>{
  const s=shot(), e=map([clip('a')]);
  const voice={mode:'FIXTURE',shotRef:s.shotRef,segmentId:'seg',timeline:r(0,10),durationFrames:15};
  assert.throws(()=>validateVoice(voice,e,s),/exceeds/);
  assert.throws(()=>validateVoice({...voice,shotRef:{...s.shotRef,revision:2},durationFrames:8},e,s),/shot revision mismatch/);
  assert.equal(validateVoice({...voice,durationFrames:8},e,s).mode,'FIXTURE');
});

test('alignment refuses stale draft checksums and stops within two fixture feedback rounds',()=>{
  const input=fixture(), first=build(input), prior=previous(first);
  const voice=[{mode:'FIXTURE' as const,shotKey:'shot',segmentId:'seg',timeline:r(0,10),durationFrames:8}];
  const packet={timeline:{id:first.id,revision:first.revision,sha256:sha},round:1,mode:'FIXTURE',result:'MISMATCH',evidenceSha256:sha};
  const feedback=checkAlignment(packet,prior,1,voice);
  assert.equal(feedback?.round,1);
  assert.throws(()=>checkAlignment({...packet,timeline:{...packet.timeline,revision:2}},prior,1,voice),/revision or checksum/);
  assert.throws(()=>checkAlignment({...packet,timeline:{...packet.timeline,sha256:'b'.repeat(64)}},prior,1,voice),/revision or checksum/);
  const withHistory={...prior!,document:{...first.spec,alignment:feedback}};
  assert.throws(()=>checkAlignment({...packet,round:2},withHistory,1,voice),/did not converge/);
  assert.throws(()=>checkAlignment({...packet,round:3},withHistory,1,voice),/exceeded two/);
});

test('DRAFT cannot freeze without explicit exact approval; preview change invalidates approval',()=>{
  const input=fixture();
  const evidence={sha256:sha,draftSha256:prepare(input).draftSha256};
  const receipt={policy:'s04-preview-technical-v1',mp4Sha256:sha,renderInputSha256:evidence.draftSha256,
    probe:'PASS',decode:'PASS',renderProvenance:'NOT_VERIFIED',
    video:{width:720,height:1280,fps:'30/1',frameCount:30,videoDuration:1,containerDuration:1,codec:'h264'}};
  const withPreview={...input,evidence};
  const draft=build(withPreview,receipt);
  assert.equal((draft.spec.validation as {handoff:{ready:boolean}}).handoff.ready,false);
  const freeze={...withPreview,previous:previous(draft),edit:{...input.edit,state:'FROZEN'}};
  assert.throws(()=>build(freeze,receipt),/requires approval/);
  const approval={reviewer:'FIXTURE test',fingerprint:draft.spec.reviewFingerprint};
  const frozen=build({...freeze,approval},receipt);
  assert.equal(frozen.spec.state,'FROZEN');
  assert.equal((frozen.spec.validation as {handoff:{productionReady:boolean}}).handoff.productionReady,false);
  const amended={...freeze,approval,evidence:{...evidence,sha256:'b'.repeat(64)}};
  assert.throws(()=>build(amended,{...receipt,mp4Sha256:amended.evidence.sha256}),/must match/);
  const next=build({...input,previous:previous(frozen)});
  assert.equal(next.spec.state,'DRAFT');
  assert.equal(next.spec.reviewCycle,2);
  assert.equal(next.spec.alignment,null);
});

test('Runtime reuses verified edits, invalidates changes, preserves lineage and leaves S07 fail-closed',t=>{
  const root=mkdtempSync(join(tmpdir(),'agent-video-s05-'));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const input=fixture();
  const launch=(input:Input)=>run({root,runId:'edit',mode:'EXECUTION',policy:'test',steps:[createS05(input,'edit')]});
  assert.equal(launch(input).steps[0].state,'VERIFIED');
  assert.equal(launch(input).steps[0].cacheHit,true);
  const changed=structuredClone(input);
  changed.edit.decisions=(changed.edit.decisions as Record<string,Json>[]).map(d=>({...d,reason:'Changed editorial intent'}));
  assert.equal(launch(changed).steps[0].cacheHit,false);
  const first=build(input), next=build({...changed,previous:previous(first)});
  assert.equal(next.id,first.id);assert.equal(next.revision,2);
  const s07=fixtureSteps().find(s=>s.key==='S07')!;
  const blocked=run({root,runId:'qa',mode:'EXECUTION',policy:'test',steps:[{...s07,mode:'EXECUTION',dependencies:[]}]});
  assert.equal(blocked.steps[0].state,'BLOCKED');assert.equal(blocked.steps[0].attempts.length,0);
});
