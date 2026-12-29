import {object,requireValid} from '../s01/input.ts';
import type {Json} from '../../orchestrator/runtime.ts';
import {rate} from './dsp.ts';
import {conservativePronunciationSelection} from './pronunciation-review.ts';

export const speechIntents=['HOOK','EXPLANATION','VOCABULARY','QUESTION','QUIZ_REVEAL','DIALOGUE',
  'STORYTELLING','SUSPENSE','CLIMAX','SUMMARY','OUTRO'] as const;
type Intent=typeof speechIntents[number];
type CastingVoice={id:string;language:string;provider:'omnivoice'|'vieneu'|'kokoro'};
type Context={genre:string;audience:string;usage:'RESEARCH'|'NONCOMMERCIAL'|'COMMERCIAL'};
export const voiceLicenseEligibility={
  omnivoice:{research:'NONCOMMERCIAL_ONLY',noncommercial:'ELIGIBLE',commercial:'BLOCKED'},
  vieneu:{research:'ELIGIBLE',noncommercial:'ELIGIBLE',commercial:'VOICE_RIGHTS_UNVERIFIED'},
  kokoro:{research:'ELIGIBLE',noncommercial:'ELIGIBLE',commercial:'VOICE_RIGHTS_UNVERIFIED'},
};
export function voiceDirectorContext(value:Json,usage:Json|undefined):Context|null{
  if(value===undefined)return null;
  const input=object(value,'Voice Director context');
  requireValid(Object.keys(input).every(k=>k==='genre'||k==='audience')&&
    typeof input.genre==='string'&&input.genre.length>0&&input.genre.length<=80&&
    typeof input.audience==='string'&&input.audience.length>0&&input.audience.length<=80,
  'Voice Director requires bounded genre and audience');
  requireValid(usage==='RESEARCH'||usage==='NONCOMMERCIAL'||usage==='COMMERCIAL','Voice Director requires explicit usage');
  return {genre:input.genre.toLowerCase(),audience:input.audience.toLowerCase(),usage};
}
function eligible(voice:CastingVoice,context:Context){
  const status=voiceLicenseEligibility[voice.provider];
  return context.usage==='COMMERCIAL' ? String(status.commercial)==='ELIGIBLE' :
    context.usage==='NONCOMMERCIAL' ? status.noncommercial==='ELIGIBLE' : status.research==='ELIGIBLE';
}
const education=/education|grammar|vocab|quiz|knowledge/i;
const story=/story|fairy|folk|tale|explainer/i;
const learner=/beginner|child|young|learner/i;
export function planVoiceTurn<V extends CastingVoice>(context:Context,entry:Record<string,Json>,text:string,language:string,
  voices:readonly V[],selected:V|null|undefined,existing:V|undefined,used:ReadonlySet<string>){
  const role=entry.speakerRole??'unspecified';
  requireValid(typeof role==='string'&&role.length<=80,'Invalid speaker role');
  const intent=entry.speechIntent??(/[?？]\s*$/u.test(text)?'QUESTION':role==='character'?'DIALOGUE':
    story.test(context.genre)?'STORYTELLING':'EXPLANATION');
  requireValid(speechIntents.some(x=>x===intent),'Unsupported speech intent');
  const semantic=intent as Intent;
  const eligibleVoices=voices.filter(v=>v.language===language&&eligible(v,context));
  const pinned=existing??selected;
  requireValid(!pinned||eligibleVoices.some(v=>v.id===pinned.id),'Selected voice is ineligible for requested use');
  const allowCustom=language==='vi-VN'&&(role==='teacher'||role==='narrator'||entry.codeSwitch===true);
  const pool=eligibleVoices.filter(v=>v.provider!=='omnivoice'||allowCustom);
  const contextual=allowCustom&&(role==='narrator'&&story.test(context.genre)||['STORYTELLING','SUSPENSE','CLIMAX'].includes(semantic))
    ?'CUSTOM_VN_F02':allowCustom&&(role==='teacher'&&education.test(context.genre)||entry.codeSwitch===true)?'CUSTOM_VN_F01':null;
  const fresh=pool.filter(v=>!used.has(v.id));
  const preferred=pool.find(v=>v.id===contextual);
  const voice=pinned??(preferred&&!used.has(preferred.id)?preferred:undefined)??fresh[0]??preferred??pool[0];
  requireValid(voice!==undefined,'No voice has verified eligibility for this language and use');
  const rationale=selected?'OWNER_OVERRIDE':existing?'SPEAKER_CONTINUITY':voice.id===contextual?'GENRE_ROLE_INTENT_MATCH':'ELIGIBLE_LOCALE_AND_CAST_DISTINCTION';
  const question=semantic==='QUESTION'||/[?？]\s*$/u.test(text);
  const pause=entry.thinkingPauseMs;
  requireValid(pause===undefined||semantic==='QUESTION'&&typeof pause==='number'&&Number.isSafeInteger(pause)&&pause>=0&&pause<=15000,
    'Thinking pause requires a bounded question cue');
  const complexity=(text.match(/\S+/gu)?.length??0)>28;
  const pace=voice.provider==='kokoro'?(learner.test(context.audience)?.92:complexity?.96:1):1;
  const defaultPause=typeof pause==='number'?pause:semantic==='SUSPENSE'?630:question?450:
    semantic==='DIALOGUE'?220:semantic==='EXPLANATION'?400:complexity?520:280;
  const keywords=entry.emphasisTerms??[];
  requireValid(Array.isArray(keywords)&&keywords.length<=8&&keywords.every(k=>typeof k==='string'&&k.length>0&&text.includes(k)),
    'Emphasis terms must be exact text from this turn');
  const tone=entry.tone??(semantic==='SUSPENSE'?'restrained':semantic==='STORYTELLING'?'warm':'neutral');
  const emotion=entry.emotion??'neutral';
  requireValid(typeof tone==='string'&&typeof emotion==='string'&&tone.length<=80&&emotion.length<=80,'Invalid speech direction');
  const unsupportedControls=[
    ...(tone!=='neutral'||emotion!=='neutral'?['EXPLICIT_EMOTION_OR_TONE']:[]),
    ...(keywords.length?['EXPLICIT_KEYWORD_EMPHASIS']:[]),
    ...(question?['EXPLICIT_INTONATION']:[]),
    ...(voice.provider!=='kokoro'&&entry.speakingPace!==undefined&&entry.speakingPace!==1?['REQUESTED_PACE']:[]),
  ];
  return {voice,pace,pauseMs:defaultPause,direction:{version:'VOICE_DIRECTOR_V1',rationale,
    role,intent:semantic,tone,emotion,energy:['HOOK','CLIMAX','QUIZ_REVEAL'].includes(semantic)?'LIVELY':'MODERATE',
    emphasisTerms:keywords,readingComplexity:complexity?'HIGH':'STANDARD',question,
    bilingual:entry.codeSwitch===true,genre:context.genre,audience:context.audience,usage:context.usage,
    pronunciation:entry.pronunciation===undefined?'BACKEND_DEFAULT':'EXPLICIT_BOUNDED_POLICY',
    supportedDelivery:voice.provider==='kokoro'?'PACE_AND_TIMELINE_PAUSE':'NATURAL_PACE_AND_TIMELINE_PAUSE',
    requestedPace:entry.speakingPace??null,unsupportedControls}};
}
type TurnQa={technical:string;peakDbFS:number|null;sampleFrames:number;clippedSampleFrames:number;
  interiorSilence:{startSample:number;endSample:number}[]};
