import type {Json} from '../../orchestrator/runtime.ts';
import {list,object,requireValid,string} from '../s01/input.ts';
import {equal,revisionValid} from '../s02/input.ts';
import {evaluate,neutral,point,validateTrack} from './engine.ts';
import type {Attachment,Keyframe,Layer,Point,Shot} from './engine.ts';
import type {loadMotionRequest} from './input.ts';

type Input=ReturnType<typeof loadMotionRequest>;
type Doc=Record<string,Json>;
const bounded=(v:unknown,min:number,max:number)=>{
  requireValid(typeof v==='number' && Number.isFinite(v) && v>=min && v<=max,'Invalid numeric bound');
  return v;
};
function pair(v:unknown,max=16000):Point {
  requireValid(Array.isArray(v) && v.length===2,'Expected point pair');
  return [bounded(v[0],-max,max),bounded(v[1],-max,max)];
}
export function frameAt(ms:number,numerator:number,denominator:number) {
  return Math.round(ms*numerator/(1000*denominator));
}
const records=(v:Json,label:string)=>list(v,label).map(item=>object(item,label));
function indexed(records:Doc[],key:string) {
  const result=new Map(records.map(item=>[string(item[key],key),item]));
  requireValid(result.size===records.length,'Duplicate '+key);
  return result;
}
const neutralTrack=():Keyframe[]=>[{frame:0,pose:neutral,easing:'linear'}];
function ref(value:Json) {
  const r=object(value,'Source reference');
  requireValid(revisionValid(r.revision),'Invalid source revision');
  return {id:string(r.id,'Reference ID'),key:string(r.key,'Reference key'),revision:r.revision};
}
function asset(value:Json) {
  const a=object(value,'Layer asset');
  requireValid(revisionValid(a.revision),'Invalid asset revision');
  return {id:string(a.id,'Asset ID'),revision:a.revision,path:string(a.path,'Asset path'),sha256:string(a.sha256,'Asset checksum')};
}

