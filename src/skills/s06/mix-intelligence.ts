import {writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {object,requireValid} from '../s01/input.ts';
import {dbGain,encodeWav,rate,stats} from './dsp.ts';
import {inspectMaster} from './media.ts';
import type {Genre} from '../s05/intelligence.ts';

export const mixProfiles={
  VOCABULARY:{voiceLufs:-18,duckDb:11},GRAMMAR:{voiceLufs:-17,duckDb:12},CONVERSATION:{voiceLufs:-18,duckDb:10},
  QUIZ:{voiceLufs:-18,duckDb:13},KNOWLEDGE_SHORT:{voiceLufs:-17,duckDb:10},NEWS:{voiceLufs:-19,duckDb:12},
  FAIRY_TALE:{voiceLufs:-21,duckDb:8},STORYTELLING:{voiceLufs:-20,duckDb:9},
} satisfies Record<Genre,{voiceLufs:number;duckDb:number}>;
export function mixingPolicy(value:unknown){
  if(value===undefined)return undefined;
  const input=object(value,'Mix intelligence policy'),genre=input.genre as Genre;
  requireValid(typeof genre==='string'&&Object.hasOwn(mixProfiles,genre),'Unknown mix genre');
  requireValid(input.platform==='MOBILE'||input.platform==='GENERAL','Unknown mix platform');
  const platform=input.platform;
  const target=input.voiceLufs??mixProfiles[genre].voiceLufs+(platform==='MOBILE'?1:0);
  const ceiling=input.ceilingDbTP??-2;
  const bounded=(x:unknown,min:number,max:number)=>{
    requireValid(typeof x==='number'&&Number.isFinite(x)&&x>=min&&x<=max,'Audio policy value outside supported range');
    return x;
  };
  return {version:'R10.7-1',genre,platform,voiceLufs:bounded(target,-30,-14),ceilingDbTP:bounded(ceiling,-8,-1),
    duckDb:bounded(input.duckDb??mixProfiles[genre].duckDb,0,24),attackSamples:Math.round(rate*bounded(input.attackMs??100,30,500)/1000),
    releaseSamples:Math.round(rate*bounded(input.releaseMs??260,40,900)/1000)};
}
export type MixPolicy=NonNullable<ReturnType<typeof mixingPolicy>>;
export function balanceGain(lufs:number,truePeak:number,policy:MixPolicy){
  requireValid(Number.isFinite(lufs)&&Number.isFinite(truePeak),'Measured voice loudness/true peak required');
  const wanted=Math.min(12,Math.max(-18,policy.voiceLufs-lufs));
  const gainDb=Math.min(wanted,policy.ceilingDbTP-truePeak-.8);
  return {gainDb,predictedLufs:lufs+gainDb,peakLimited:gainDb<wanted};
}
export function balanceVoice(samples:Float32Array,policy:MixPolicy,temp:string,index:number,trimDb=0){
  const measure=(name:string,data:Float32Array)=>{
    const file=join(temp,'voice-analysis-'+index+'-'+name+'.wav');
    writeFileSync(file,encodeWav(data),{flag:'wx'});
    const m=inspectMaster(file,data.length/2);
    requireValid(m.integratedLufs!==null&&m.truePeakDbTP!==null,'Measurable voice signal required');
    return {integratedLufs:m.integratedLufs,truePeakDbTP:m.truePeakDbTP};
  };
  const before=measure('before',samples);
  const gain=balanceGain(before.integratedLufs+trimDb,before.truePeakDbTP+trimDb,policy);
  const gainDb=gain.gainDb+trimDb;
  const after=measure('after',samples.map(v=>v*dbGain(gainDb)));
  requireValid(after.truePeakDbTP<=policy.ceilingDbTP+.05,'Voice true peak exceeds approved ceiling');
  return {before,after,gainDb,peakLimited:gain.peakLimited,sampleFrames:samples.length/2,listening:'NOT_RUN'};
}
export function checkVoiceWindows(windows:readonly {start:number;end:number}[]){
  const ordered=[...windows].sort((a,b)=>a.start-b.start);
  requireValid(ordered.every((w,i)=>Number.isSafeInteger(w.start)&&Number.isSafeInteger(w.end)&&w.end>w.start&&
    (!i||ordered[i-1].end<=w.start)),'Overlapping measured voice windows');
}
export function maskingLevel(voice:Float32Array,bed:Float32Array,windows:readonly {start:number;end:number}[]){
  let speech=0,other=0;
  for(const {start,end} of windows)for(let i=start*2;i<end*2;i++){
    speech+=voice[i]**2;
    other+=bed[i]**2;
  }
  return {voiceOverBedDb:speech&&other?10*Math.log10(speech/other):null,perceptualMasking:'NOT_RUN',bedPeakDbFS:stats(bed).peakDbFS};
}

export function soundDirection(purpose:'HOOK'|'EXPLANATION'|'QUIZ'|'RECAP'|'OUTRO',hasVoice:boolean,approved:readonly ('MUSIC'|'SFX'|'AMBIENCE')[]){
  const permitted=(role:typeof approved[number])=>approved.includes(role);
  return {music:purpose!=='EXPLANATION'&&purpose!=='QUIZ'&&permitted('MUSIC')?(hasVoice?'DUCK':'PLAY'):'NONE',
    ambience:permitted('AMBIENCE')&&purpose!=='QUIZ'?'BED':'NONE',
    sfx:permitted('SFX')&&(purpose==='QUIZ'||purpose==='HOOK')?'APPROVED_EVENT_ONLY':'NONE'};
}
