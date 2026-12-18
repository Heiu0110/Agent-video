import type {Component} from '../../typography/education.ts';

export const motionPresets = {
  FADE:{channel:'opacity',easing:'OUT',duration:10}, SLIDE:{channel:'offset',easing:'OUT',duration:12},
  SCALE:{channel:'scale',easing:'SMOOTH',duration:12}, POP:{channel:'scale',easing:'OUT',duration:10},
  SPRING:{channel:'scale',easing:'SPRING',duration:16}, BOUNCE:{channel:'offset',easing:'BOUNCE',duration:16},
  STAGGER:{channel:'rows',easing:'OUT',duration:12}, SEQUENTIAL:{channel:'rows',easing:'LINEAR',duration:14},
  MASK_REVEAL:{channel:'mask',easing:'OUT',duration:12}, KEYWORD:{channel:'emphasis',easing:'SMOOTH',duration:12},
  UNDERLINE:{channel:'underline',easing:'OUT',duration:12}, STRIKETHROUGH:{channel:'strike',easing:'OUT',duration:12},
  FEEDBACK:{channel:'feedback',easing:'SMOOTH',duration:12}, ICON_MOVE:{channel:'icon',easing:'SMOOTH',duration:16},
  ENTRANCE:{channel:'offset',easing:'OUT',duration:12}, EXIT:{channel:'opacity',easing:'SMOOTH',duration:8},
  PROGRESS:{channel:'progress',easing:'SMOOTH',duration:20},
} as const;
export const easings=['LINEAR','OUT','SMOOTH','SPRING','BOUNCE'] as const;
export const directions=['UP','DOWN','LEFT','RIGHT'] as const;
export type MotionPreset=keyof typeof motionPresets;
export type MotionSpec={preset:MotionPreset;duration:number;delay:number;easing:typeof easings[number];
  direction:typeof directions[number];intensity:number;line?:number};
export type Motion=MotionSpec&{startFrame:number;endFrame:number;source:string};

export const teachingMotion:Record<Component,MotionPreset>={
  DIALOGUE_BUBBLE:'SLIDE',VOCABULARY_CARD:'STAGGER',PRONUNCIATION_CARD:'SEQUENTIAL',
  TRANSLATION_CARD:'FADE',GRAMMAR_FORMULA:'UNDERLINE',CORRECT_INCORRECT:'FEEDBACK',
  KEYWORD_HIGHLIGHT:'KEYWORD',EXAMPLE_SENTENCE:'MASK_REVEAL',SUMMARY_LIST:'SEQUENTIAL',
  QUIZ_CARD:'STAGGER',LESSON_PROGRESS:'PROGRESS',SECTION_TITLE:'ENTRANCE',OUTRO_CTA:'EXIT',
};

const clamp=(value:number,low=0,high=1)=>Math.min(high,Math.max(low,value));
export function sampleMotion(motion:Motion,frame:number,line:number,lineCount:number){
  const t=clamp((frame-motion.startFrame)/Math.max(1,motion.endFrame-motion.startFrame-1));
  const channel=motionPresets[motion.preset].channel;
  const local=channel==='rows'?clamp((t-.55*line/Math.max(1,lineCount-1))/.45):t;
  let phase=local;
  if(motion.easing==='OUT')phase=1-(1-local)**3;
  if(motion.easing==='SMOOTH')phase=local*local*(3-2*local);
  if(motion.easing==='SPRING')phase=1-(1-local)**2*Math.cos(local*3*Math.PI);
  if(motion.easing==='BOUNCE')phase=1-(1-local)**2*Math.abs(Math.cos(local*2.5*Math.PI));
  const strength=motion.intensity;
  const offset=channel==='offset'?(1-phase)*strength:0;
  const emphasis=channel==='emphasis'||channel==='feedback'?Math.sin(Math.PI*local)*strength:0;
  const scale=channel==='scale'?1-clamp((1-phase)*strength,-.12,1)*.12:1;
  const opacity=channel==='opacity'?
    (motion.preset==='EXIT'?1-.24*clamp(phase)*strength:1-.24*(1-clamp(phase))*strength):
    channel==='rows'&&line>0?.72+.28*clamp(phase):1;
  return {channel,phase:clamp(phase),opacity,scale,emphasis,
    x:motion.direction==='LEFT'?-offset:motion.direction==='RIGHT'?offset:0,
    y:motion.direction==='UP'?-offset:motion.direction==='DOWN'?offset:0};
}
