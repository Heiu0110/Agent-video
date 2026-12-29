import assert from 'node:assert/strict';
import {test} from 'node:test';
import {castVoicePlan,voiceCacheKey} from './voice-engine.ts';
import {compareVoiceRecovery,detectVoiceIssues} from './voice-director.ts';

const teacher={segmentId:'first',sceneId:'one',speakerId:'teacher',language:'vi-VN',
  exactSpokenText:'Hãy đọc từ sweet.',speakerRole:'teacher',speechIntent:'VOCABULARY',codeSwitch:true};
const narrator={...teacher,speakerId:'narrator',speakerRole:'narrator',speechIntent:'STORYTELLING',codeSwitch:false};
const educational={genre:'English education',audience:'beginner learners'};
const plan={usage:'NONCOMMERCIAL',director:educational};
test('context casting selects teacher or narrator, honors override and keeps independent Kokoro character',()=>{
  const a=castVoicePlan({...plan,segments:[teacher]})[0];
  assert.equal(a.voice.id,'CUSTOM_VN_F01');
  assert.equal(a.speechDirection?.rationale,'GENRE_ROLE_INTENT_MATCH');
  const c=castVoicePlan({...plan,director:{genre:'folk tale',audience:'children'},segments:[narrator]})[0];
  assert.equal(c.voice.id,'CUSTOM_VN_F02');
  const english={...teacher,segmentId:'reply',language:'en-GB',speakerId:'waiter',speakerRole:'character',
    speechIntent:'DIALOGUE',codeSwitch:false,exactSpokenText:'Hello.'};
  const rows=castVoicePlan({...plan,segments:[{...teacher,voicePreference:'CUSTOM_VN_F02'},english]});
  assert.equal(rows[0].voice.id,'CUSTOM_VN_F02');
  assert.equal(rows[0].speechDirection?.rationale,'OWNER_OVERRIDE');
  assert.equal(rows[1].voice.id,'EN_GB_F01');
  assert.equal(rows[1].pace,.92);
  assert.throws(()=>castVoicePlan({...plan,segments:[teacher,{...english,speakerId:'teacher'}]}),/same voice/);
});
test('license or unsupported whole bilingual voice blocks without default substitution',()=>{
  assert.throws(()=>castVoicePlan({...plan,usage:'COMMERCIAL',segments:[{...teacher,voicePreference:'CUSTOM_VN_F01'}]}),/ineligible/);
  assert.throws(()=>castVoicePlan({...plan,usage:'COMMERCIAL',segments:[teacher]}),/No voice/);
  assert.throws(()=>castVoicePlan({...plan,usage:'RESEARCH',segments:[teacher]}),/whole-turn bilingual/);
});
test('direction is separate, respects pause, and records unsupported prosody',()=>{
  const text='Bạn có thể đọc sweet không?';
  const a=castVoicePlan({...plan,segments:[{...teacher,exactSpokenText:text,speechIntent:'QUESTION',thinkingPauseMs:3000,
    emotion:'excited',emphasisTerms:['sweet'],speakingPace:.9} ]})[0];
  assert.equal(a.text,text);
  assert.equal(a.pace,1);
  assert.equal(a.pauseMs,3000);
  assert.deepEqual(a.speechDirection?.unsupportedControls,
    ['EXPLICIT_EMOTION_OR_TONE','EXPLICIT_KEYWORD_EMPHASIS','EXPLICIT_INTONATION','REQUESTED_PACE']);
  assert.throws(()=>castVoicePlan({...plan,segments:[{...teacher,emphasisTerms:['invented']}]}),/exact text/);
});
test('analysis-only direction preserves same WAV cache key and legacy casting',()=>{
  const segment={...teacher,voicePreference:'CUSTOM_VN_F01',pauseAfterMs:0};
  const legacy=castVoicePlan({usage:'NONCOMMERCIAL',segments:[segment]})[0];
  const directed=castVoicePlan({...plan,segments:[{...segment,tone:'warm'}]})[0];
  assert.equal(voiceCacheKey(directed,'provider'),voiceCacheKey(legacy,'provider'));
  assert.equal(castVoicePlan({segments:[{...teacher,codeSwitch:false}]})[0].voice.id,'VN_F01');
});
test('audio flags are review hints and actionable recovery is bounded',()=>{
  const issues=detectVoiceIssues({technical:'PASS',peakDbFS:-4,sampleFrames:100000,clippedSampleFrames:0,
    interiorSilence:[{startSample:1000,endSample:50000}]},{startDbFS:-60,endDbFS:-25});
  assert.deepEqual(issues.findings,['LONG_INTERIOR_SILENCE_CANDIDATE','ACTIVE_BOUNDARY_CANDIDATE']);
  const p={existingWavSha256:'a'.repeat(64),candidateWavSha256:'b'.repeat(64),attempts:1,
    technicalPass:true,identityAndCanonicalMatch:true};
  assert.equal(compareVoiceRecovery(p,'PRONUNCIATION',true).retryEligible,true);
  assert.equal(compareVoiceRecovery(p,'PERCEPTUAL',true).retryEligible,false);
  assert.equal(compareVoiceRecovery({...p,attempts:2},'PRONUNCIATION',true).retryEligible,false);
  assert.equal(compareVoiceRecovery(p,'PRONUNCIATION',true).selectedWavSha256,p.existingWavSha256);
});
