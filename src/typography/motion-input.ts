import {object,requireValid,string} from '../skills/s01/input.ts';
import type {Caption} from '../skills/s06/captions.ts';
import {directions,easings,motionPresets} from '../skills/s04/educational-motion.ts';
import type {Motion,MotionPreset} from '../skills/s04/educational-motion.ts';
import type {Range,TextLine} from './layout.ts';

export type MotionContext={captions:Caption[]; measured?:readonly unknown[]; cuts?:readonly number[]; fps?:number};
type ApprovedDirection=ReturnType<typeof object>;

export function resolveMotion(value:unknown,range:Range,lines:TextLine[],ctx:MotionContext,direction:ApprovedDirection):Motion|undefined {
  if(value===undefined)return undefined;
  requireValid(!lines.some(l=>l.role==='CAPTION'),'Approved caption display remains static; animate a separate educational cue');
  const row=object(value,'Educational motion');
  const preset=string(row.preset,'Motion preset') as MotionPreset;
  requireValid(Object.hasOwn(motionPresets,preset),'Unknown educational motion preset');
  const config=motionPresets[preset];
  const duration=row.duration??config.duration,delay=row.delay??0,intensity=row.intensity??.6;
  const easing=row.easing??config.easing,movement=row.direction??'UP',line=row.line;
  requireValid(typeof duration==='number'&&Number.isInteger(duration)&&duration>=2&&duration<=90&&
    typeof delay==='number'&&Number.isInteger(delay)&&delay>=0&&delay<=120&&
    typeof intensity==='number'&&Number.isFinite(intensity)&&intensity>=0&&intensity<=1&&
    easings.some(e=>e===easing)&&directions.some(d=>d===movement)&&
    (line===undefined||typeof line==='number'&&Number.isInteger(line)&&line>=0&&line<lines.length),'Invalid motion settings');
  let anchor=preset==='EXIT'?range.endFrame-duration-delay:range.startFrame;
  let source='CUE_FRAME';
  let pauseLimit:number|undefined;
  if(row.event!==undefined){
    const event=object(row.event,'Motion timing event'),kind=string(event.kind,'Event kind');
    const verified=(id:unknown,revision:unknown)=>{
      const caption=ctx.captions.find(c=>c.segmentId===id&&c.segmentRevision===revision);
      const record=ctx.measured?.map(v=>object(v,'Measured voice segment')).find(v=>v.segmentId===id&&v.segmentRevision===revision);
      requireValid(caption&&record?.mode==='MEASURED'&&record.unit==='SEGMENT'&&
        object(record.timeline,'Measured voice timeline').startFrame===caption.startFrame&&
        record.durationFrames===caption.endFrame-caption.startFrame,'Motion event needs exact measured S06 segment and revision');
      return caption;
    };
    if(kind==='VOICE_START'||kind==='VOICE_END'||kind==='SPEAKER_CHANGE'||kind==='APPROVED_PAUSE'){
      const a=verified(event.segmentId,event.segmentRevision);
      anchor=kind==='VOICE_END'||kind==='APPROVED_PAUSE'?a.endFrame:a.startFrame;
      if(kind==='SPEAKER_CHANGE'||kind==='APPROVED_PAUSE'){
        const other=verified(event.otherSegmentId,event.otherSegmentRevision);
        const ordered=[...ctx.captions].sort((x,y)=>x.startFrame-y.startFrame);
        if(kind==='SPEAKER_CHANGE'){
          const speakers=object(direction.speakers,'Approved speaker assignments');
          const current=Object.hasOwn(speakers,a.segmentId)?speakers[a.segmentId]:null;
          const previous=Object.hasOwn(speakers,other.segmentId)?speakers[other.segmentId]:null;
          requireValid(ordered[ordered.indexOf(a)-1]===other&&typeof current==='string'&&current.trim()&&
            typeof previous==='string'&&previous.trim()&&current!==previous,'Speaker change needs adjacent measured segments and approved speaker IDs');
        }else{
          requireValid(ordered[ordered.indexOf(a)+1]===other&&other.startFrame>a.endFrame&&
            typeof event.approvedPauseRef==='string'&&event.approvedPauseRef.trim(),'Approved pause needs adjacent measured segments, a real gap and provenance');
          pauseLimit=other.startFrame;
        }
      }
      source=kind+':'+a.segmentId+'@'+a.segmentRevision;
    }else if(kind==='SCENE_TRANSITION'||kind==='EDUCATIONAL_REVEAL'){
      requireValid(typeof event.frame==='number'&&Number.isInteger(event.frame),'Motion event needs an exact frame');
      requireValid(kind==='SCENE_TRANSITION'?ctx.cuts?.includes(event.frame):
        typeof event.revealRef==='string'&&event.revealRef.trim(),'Missing S05 cut or approved reveal reference');
      anchor=event.frame;
      source=kind+':'+anchor;
    }else requireValid(false,'Unsupported timing event; word-level timing requires verified alignment');
  }
  const startFrame=anchor+delay,endFrame=startFrame+duration;
  const readable=Math.ceil((ctx.fps??30)*Math.max(.55,Math.min(2.4,lines.reduce((sum,l)=>sum+l.text.length,0)/34)));
  requireValid(startFrame>=range.startFrame&&endFrame<=range.endFrame&&(!pauseLimit||endFrame<=pauseLimit),'Motion event or duration crosses its cue or pause');
  requireValid((preset==='EXIT'?startFrame-range.startFrame:range.endFrame-endFrame)>=readable,'Insufficient readable hold for animated content');
  return {preset,startFrame,endFrame,duration,delay,intensity,easing:easing as Motion['easing'],
    direction:movement as Motion['direction'],source,...(typeof line==='number'?{line}:{})};
}
