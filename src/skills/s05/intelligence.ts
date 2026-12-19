import {ensure,validateEditMap} from './engine.ts';
import type {EditMap,Range} from './engine.ts';

export const editorialProfiles={
  VOCABULARY:{readingRate:12,breath:.36,minimum:1.8,density:'LOW',boundary:'MATCH_CUT',bed:'SELECTIVE'},
  GRAMMAR:{readingRate:11,breath:.45,minimum:2.4,density:'LOW',boundary:'HARD_CUT',bed:'NONE'},
  CONVERSATION:{readingRate:16,breath:.22,minimum:1.1,density:'MEDIUM',boundary:'MOTION_CONTINUITY',bed:'AMBIENCE'},
  QUIZ:{readingRate:11,breath:.8,minimum:2.8,density:'LOW',boundary:'HARD_CUT',bed:'NONE'},
  KNOWLEDGE_SHORT:{readingRate:17,breath:.18,minimum:1.2,density:'MEDIUM',boundary:'MATCH_CUT',bed:'SELECTIVE'},
  NEWS:{readingRate:15,breath:.24,minimum:1.5,density:'MEDIUM',boundary:'HARD_CUT',bed:'NONE'},
  FAIRY_TALE:{readingRate:13,breath:.5,minimum:2.4,density:'LOW',boundary:'CROSSFADE',bed:'AMBIENCE'},
  STORYTELLING:{readingRate:14,breath:.38,minimum:1.8,density:'LOW',boundary:'CROSSFADE',bed:'SELECTIVE'},
} as const;
export type Genre=keyof typeof editorialProfiles;
export const transitionRegistry={
  HARD_CUT:'CUT',MATCH_CUT:'EVIDENCE_ONLY',MOTION_CONTINUITY:'EVIDENCE_ONLY',
  CROSSFADE:'RENDER',FADE_COLOR:'RENDER',SLIDE:'RENDER',J_CUT:'BLOCKED_BY_VOICE_SHOT_CONTRACT',
  L_CUT:'BLOCKED_BY_VOICE_SHOT_CONTRACT',
} as const;

type Scene={id:string;purpose:'HOOK'|'DEVELOPMENT'|'EXPLANATION'|'RECAP'|'OUTRO';text:string;voiceSamples:number;
  pauseFrames:number;pauseReason?:string;availableFrames:number;visualEvidence?:string};

export function planPacing(genre:Genre,scenes:readonly Scene[],fps:number){
  const profile=editorialProfiles[genre];
  ensure(profile&&Number.isFinite(fps)&&fps>0&&scenes.length>0,'Invalid editorial profile, scenes or timebase');
  return scenes.map(scene=>{
    ensure(['HOOK','DEVELOPMENT','EXPLANATION','RECAP','OUTRO'].includes(scene.purpose)&&
      Number.isSafeInteger(scene.voiceSamples)&&scene.voiceSamples>=0&&Number.isSafeInteger(scene.availableFrames)&&scene.availableFrames>0&&
      Number.isSafeInteger(scene.pauseFrames)&&scene.pauseFrames>=0&&(!scene.pauseFrames||scene.pauseReason?.trim()),'Invalid measured scene or intentional pause');
    const voiceFrames=Math.ceil(scene.voiceSamples*fps/48000);
    const readingFrames=Math.ceil([...scene.text.normalize('NFC')].length/profile.readingRate*fps);
    const emphasis=scene.purpose==='EXPLANATION'||scene.purpose==='RECAP'?.25:0;
    const requiredFrames=Math.max(voiceFrames,readingFrames,Math.ceil((profile.minimum+emphasis)*fps))+
      scene.pauseFrames+Math.ceil(profile.breath*fps);
    return {id:scene.id,purpose:scene.purpose,voiceFrames,readingFrames,requiredFrames,
      availableFrames:scene.availableFrames,needsRevision:requiredFrames>scene.availableFrames,
      editorialHoldFrames:Math.max(0,requiredFrames-voiceFrames),pauseReason:scene.pauseReason??null,
      density:profile.density,boundary:scene.visualEvidence?.trim()?profile.boundary:'HARD_CUT',bed:profile.bed};
  });
}

export function auditEdit(map:EditMap,shotFrames:Map<string,number>,windows:readonly {id:string;range:Range;requiredFrames:number}[]){
  validateEditMap(map,shotFrames);
  return {intentionalGaps:map.gaps,overlaps:map.transitions,readability:windows.map(w=>{
    ensure(Number.isInteger(w.range.startFrame)&&Number.isInteger(w.range.endFrame)&&w.range.startFrame>=0&&
      w.range.endFrame<=map.totalFrames&&w.range.endFrame>w.range.startFrame&&Number.isInteger(w.requiredFrames)&&w.requiredFrames>=0,'Invalid reading window');
    const frames=w.range.endFrame-w.range.startFrame;
    return {id:w.id,availableFrames:frames,requiredFrames:w.requiredFrames,status:frames>=w.requiredFrames?'PASS':'REVIEW_REQUIRED'};
  })};
}
