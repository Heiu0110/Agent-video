import assert from 'node:assert/strict';
import {test} from 'node:test';
import {motionPresets,sampleMotion} from '../skills/s04/educational-motion.ts';
import type {MotionPreset} from '../skills/s04/educational-motion.ts';
import {resolveMotion} from './motion-input.ts';
import {directionFor,layoutFor,pickIllustration} from './visual-direction.ts';
import {educationalDirection} from './planning.ts';
import type {TextLine} from './layout.ts';

const caption=(id:string,startFrame:number,endFrame:number)=>({segmentId:id,segmentRevision:2,startFrame,endFrame,text:'Current.'});
const captions=[caption('a',12,55),caption('b',74,125)];
const ctx={captions,cuts:[70],fps:30,measured:captions.map(c=>({segmentId:c.segmentId,segmentRevision:2,mode:'MEASURED',unit:'SEGMENT',
  timeline:{startFrame:c.startFrame,endFrame:c.endFrame},durationFrames:c.endFrame-c.startFrame}))};
const lines:TextLine[]=[{text:'Current',role:'WORD',language:'en-US'},{text:'Dòng chảy',role:'MEANING',language:'vi-VN'}];
const bound={startFrame:8,endFrame:175},direction={speakers:{a:'teacher',b:'learner'}};
function event(kind:string,options:Record<string,unknown>={}){
  return {preset:'KEYWORD',duration:8,event:{kind,segmentId:'a',segmentRevision:2,...options}};
}

test('17 motion presets are bounded and deterministic across all sampled frames',()=>{
  assert.equal(Object.keys(motionPresets).length,17);
  for(const preset of Object.keys(motionPresets) as MotionPreset[]){
    const motion=resolveMotion({preset,duration:12,delay:2,intensity:1,easing:'SPRING',direction:'LEFT'},bound,lines,ctx,direction)!;
    const run=()=>Array.from({length:motion.endFrame-motion.startFrame+4},(_,i)=>sampleMotion(motion,motion.startFrame+i-2,1,2));
    const first=run();
    assert.deepEqual(first,run());
    assert(first.every(f=>f.opacity>=.72-1e-6&&f.opacity<=1&&f.scale>=.88&&f.scale<=1.015&&Math.abs(f.x)<=1&&f.phase>=0&&f.phase<=1));
    assert(motion.startFrame>=bound.startFrame && motion.endFrame<=bound.endFrame);
  }
  const sequence=resolveMotion({preset:'SEQUENTIAL',duration:12},bound,lines,ctx,direction)!;
  assert.equal(sampleMotion(sequence,sequence.startFrame+3,1,2).phase,0);
  assert(sampleMotion(sequence,sequence.startFrame+3,0,2).phase>0);
});

test('Measured segment, real gap, speaker change, edit cut and authored reveal resolve without word times',()=>{
  const start=(value:unknown)=>resolveMotion(value,bound,lines,ctx,direction)!.startFrame;
  assert.equal(start(event('VOICE_START')),12);
  assert.equal(start(event('VOICE_END')),55);
  assert.equal(start(event('APPROVED_PAUSE',{otherSegmentId:'b',otherSegmentRevision:2,approvedPauseRef:'Creative package'})),55);
  assert.equal(start(event('SPEAKER_CHANGE',{segmentId:'b',otherSegmentId:'a',otherSegmentRevision:2})),74);
  assert.equal(start(event('SCENE_TRANSITION',{frame:70})),70);
  assert.equal(start(event('EDUCATIONAL_REVEAL',{frame:99,revealRef:'approved quiz'})),99);
  assert.throws(()=>start(event('VOICE_START',{segmentRevision:1})),/exact measured/);
  const drift={...ctx,measured:[{...ctx.measured[0],durationFrames:42}]};
  assert.throws(()=>resolveMotion(event('VOICE_START'),bound,lines,drift,direction),/exact measured/);
  assert.throws(()=>start(event('WORD_START')),/word-level/);
});

test('Out-of-range, unfinished, unreadable or caption motion fails closed',()=>{
  assert.throws(()=>resolveMotion({preset:'SLIDE',delay:120,duration:70},bound,lines,ctx,direction),/crosses/);
  assert.throws(()=>resolveMotion({preset:'STAGGER',duration:16}, {startFrame:5,endFrame:22},lines,ctx,direction),/readable hold/);
  assert.throws(()=>resolveMotion({preset:'FADE'},bound,[{...lines[0],role:'CAPTION'}],ctx,direction),/remains static/);
  assert.throws(()=>resolveMotion({...event('APPROVED_PAUSE',{otherSegmentId:'b',otherSegmentRevision:2,approvedPauseRef:'pause'}),
    duration:20},bound,lines,ctx,direction),/crosses/);
});

test('Purpose produces distinct visual hierarchies and picks a context-matched alternative when available',()=>{
  const candidates=[{id:'river',purposes:['VOCABULARY_CARD'] as const},{id:'stream',purposes:['VOCABULARY_CARD'] as const},
    {id:'speaker',purposes:['DIALOGUE_BUBBLE'] as const}];
  assert.equal(pickIllustration('VOCABULARY_CARD',candidates,'river'),'stream');
  assert.equal(pickIllustration('GRAMMAR_FORMULA',candidates),undefined);
  assert.notDeepEqual(layoutFor('QUIZ_CARD','TOP'),layoutFor('DIALOGUE_BUBBLE','TOP'));
  assert.notEqual(directionFor.QUIZ_CARD.hierarchy,directionFor.VOCABULARY_CARD.hierarchy);
  const script='Vocabulary: Current';
  const plans={s07:{typography:{direction:{cues:[]}}}};
  const result=educationalDirection(script,{education:{visualMotion:'R10.6',illustrations:candidates,entries:[
    {id:'one',purpose:'vocabulary',excerpt:script,lines:[{role:'WORD',text:'Current'}]},
    {id:'two',purpose:'vocabulary',excerpt:script,lines:[{role:'WORD',text:'Current'}]}]}},plans);
  assert.match(JSON.stringify(result.templates),/"suggestedAsset":"river"/u);
  assert.match(JSON.stringify(result.templates),/"suggestedAsset":"stream"/u);
  assert.match(JSON.stringify(result.templates),/"preset":"STAGGER"/u);
});
