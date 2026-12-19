export type Range={startFrame:number;endFrame:number};
export type TopTint={color:string;opacity:number;falloff:number;frames:number};
export type Clip={id:string;shotKey:string;source:Range;timeline:Range;kind:'CLIP'|'HOLD';reason:string|null;topTint?:TopTint};
export type Gap={timeline:Range;reason:string};
export type Transition={from:string;to:string;range:Range;kind:'DISSOLVE'|'FADE_COLOR'|'SLIDE';color?:string;direction?:'LEFT'|'RIGHT'};
export type EditMap={totalFrames:number;clips:Clip[];gaps:Gap[];transitions:Transition[]};
export function ensure(condition:unknown,message:string):asserts condition {
  if(!condition) throw new Error(message);
}
export const contains=(r:Range,f:number)=>f>=r.startFrame && f<r.endFrame;
export const length=(r:Range)=>r.endFrame-r.startFrame;
export const overlaps=(a:Range,b:Range)=>a.startFrame<b.endFrame && b.startFrame<a.endFrame;
export function tintOpacity(tint:TopTint,localFrame:number):number {
  const t=Math.min(1,Math.max(0,localFrame/(tint.frames-1)));
  return tint.opacity*(1-t*t*(3-2*t));
}
export function validateRange(r:Range,max:number){
  ensure(Number.isInteger(r.startFrame)&&Number.isInteger(r.endFrame)&&r.startFrame>=0&&r.endFrame<=max&&length(r)>0,'Invalid frame range');
}
export function evaluateEdit(map:EditMap,frame:number){
  ensure(Number.isInteger(frame)&&frame>=0&&frame<map.totalFrames,'Timeline frame outside edit');
  const hits=map.clips.filter(c=>contains(c.timeline,frame));
  const mapped=(clip:Clip,opacity:number,effect?:{translatePercent?:number;color?:string;colorOpacity?:number})=>{
    const local=frame-clip.timeline.startFrame;
    const tint=clip.topTint;
    return {clipId:clip.id,shotKey:clip.shotKey,frame:clip.source.startFrame+(clip.kind==='HOLD'?0:local),opacity,
      ...(effect?{effect}:{}),
      ...(tint&&local<tint.frames?{tint:{color:tint.color,opacity:tintOpacity(tint,local),falloff:tint.falloff}}:{})};
  };
  if(hits.length===0){
    ensure(map.gaps.some(g=>contains(g.timeline,frame)),'Unintended gap at '+frame);
    return [];
  }
  if(hits.length===1) return [mapped(hits[0],1)];
  ensure(hits.length===2,'More than two clips overlap at '+frame);
  const t=map.transitions.find(t=>t.from===hits[0].id && t.to===hits[1].id && contains(t.range,frame));
  ensure(t,'Undeclared overlap at '+frame);
  const progress=(frame-t.range.startFrame+1)/(length(t.range)+1);
  if(t.kind==='SLIDE')return [mapped(hits[0],1),mapped(hits[1],1,{translatePercent:(1-progress)*(t.direction==='RIGHT'?-100:100)})];
  if(t.kind==='FADE_COLOR')return [mapped(progress<.5?hits[0]:hits[1],1,{color:t.color,colorOpacity:1-Math.abs(2*progress-1)})];
  return [mapped(hits[0],1),mapped(hits[1],progress)];
}
export function validateEditMap(map:EditMap,shotLengths:Map<string,number>) {
  ensure(Number.isInteger(map.totalFrames)&&map.totalFrames>=1&&map.totalFrames<=18000,'Invalid total frame count');
  const ids=new Map(map.clips.map(c=>[c.id,c]));
  ensure(ids.size===map.clips.length&&ids.size>0,'Missing or duplicate clip ID');
  for(const [i,c] of map.clips.entries()){
    const max=shotLengths.get(c.shotKey);
    ensure(max!==undefined,'Unknown shot ref');
    validateRange(c.source,max);validateRange(c.timeline,map.totalFrames);
    ensure(c.kind==='HOLD' ? length(c.source)===1 && c.reason?.trim() :
      c.kind==='CLIP' && length(c.source)===length(c.timeline),'Invalid clip duration or hold');
    if(c.topTint){
      const t=c.topTint;
      ensure(c.kind==='CLIP'&&/^#[0-9a-f]{6}$/i.test(t.color)&&Number.isInteger(t.frames)&&t.frames>=2&&
        t.frames<=length(c.timeline)&&t.opacity>=0&&t.opacity<=.75&&t.falloff>0&&t.falloff<=1,'Invalid editorial top tint');
    }
    ensure(i===0||map.clips[i-1].timeline.startFrame<=c.timeline.startFrame,'Clips must be ordered');
  }
  const pairs=new Set<string>();
  for(const t of map.transitions){
    const a=ids.get(t.from),b=ids.get(t.to);
    ensure(a&&b&&a.kind==='CLIP'&&b.kind==='CLIP'&&map.clips.indexOf(b)===map.clips.indexOf(a)+1&&
      (t.kind==='DISSOLVE'||t.kind==='FADE_COLOR'&&typeof t.color==='string'&&/^#[\da-f]{6}$/iu.test(t.color)||
       t.kind==='SLIDE'&&(t.direction==='LEFT'||t.direction==='RIGHT')),'Invalid transition refs or parameters');
    ensure(!pairs.has(a.id),'Duplicate transition');pairs.add(a.id);
    validateRange(t.range,map.totalFrames);
    ensure(t.range.startFrame===b.timeline.startFrame&&t.range.endFrame===a.timeline.endFrame&&
      t.range.startFrame>a.timeline.startFrame&&t.range.endFrame<b.timeline.endFrame,'Transition must match the exact overlap');
  }
  for(const [i,g] of map.gaps.entries()){
    validateRange(g.timeline,map.totalFrames);
    ensure(g.reason.trim()&&!map.clips.some(c=>overlaps(g.timeline,c.timeline))&&
      !map.gaps.slice(0,i).some(h=>overlaps(g.timeline,h.timeline)),'Invalid intentional gap');
  }
  for(let frame=0;frame<map.totalFrames;frame++) evaluateEdit(map,frame);
}
