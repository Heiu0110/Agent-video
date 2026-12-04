import {AbsoluteFill, useCurrentFrame} from 'remotion';
import {evaluate} from './engine';
import type {Shot} from './engine';

export type MotionProps={motion:{canvas:{width:number;height:number};fpsNumerator:number;fpsDenominator:number;
  evaluatedFrames:number;shots:Shot[];vectors:Record<string,string>}};
export const defaultMotion: MotionProps={motion:{canvas:{width:720,height:1280},fpsNumerator:30,fpsDenominator:1,
  evaluatedFrames:1,shots:[],vectors:{}}};

export function MotionPreview({motion}:MotionProps){
  let frame=useCurrentFrame();
  const shot=motion.shots.find(s=>{
    if(frame<s.range.endFrame) return true;
    frame-=s.range.endFrame;
    return false;
  });
  if(!shot) return <AbsoluteFill style={{backgroundColor:'#102b25'}}/>;
  return <MotionFrame motion={motion} shot={shot} frame={frame}/>;
}

export function MotionFrame({motion,shot,frame,namespace=''}:MotionProps & {shot:Shot;frame:number;namespace?:string}){
  const {width,height}=motion.canvas;
  const poses=evaluate(shot,frame,[width/2,height/2]);
  const order=(parent:string|null):Shot['layers']=>shot.layers.filter(l=>l.parent===parent).sort((a,b)=>a.z-b.z)
    .flatMap(l=>[l,...order(l.key)]);
  return <AbsoluteFill style={{backgroundColor:'#102b25'}}>
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`}>
      {order(null).map(layer=>{
        const pose=poses.get(layer.key)!;
        const [start,end]=layer.revealBand;
        const span=(end-start)*pose.reveal;
        const y=layer.reveal==='up'?end-span:start;
        const id=namespace+'reveal-'+layer.key;
        const radial=layer.radialReveal;
        const masked=pose.reveal<1 && radial;
        const svg=motion.vectors[layer.asset.path];
        // Overscan the standalone vectors so the camera can move over their authored geometry.
        const w=width*5,h=height*5;
        const markup=svg.replace(/^<svg[^>]+>/,
          `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="${-2*width} ${-2*height} ${w} ${h}">`);
        return <g key={layer.key} transform={`matrix(${pose.screen.join(' ')})`} opacity={pose.opacity}>
          {pose.reveal<1 && !radial && <clipPath id={id}><rect x={-2*width} y={y} width={w} height={span}/></clipPath>}
          {masked && <defs>
            <radialGradient id={id+'-falloff'}>
              <stop offset={Math.max(0,1-radial.feather/Math.max(1,radial.radius*pose.reveal))} stopColor="white"/>
              <stop offset={1} stopColor="white" stopOpacity={0}/>
            </radialGradient>
            <mask id={id} maskUnits="userSpaceOnUse" x={-2*width} y={-2*height} width={w} height={h}>
              <circle cx={radial.origin[0]} cy={radial.origin[1]} r={radial.radius*pose.reveal} fill={`url(#${id}-falloff)`}/>
            </mask>
          </defs>}
          <image href={'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(markup)} x={-2*width} y={-2*height}
            width={w} height={h} clipPath={pose.reveal<1 && !radial?`url(#${id})`:undefined}
            mask={masked?`url(#${id})`:undefined}/>
        </g>;
      })}
    </svg>
  </AbsoluteFill>;
}
