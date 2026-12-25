import assert from 'node:assert/strict';
import {test} from 'node:test';
import {productionProfilePlan} from './production-profiles.ts';
import {castVoicePlan} from '../skills/s06/voice-engine.ts';

test('profile routing suggests, respects creative direction and accepts mixed scenes',()=>{
 assert.equal(productionProfilePlan('Vocabulary lesson',{}).primary,'EDUCATION_MOTION');
 assert.equal(productionProfilePlan('Quiz: Choose the answer.',{}).primary,'QUIZ_MOTION');
 assert.equal(productionProfilePlan('A seed changes as it grows.',{}).primary,'ANIMATED_EXPLAINER_2D');
 assert.deepEqual(productionProfilePlan('Quiz lesson',{productionBrief:{productionProfile:'EDUCATION_MOTION'},sceneProductionDirection:{profiles:{quiz:'QUIZ_MOTION'}}}),
 {primary:'EDUCATION_MOTION',basis:'EXPLICIT',scenes:[{scene:'quiz',profile:'QUIZ_MOTION'}]});
 assert.throws(()=>productionProfilePlan('Lesson',{productionBrief:{productionProfile:'UNKNOWN'}}),/Unknown production profile/);
});

test('Ngọc Huyền owns the full mixed-language utterance and Kokoro retains English assignments',()=>{
 const text='“A little” là hơi; “too” là quá mức mong muốn.';
 const entries=[{segmentId:'teacher',speakerId:'teacher',sceneId:'tip',exactSpokenText:text,language:'vi-VN',voicePreference:'VN_F02'},
 {segmentId:'guide',speakerId:'guide',sceneId:'tip',exactSpokenText:'A little.',language:'en-US',voicePreference:'EN_US_F01'},
 {segmentId:'waiter',speakerId:'waiter',sceneId:'conversation',exactSpokenText:'How is the food?',language:'en-US',voicePreference:'EN_US_M01'}];
 const cast=castVoicePlan({segments:entries});
 assert.equal(cast[0].voice.preset,'Ngọc Huyền');
 assert.equal(cast[0].text,text);
 assert.equal(cast[0].spokenSpan,undefined);
 assert.deepEqual(cast.map(s=>s.voice.id),['VN_F02','EN_US_F01','EN_US_M01']);
});
