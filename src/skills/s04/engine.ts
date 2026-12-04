function requireValid(condition:unknown,message:string): asserts condition {
  if(!condition) throw new Error(message);
}

export type Matrix = [number, number, number, number, number, number];
export type Point = [number, number];
// x, y, angle in degrees, scale x/y, opacity, reveal fraction
export type Pose = [number, number, number, number, number, number, number];
export type Keyframe = {frame: number; pose: Pose; easing: 'linear' | 'smooth' | 'hold'};
export type Layer = {
  key: string; parent: string | null; z: number; pivot: Point; placement: [number,number,number];
  motionPivot: Point; asset: {id:string; revision:number; path:string; sha256:string};
  layerId: string; variant: string; track: Keyframe[]; reveal: 'up' | 'down'; revealBand:[number,number];
  radialReveal?: {origin:Point; radius:number; feather:number};
};
export type Attachment = {child:string; target:string; joint:Point; anchor:Point};
export type Shot = {
  key:string; shotRef:{id:string; revision:number; key:string}; sceneRef:{id:string; revision:number; key:string};
  sourceMs:[number,number]; range:{startFrame:0; endFrame:number};
  layers:Layer[]; camera:Keyframe[]; attachments:Attachment[];
};
export const neutral: Pose = [0,0,0,1,1,1,1];
export const translation = (x:number,y:number): Matrix => [1,0,0,1,x,y];
export function multiply([a,b,c,d,e,f]:Matrix,[g,h,i,j,k,l]:Matrix):Matrix {
  return [a*g+c*h,b*g+d*h,a*i+c*j,b*i+d*j,a*k+c*l+e,b*k+d*l+f];
}
export function point([a,b,c,d,e,f]: Matrix,[x,y]:Point):Point {
  return [a*x+c*y+e,b*x+d*y+f];
}
export function transform(pose:Pose,pivot:Point):Matrix {
  const [x,y,deg,sx,sy]=pose;
  const cos=Math.cos(deg*Math.PI/180), sin=Math.sin(deg*Math.PI/180);
  return multiply(translation(x+pivot[0],y+pivot[1]),
    multiply([cos*sx,sin*sx,-sin*sy,cos*sy,0,0],translation(-pivot[0],-pivot[1])));
}

export function validateTrack(value:unknown,end:number,camera=false): asserts value is Keyframe[] {
  requireValid(Array.isArray(value) && value.length>0,'Missing keyframes');
  let prior=-1;
  for(const item of value) {
    requireValid(item && Number.isInteger(item.frame) && item.frame>prior && item.frame<end &&
      (prior>=0 || item.frame===0),'Keyframes must start at 0, be ordered, unique and within the shot');
    requireValid(['linear','smooth','hold'].includes(item.easing),'Unsupported easing');
    const p=item.pose;
    requireValid(Array.isArray(p) && p.length===7 && p.every((n:unknown)=>typeof n==='number' && Number.isFinite(n)) &&
      Math.abs(p[0])<=16000 && Math.abs(p[1])<=16000 && Math.abs(p[2])<=3600 &&
      p[3]>=.01 && p[3]<=16 && p[4]>=.01 && p[4]<=16 && p[5]>=0 && p[5]<=1 && p[6]>=0 && p[6]<=1,
    'Invalid transform pose');
    requireValid(!camera || (p[2]===0 && p[3]===p[4] && p[5]===1 && p[6]===1),'Camera requires pan and uniform zoom');
    prior=item.frame;
  }
}

export function sample(track:Keyframe[],frame:number):Pose {
  const right=track.findIndex(k=>k.frame>frame);
  if(right<0) return track[track.length-1].pose;
  if(right===0) return track[0].pose;
  const a=track[right-1], b=track[right];
  const t=(frame-a.frame)/(b.frame-a.frame);
  const u=a.easing==='smooth' ? t*t*(3-2*t) : a.easing==='hold' ? 0 : t;
  return a.pose.map((n,i)=>n+(b.pose[i]-n)*u) as Pose;
}

export function evaluate(shot:Shot,frame:number,center:Point) {
  requireValid(Number.isInteger(frame) && frame>=0 && frame<shot.range.endFrame,'Frame outside shot');
  const camera=transform(sample(shot.camera,frame),center);
  const layers=new Map(shot.layers.map(l=>[l.key,l]));
  const attachments=new Map(shot.attachments.map(a=>[a.child,a]));
  const output=new Map<string,{world:Matrix; screen:Matrix; opacity:number; reveal:number}>();
  const visiting=new Set<string>();
  function visit(key:string): {world:Matrix; screen:Matrix; opacity:number; reveal:number} {
    const existing=output.get(key);
    if(existing) return existing;
    requireValid(!visiting.has(key),'Rig dependency cycle: '+key);
    const layer=layers.get(key);
    requireValid(layer,'Unknown rig layer: '+key);
    visiting.add(key);
    const parent=layer.parent===null ? undefined : visit(layer.parent);
    const [x,y,s]=layer.placement;
    const pose=sample(layer.track,frame);
    let world=multiply(parent?.world ?? translation(0,0),multiply([s,0,0,s,x,y],transform(pose,layer.motionPivot)));
    const attach=attachments.get(key);
    if(attach) {
      const [tx,ty]=point(visit(attach.target).world,attach.joint);
      const [cx,cy]=point(world,attach.anchor);
      world=multiply(translation(tx-cx,ty-cy),world);
    }
    const value={world,screen:multiply(camera,world),opacity:(parent?.opacity ?? 1)*pose[5],reveal:pose[6]};
    output.set(key,value);
    visiting.delete(key);
    return value;
  }
  for(const layer of shot.layers) visit(layer.key);
  return output;
}