export function detectVoiceIssues(qa:TurnQa,boundaries?:{startDbFS:number;endDbFS:number}){
  const findings:string[]=[];
  if(!qa.sampleFrames||qa.peakDbFS===null)findings.push('MISSING_OR_SILENT');
  if(qa.clippedSampleFrames)findings.push('CLIPPING');
  if(qa.technical!=='PASS')findings.push('TECHNICAL_QA_FAILED');
  if(qa.interiorSilence.some(s=>s.endSample-s.startSample>=rate))findings.push('LONG_INTERIOR_SILENCE_CANDIDATE');
  if(boundaries&&Math.max(boundaries.startDbFS,boundaries.endDbFS)>-35)findings.push('ACTIVE_BOUNDARY_CANDIDATE');
  return {findings,status:findings.length?'HUMAN_REVIEW_REQUIRED':'NO_TECHNICAL_FLAG',
    intelligibility:'NOT_EVALUATED',truncation:'NOT_EVALUATED',pronunciation:'NOT_EVALUATED'};
}
export function compareVoiceRecovery(input:Parameters<typeof conservativePronunciationSelection>[0],
  issue:'PRONUNCIATION'|'TECHNICAL'|'PERCEPTUAL',actionableCorrection:boolean){
  const decision=conservativePronunciationSelection(input);
  return {...decision,retryEligible:actionableCorrection&&issue!=='PERCEPTUAL'&&input.attempts<2,
    mayReplaceAutomatically:false,automaticRetryLimit:2};
}
