import assert from 'node:assert/strict';
import {test} from 'node:test';
import {castVoicePlan, technicalSpeechQa, voiceCacheKey} from './voice-engine.ts';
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
