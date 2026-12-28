import assert from 'node:assert/strict';
import {test} from 'node:test';
import {castVoicePlan, matchesPriorVoice, technicalSpeechQa, voiceCacheKey} from './voice-engine.ts';
import {encodeWav} from './dsp.ts';

const segment={segmentId:'intro',segmentRevision:1,sceneId:'opening',speakerId:'teacher',
  language:'vi-VN',exactSpokenText:'Một dòng sông.',pauseAfterMs:1800};

test('casts distinct speakers and routes English by locale while preserving the spoken text',()=>{
  const rows=castVoicePlan({segments:[segment,{...segment,segmentId:'reply',speakerId:'learner'},
    {...segment,segmentId:'word',language:'en-GB',exactSpokenText:'River.'}]});
  assert.deepEqual(rows.map(x=>x.voice.id),['VN_F01','VN_M01','EN_GB_F01']);
  assert.equal(rows[0].text,segment.exactSpokenText);
  assert.equal(rows[0].pauseMs,1800);
  assert.throws(()=>castVoicePlan({segments:[{...segment,codeSwitch:true}]}),/mixed speech/);
  assert.throws(()=>castVoicePlan({segments:[{...segment,language:'en-US'}]}),/language mismatch/);
});

test('generation requires exact spoken text from an approved source segment',()=>{
  const doc={segments:[{id:'intro',revision:1,text:'A boat moves.\nNarration: "Một dòng sông."'}]};
  assert.equal(castVoicePlan({segments:[segment]},doc)[0].text,segment.exactSpokenText);
  assert.throws(()=>castVoicePlan({segments:[{...segment,exactSpokenText:'A boat moves.'}]},doc),/approved S01/);
  assert.throws(()=>castVoicePlan({segments:[{...segment,segmentRevision:2}]},doc),/approved S01/);
});

test('a forced retake changes only the targeted segment cache entry',()=>{
  const [a,b]=castVoicePlan({segments:[segment,{...segment,segmentId:'reply'}]});
  assert.notEqual(voiceCacheKey(a,'pins',0),voiceCacheKey(a,'pins',1));
  assert.notEqual(voiceCacheKey(a,'pins'),voiceCacheKey(a,'different-model'));
  assert.equal(voiceCacheKey(b,'pins'),voiceCacheKey(b,'pins',0));
});

test('WAV technical validation detects invalid decode, silence and clipping',()=>{
  assert.throws(()=>technicalSpeechQa(Buffer.from('fake')),/Expected PCM WAV/);
  assert.equal(technicalSpeechQa(encodeWav(new Float32Array([0,0]))).technical,'FAIL');
  assert.equal(technicalSpeechQa(encodeWav(new Float32Array([1,1]))).technical,'FAIL');
  const qa=technicalSpeechQa(encodeWav(new Float32Array([.1,.1])));
  assert.equal(qa.technical,'PASS');
  assert.equal(qa.listening.pronunciation,'NOT_RUN');
});

test('revision voice reuse requires the same source slot, exact text and casting',()=>{
  const earlier=castVoicePlan({segments:[segment]})[0];
  const next={...earlier,id:'replacement-id'};
  const old={text:segment.exactSpokenText,ordinal:5,key:'old',revision:1,sourceRef:{sha:'old'}};
  const revised={...old,key:'new',sourceRef:{sha:'new'}};
  assert.equal(matchesPriorVoice(old,revised,earlier,next,true),true);
  assert.equal(matchesPriorVoice(old,revised,earlier,next,false),false);
  assert.equal(matchesPriorVoice(old,{...revised,ordinal:6},earlier,next,true),false);
  assert.equal(matchesPriorVoice(old,{...revised,text:'Changed.'},earlier,next,true),false);
  assert.equal(matchesPriorVoice(old,revised,earlier,{...next,speakerId:'other'},true),false);
});

test('reviewed WAV keeps display text exact and pins cache identity',()=>{
  const doc={segments:[{id:'intro',revision:1,text:'Narration: "Một dòng sông."'}]};
  const reviewedWav={file:'review/voice.wav',sha256:'a'.repeat(64),evidence:'Preset pronunciation audition'};
  const entry={...segment,reviewedWav};
  assert.throws(()=>castVoicePlan({segments:[entry]}),/approved whole-unit/);
  const [withWav]=castVoicePlan({segments:[entry]},doc);
  const [synthesized]=castVoicePlan({segments:[segment]},doc);
  assert.equal(withWav.text,synthesized.text);
  assert.notEqual(voiceCacheKey(withWav,'pins'),voiceCacheKey(synthesized,'pins'));
});

test('owner custom casting preserves a whole bilingual turn and isolates caches',()=>{
  const a={...segment,voicePreference:'CUSTOM_VN_F01',codeSwitch:true,exactSpokenText:'Hãy đọc A glass of water.'};
  const c={...a,voicePreference:'CUSTOM_VN_F02'};
  const cast=(entry:typeof a)=>castVoicePlan({usage:'NONCOMMERCIAL',segments:[entry]})[0];
  assert.throws(()=>castVoicePlan({segments:[a]}),/NONCOMMERCIAL/);
  assert.equal(cast(a).voice.id,'CUSTOM_VN_F01');
  assert.equal(cast(a).text,a.exactSpokenText);
  assert.notEqual(voiceCacheKey(cast(a),'pin'),voiceCacheKey(cast(c),'pin'));
  const other={...segment,segmentId:'reply',language:'en-US',exactSpokenText:'Hello.'};
  assert.throws(()=>castVoicePlan({usage:'NONCOMMERCIAL',segments:[a,other]}),/same voice/);
  assert.equal(castVoicePlan({usage:'NONCOMMERCIAL',segments:[a,{...other,speakerId:'waiter'}]})[1].voice.provider,'kokoro');
});
