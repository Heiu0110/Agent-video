import assert from 'node:assert/strict';
import {test} from 'node:test';
import {evaluateEdit,validateEditMap} from './skills/s05/engine.ts';
import type {EditMap} from './skills/s05/engine.ts';
import {auditEdit,planPacing} from './skills/s05/intelligence.ts';
import {balanceGain,checkVoiceWindows,mixingPolicy,soundDirection} from './skills/s06/mix-intelligence.ts';
import {duckAt} from './skills/s06/dsp.ts';

const span=(startFrame:number,endFrame:number)=>({startFrame,endFrame});
test('Editor plans unequal scene durations from measured WAV samples, roles, reading and justified pauses',()=>{
  const a={id:'a',purpose:'HOOK' as const,text:'Listen.',voiceSamples:24000,pauseFrames:0,availableFrames:200};
  const b={id:'b',purpose:'EXPLANATION' as const,text:'Compare both examples.',voiceSamples:96000,pauseFrames:10,pauseReason:'Prompted thinking beat',availableFrames:40};
  const choices=planPacing('GRAMMAR',[a,b],30);
  assert.equal(choices[1].voiceFrames,60);
  assert(choices[1].requiredFrames>choices[0].requiredFrames);
  assert.equal(choices[1].needsRevision,true);
  assert.throws(()=>planPacing('QUIZ',[{...a,pauseFrames:4}],30),/intentional pause/);
  assert.notEqual(planPacing('NEWS',[a],30)[0].requiredFrames,planPacing('QUIZ',[a],30)[0].requiredFrames);
});

test('Transitions evaluate actual bounded overlap and reading-window QA flags short windows',()=>{
  const shots=new Map([['one',60],['two',60]]);
  const map:EditMap={totalFrames:110,gaps:[],clips:[
    {id:'a',shotKey:'one',source:span(0,60),timeline:span(0,60),kind:'CLIP',reason:null},
    {id:'b',shotKey:'two',source:span(0,60),timeline:span(50,110),kind:'CLIP',reason:null}
  ],transitions:[{kind:'SLIDE',direction:'LEFT',from:'a',to:'b',range:span(50,60)}]};
  validateEditMap(map,shots);
  assert.equal(evaluateEdit(map,50)[1].frame,0);
  assert(evaluateEdit(map,50)[1].effect!.translatePercent!>80);
  assert.equal(evaluateEdit(map,60)[0].frame,10);
  const fade={...map,transitions:[{...map.transitions[0],kind:'FADE_COLOR' as const,color:'#201808'}]};
  validateEditMap(fade,shots);
  assert.equal(evaluateEdit(fade,56)[0].effect!.color,'#201808');
  assert.throws(()=>validateEditMap(map,new Map([['one',59],['two',60]])),/frame range/);
  assert.equal(auditEdit(map,shots,[{id:'r',range:span(50,58),requiredFrames:9}]).readability[0].status,'REVIEW_REQUIRED');
});

test('Loudness policy constrains boost by true peak, smooths music and rejects overlapping narration',()=>{
  const policy=mixingPolicy({genre:'GRAMMAR',platform:'MOBILE'})!;
  assert.equal(policy.voiceLufs,-16);
  const constrained=balanceGain(-26,-3,policy);
  assert(constrained.gainDb<1&&constrained.peakLimited);
  const voice=[{start:4800,end:9600}];
  assert.equal(duckAt(0,voice,policy),1);
  assert(duckAt(4800,voice,policy)<duckAt(2400,voice,policy));
  assert(duckAt(9601,voice,policy)<duckAt(16000,voice,policy));
  assert.throws(()=>checkVoiceWindows([...voice,{start:8000,end:13000}]),/Overlapping/);
  assert.equal(soundDirection('QUIZ',true,['MUSIC','SFX']).music,'NONE');
  assert.equal(soundDirection('HOOK',true,[]).sfx,'NONE');
});
