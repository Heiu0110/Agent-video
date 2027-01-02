import assert from 'node:assert/strict';
import {test} from 'node:test';
import {adaptScript} from './production-input.ts';
import {scriptProposal,taskFingerprint,failureDisposition,bindFreezeAlignment,durationPreflight} from './production-routing.ts';
import {creativePackage,creativeAuthorization} from './director-policy.ts';

const brief=adaptScript('lesson.txt',Buffer.from('Vocabulary: resilient.\n\nVí dụ: Minh thử lại.'));
test('duration preflight flags an estimate without changing script or measured limits',()=>{
 const scope={spoken:[{text:'One two three four five six seven eight nine ten'}],earlyVoice:{durationRangeSeconds:[1,3]}};
 assert.deepEqual(durationPreflight(brief,scope),{source:'SPOKEN_TEXT_HEURISTIC',estimatedSpeechSeconds:4,softTargetSeconds:null,
   measuredLimitsSeconds:[1,3],status:'POSSIBLE_OVERRUN',estimateIncludesPauses:false,authority:'ADVISORY_ONLY'});
 assert.equal(durationPreflight(brief).status,'NOT_ASSESSED');
 const declared={...brief,metadata:{...brief.metadata,voicePlan:{estimatedSeconds:2}}};
 assert.equal(durationPreflight(declared,scope).source,'DECLARED');
 assert.equal(durationPreflight(declared,scope).status,'WITHIN_UPPER_ESTIMATE');
 const soft={...declared,metadata:{...declared.metadata,productionBrief:{targetDurationSeconds:1}}};
 assert.equal(durationPreflight(soft).softTargetSeconds,1);
 assert.equal(durationPreflight(soft).measuredLimitsSeconds,null);
 assert.equal(durationPreflight(soft).status,'POSSIBLE_OVERRUN');
});
test('script-only proposal retains exact excerpts and distinguishes proposed route from verified readiness',()=>{
 const p=scriptProposal(brief,{}, {visualStyle:'Original illustration'});
 assert.equal(p.genre,'VOCABULARY');
 assert.deepEqual(p.scenes.map(s=>[s.source,s.locale]),[['Vocabulary: resilient.','en-US'],['Ví dụ: Minh thử lại.','vi-VN']]);
 assert.equal(p.narration.pronunciation,'NOT_RUN');
 assert.equal(p.routing.find(x=>x.task==='s02')?.state,'MISSING_NATIVE_INPUT');
 assert.equal(p.humanGates.length,2);
 assert.throws(()=>scriptProposal(brief,{}, {productionReady:'true'}),/Unsupported/);
 assert.throws(()=>scriptProposal(brief,{}, {language:'XX'}),/Unsupported/);
});

test('fresh creative approval binds preferences; unrelated scopes retain their independent cache fingerprint',()=>{
 const old=creativePackage('run',brief,{}, {visualStyle:'Watercolor'});
 const edited=creativePackage('run',brief,{}, {visualStyle:'Ink'});
 assert.throws(()=>creativeAuthorization(edited,{decision:'APPROVE_AND_DELEGATE',reviewer:'Fixture',fingerprint:old.fingerprint}),/changed/);
 const pins={s01:'script',s02:'board',s03:'assets',s04:'motion', 's05-draft':'edit','s06-provisional':'mix','s05-freeze':'frozen','s06-final':'final'};
 const audio={file:'speech.wav',sha256:'first WAV'};
 const revisedVoice={...audio,sha256:'new WAV'};
 assert.notEqual(taskFingerprint('s06-provisional',audio,pins,'DIRECTOR'),taskFingerprint('s06-provisional',revisedVoice,pins,'DIRECTOR'));
 assert.notEqual(taskFingerprint('s05-freeze',{},pins,'DIRECTOR'),taskFingerprint('s05-freeze',{}, {...pins,'s06-provisional':'new mix'},'DIRECTOR'));
 assert.notEqual(taskFingerprint('s07',{},pins,'DIRECTOR'),taskFingerprint('s07',{}, {...pins,'s06-final':'new final'},'DIRECTOR'));
 assert.equal(taskFingerprint('s04',{},pins,'DIRECTOR'),taskFingerprint('s04',{}, {...pins,'s06-final':'new final'},'DIRECTOR'));
 assert.equal(taskFingerprint('s01',{script:brief.script},pins,'DIRECTOR'),taskFingerprint('s01',{script:brief.script},{...pins,s03:'new visual'},'DIRECTOR'));
 assert.throws(()=>taskFingerprint('s07',{}, {},'DIRECTOR'),/Missing task fingerprint dependency/);
});

test('failure recovery keeps one native fingerprint and does not retry approval or technical blockers',()=>{
 assert.equal(failureDisposition('REVIEW').status,'WAITING_APPROVAL');
 assert.equal(failureDisposition('TRANSIENT').status,'BLOCKED');
 assert.match(failureDisposition('TRANSIENT').resume,/same native run ID/);
 assert.equal(failureDisposition('TECHNICAL',true).kind,'INTERRUPTED');
 assert.equal(failureDisposition(undefined).kind,'TECHNICAL');
});

test('Director freeze can bind only measured and converged S06 evidence for the exact DRAFT',()=>{
 const pin={id:'draft',revision:2,exportSha256:'a'.repeat(64)};
 const packet={producer:'S06',mode:'MEASURED',result:'ALIGNED',round:1,
   timeline:{id:pin.id,revision:pin.revision,sha256:pin.exportSha256}};
 assert.deepEqual(bindFreezeAlignment(packet,'b'.repeat(64),pin),{
   mode:'MEASURED',result:'ALIGNED',round:1,timeline:packet.timeline,evidenceSha256:'b'.repeat(64)});
 assert.throws(()=>bindFreezeAlignment(packet,'b'.repeat(64),{...pin,revision:3}),/stale DRAFT/);
 assert.throws(()=>bindFreezeAlignment({...packet,mode:'ESTIMATED'},'b'.repeat(64),pin),/converged/);
});