export function buildPlan(input:Input) {
  const numerator=bounded(input.plan.fpsNumerator??30,1,240), denominator=bounded(input.plan.fpsDenominator??1,1,1001);
  requireValid(Number.isInteger(numerator) && Number.isInteger(denominator) && numerator>=denominator,'Invalid FPS ratio');
  const canvasData=object(input.review.canvas,'Canvas');
  const width=bounded(canvasData.width,1,4096), height=bounded(canvasData.height,1,4096);
  requireValid(Number.isInteger(width) && Number.isInteger(height),'Canvas dimensions must be integer');
  const center:Point=[width/2,height/2];
  const plans=indexed(records(input.plan.shots,'Motion shots'),'shotKey');
  const sources=records(input.board.scenes,'Storyboard scenes').flatMap(scene=>
    records(scene.shots,'Storyboard shots').map(shot=>({sceneRef:ref(scene),shot,shotRef:ref(shot)})));
  const designs=records(input.review.shots,'Reviewed designs');
  const states=records(input.manifest.states,'Asset states');
  const layerRegistry=indexed(records(input.manifest.layers,'Asset layers'),'id');
  const reviewedLayers=indexed(records(input.review.layers,'Reviewed layers'),'key');
  requireValid(sources.length>0 && sources.length===plans.size && sources.length===states.length &&
    sources.length===designs.length,'Motion and S03 must cover every source shot once');
  let maxAttachmentError=0, evaluatedFrames=0;
  const shots:Shot[]=sources.map(({sceneRef,shot,shotRef},index)=>{
    const plan=plans.get(shotRef.key), state=states[index], design=designs[index];
    const timingRef={...shotRef,startMs:shot.startMs,endMs:shot.endMs};
    requireValid(plan && equal(sceneRef,state.sceneRef) && equal(timingRef,state.shotRef) &&
      equal(sceneRef,design.sceneRef) && equal(timingRef,design.shotRef) && state.key===design.state &&
      equal({path:object(state.asset,'Shot asset').path,sha256:object(state.asset,'Shot asset').sha256},design.file),
    'S03 shot mismatch: '+shotRef.key);
    const start=bounded(shot.startMs,0,3600000), end=bounded(shot.endMs,0,3600000);
    const length=frameAt(end,numerator,denominator)-frameAt(start,numerator,denominator);
    requireValid(length>0 && evaluatedFrames+length<=18000,'Invalid or excessive shot frame range');
    const camera=plan.camera??neutralTrack();
    validateTrack(camera,length,true);
    const motion=indexed(records(plan.layers??[],'Motion tracks'),'layer');
    const placements=records(state.layers,'State layers');
    const uses=records(design.uses,'Reviewed placements');
    requireValid(placements.length===uses.length,'S03 placement count mismatch');
    const layers:Layer[]=placements.map((placement,i)=>{
      const id=string(placement.layerId,'Layer ID');
      const l=layerRegistry.get(id);
      requireValid(l,'Unknown S03 layer ID');
      const key=string(l.key,'Layer key'), use=uses[i], reviewed=reviewedLayers.get(key);
      const parent=l.parentId===null ? null : layerRegistry.get(string(l.parentId,'Parent layer ID'))?.key;
      requireValid(reviewed && parent!==undefined && reviewed.parentKey===parent &&
        equal(l.pivot,reviewed.pivot) && equal(l.identityLock,reviewed.identityLock) && l.z===reviewed.z &&
        use.layerKey===key && use.variantKey===placement.variant && equal(use.transform,placement.transform),
      'S03 layer definition mismatch: '+key);
      const variant=records(l.variants,'Layer variants').find(v=>v.key===placement.variant);
      const reviewedVariant=records(reviewed.variants,'Reviewed variants').find(v=>v.key===placement.variant);
      const a=asset(placement.asset);
      requireValid(variant && reviewedVariant && equal(variant.asset,placement.asset) &&
        equal({path:a.path,sha256:a.sha256},reviewedVariant.file),'S03 layer asset mismatch: '+key);
      const transform=list(placement.transform,'Placement transform');
      requireValid(transform.length===3,'Invalid S03 placement');
      const [u,v]=pair(l.pivot,1);
      requireValid(u>=0 && v>=0,'Invalid normalized pivot');
      const pivot:Point=[u*width,v*height];
      const authored=motion.get(key);
      motion.delete(key);
      const track=authored?.track??neutralTrack();
      validateTrack(track,length);
      const reveal=authored?.reveal??'down';
      requireValid(reveal==='up' || reveal==='down','Invalid reveal direction');
      const revealBand=authored?.revealBand===undefined ? [0,height] as Point : pair(authored.revealBand);
      requireValid(revealBand[0]<revealBand[1],'Invalid reveal band');
      const radial=authored?.radialReveal===undefined ? null : object(authored.radialReveal,'Radial reveal');
      const radialReveal=radial===null ? null : {
        origin:pair(radial.origin),radius:bounded(radial.radius,1,16000),feather:bounded(radial.feather,0,16000),
      };
      requireValid(!radialReveal || radialReveal.feather<radialReveal.radius,'Invalid radial reveal feather');
      return {key,layerId:id,parent:parent===null ? null : string(parent,'Parent key'),z:bounded(l.z,0,10000),pivot,
        motionPivot:authored?.pivot===undefined ? pivot : pair(authored.pivot),variant:string(placement.variant,'Variant'),
        placement:[bounded(transform[0],-16000,16000),bounded(transform[1],-16000,16000),bounded(transform[2],.01,16)],
        asset:a,track,reveal,revealBand,...(radialReveal?{radialReveal}:{})};
    });
    const keys=new Set(layers.map(l=>l.key));
    requireValid(keys.size===layers.length && motion.size===0,'Duplicate or unknown motion layer');
    const attached=new Set<string>();
    const attachments:Attachment[]=records(plan.attachments??[],'Attachments').map(a=>{
      const child=string(a.child,'Attached layer'), target=string(a.target,'Target layer');
      requireValid(keys.has(child) && keys.has(target) && !attached.has(child),'Invalid attachment refs');
      const requestedAnchor=pair(a.anchor);
      const anchor=layers.find(l=>l.key===child)!.pivot;
      requireValid(Math.hypot(anchor[0]-requestedAnchor[0],anchor[1]-requestedAnchor[1])<=1e-7,
        'Attachment anchor must use S03 pivot');
      attached.add(child);
      return {child,target,anchor,joint:pair(a.joint)};
    });
    const result:Shot={key:shotRef.key,shotRef,sceneRef,sourceMs:[start,end],range:{startFrame:0,endFrame:length},
      layers,camera,attachments};
    for(let frame=0;frame<length;frame++){
      const pose=evaluate(result,frame,center);
      for(const a of attachments){
        const child=point(pose.get(a.child)!.screen,a.anchor), target=point(pose.get(a.target)!.screen,a.joint);
        maxAttachmentError=Math.max(maxAttachmentError,Math.hypot(child[0]-target[0],child[1]-target[1]));
      }
    }
    evaluatedFrames+=length;
    return result;
  });
  requireValid(maxAttachmentError<=1e-7,'Attachment drift');
  return {canvas:{width,height},fpsNumerator:numerator,fpsDenominator:denominator,shots,evaluatedFrames,maxAttachmentError};
}
