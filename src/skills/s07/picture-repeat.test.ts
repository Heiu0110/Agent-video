import assert from 'node:assert/strict';
import {test} from 'node:test';
import type {MotionProps} from '../s04/MotionPreview.tsx';
import {neutral} from '../s04/engine.ts';
import type {Shot} from '../s04/engine.ts';
import {validateEditMap} from '../s05/engine.ts';
import type {EditMap} from '../s05/engine.ts';
import {pictureRepeatKind} from './qa.ts';

function fixture(moving=false){
  const range={startFrame:0 as const,endFrame:20};
  const shot:Shot={key:'one',shotRef:{id:'one',revision:1,key:'one'},sceneRef:{id:'scene',revision:1,key:'scene'},
    sourceMs:[0,667],range,camera:[{frame:0,pose:neutral,easing:'linear'}],attachments:[],
    layers:[{key:'subject',parent:null,z:0,pivot:[0,0],placement:[0,0,1],motionPivot:[0,0],
      asset:{id:'subject',revision:1,path:'subject.svg',sha256:'a'.repeat(64)},layerId:'subject',variant:'base',
      reveal:'down',revealBand:[0,1280],track:[{frame:0,pose:neutral,easing:'linear'},
        {frame:19,pose:[moving?100:0,0,0,1,1,1,1],easing:'linear'}]}]};
  const motion={canvas:{width:720,height:1280},fpsNumerator:30,fpsDenominator:1,evaluatedFrames:20,
    shots:[shot],vectors:{}} as MotionProps['motion'];
  const map:EditMap={totalFrames:20,gaps:[],transitions:[],clips:[{
    id:'clip',shotKey:'one',source:range,timeline:range,kind:'CLIP',reason:null}]};
  return {motion,map};
}

test('Static authored motion tolerates reference codec flicker without a renderer hold label',()=>{
  const {motion,map}=fixture();
  assert.equal(pictureRepeatKind(motion,map,8,false),'EXPECTED_STATIC_CONTENT');
  map.clips[0]={...map.clips[0],kind:'HOLD',source:{startFrame:0,endFrame:1},reason:'Reading pause'};
  assert.equal(pictureRepeatKind(motion,map,8,false),'INTENTIONAL_HOLD');
});

test('Unexpected repeats during motion and a sustained freeze remain failures',()=>{
  const {motion,map}=fixture(true);
  for(const frame of [1,2,3,4,5,6])assert.equal(pictureRepeatKind(motion,map,frame,false),'MOTION_FREEZE');
  assert.equal(pictureRepeatKind(motion,map,8,true),'REFERENCE_STATIC_CONTENT');
});

test('Editorial effects remain motion even when a source frame is held',()=>{
  const {motion,map}=fixture();
  map.clips[0].topTint={color:'#102030',opacity:.5,falloff:.5,frames:20};
  assert.equal(pictureRepeatKind(motion,map,8,false),'MOTION_FREEZE');
});

test('Invalid transition source mapping fails bounds validation and shot cuts cannot become static',()=>{
  const {motion,map}=fixture();
  map.clips[0].source={startFrame:1,endFrame:21};
  assert.throws(()=>validateEditMap(map,new Map([['one',20]])),/frame range/);
  map.clips[0].source={startFrame:0,endFrame:20};
  map.clips[0].timeline={startFrame:0,endFrame:10};
  map.clips[0].source={startFrame:0,endFrame:10};
  const next=structuredClone(motion.shots[0]);next.key='two';next.shotRef={...next.shotRef,key:'two',id:'two'};
  motion.shots.push(next);
  map.clips.push({id:'second',shotKey:'two',source:{startFrame:0,endFrame:10},timeline:{startFrame:10,endFrame:20},kind:'CLIP',reason:null});
  validateEditMap(map,new Map([['one',20],['two',20]]));
  assert.equal(pictureRepeatKind(motion,map,10,false),'MOTION_FREEZE');
});
