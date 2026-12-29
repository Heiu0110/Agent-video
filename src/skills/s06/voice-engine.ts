import {canonical} from '../../orchestrator/runtime.ts';
import {list, object, requireValid, sha256, string} from '../s01/input.ts';
import {decodeWav, rate, stats} from './dsp.ts';
import {narrationExcerpts} from './narration.ts';
import type {Doc} from './input.ts';
import type {Json} from '../../orchestrator/runtime.ts';

import {planPronunciation} from './pronunciation.ts';
import {planVoiceTurn,voiceDirectorContext} from './voice-director.ts';
import {customVoices} from './custom-voice.ts';

export const voices = [
  {id:'VN_F01', preset:'Ngọc Linh', language:'vi-VN', provider:'vieneu', casting:'B02_APPROVED'},
  {id:'VN_M01', preset:'Xuân Vĩnh', language:'vi-VN', provider:'vieneu', casting:'B02_APPROVED'},
  {id:'EN_US_F01', preset:'af_heart', language:'en-US', provider:'kokoro', casting:'CANDIDATE'},
  {id:'EN_US_M01', preset:'am_michael', language:'en-US', provider:'kokoro', casting:'CANDIDATE'},
  {id:'EN_GB_F01', preset:'bf_emma', language:'en-GB', provider:'kokoro', casting:'CANDIDATE'},
  {id:'EN_GB_M01', preset:'bm_george', language:'en-GB', provider:'kokoro', casting:'CANDIDATE'},
  {id:'VN_F02', preset:'Ngọc Huyền', language:'vi-VN', provider:'vieneu', casting:'B03_V2_APPROVED'},
  ...customVoices,
] as const;

export const deliveryProfiles = {
  neutral:{englishPace:1,pauseAfterMs:0},
  'english-education':{englishPace:.9,pauseAfterMs:2000},
  'bilingual-education':{englishPace:.92,pauseAfterMs:1400},
  storytelling:{englishPace:.95,pauseAfterMs:700},
  'fairy-tale':{englishPace:.93,pauseAfterMs:850},
  folklore:{englishPace:.95,pauseAfterMs:800},
  'news-explainer':{englishPace:1.05,pauseAfterMs:300},
  conversation:{englishPace:1,pauseAfterMs:250},
} as const;

export function castVoicePlan(value:Json, approved?:Doc){
  const plan=object(value,'SPP voicePlan');
  const context=voiceDirectorContext(plan.director,plan.usage);
  const assigned=new Map<string,typeof voices[number]>();
  const ids=new Set<string>();
  const customOwners=new Map<string,string>();
  const spans=new Map<string,{text:string;ranges:{start:number;end:number}[]}>();
  let previousId:string|undefined;
  const rows=list(plan.segments,'Voice segments');
  const cast=rows.map(row=>{
    const entry=object(row,'Voice segment');
    const id=string(entry.segmentId,'Segment ID'), sceneId=string(entry.sceneId,'Scene ID');
    const speakerId=string(entry.speakerId,'Speaker ID'), text=string(entry.exactSpokenText,'Exact spoken text');
    requireValid(text.trim()===text&&/\S/u.test(text),'Duplicate segment ID or invalid spoken text');
    const range=entry.spokenSpan===undefined?null:object(entry.spokenSpan,'Approved synthesis span');
    requireValid(!ids.has(id)||range&&spans.has(id)&&previousId===id,'Duplicate segment ID or unordered synthesis spans');
    ids.add(id);
    previousId=id;
    let spokenSpan:{start:number;end:number}|undefined;
    if(approved){
      const matches=list(approved.segments,'Approved segments').map(x=>object(x,'Source segment'))
        .filter(x=>x.id===id&&x.revision===entry.segmentRevision);
      requireValid(matches.length===1,'Exact spoken text must match approved S01 segment and revision: '+id);
      const excerpts=narrationExcerpts(approved,matches[0]);
      if(range){
        const {start,end}=range;
        requireValid(Object.keys(range).length===2&&typeof start==='number'&&Number.isSafeInteger(start)&&start>=0&&
          typeof end==='number'&&Number.isSafeInteger(end)&&end>start&&excerpts.length===1&&end<=excerpts[0].length&&
          excerpts[0].slice(start,end)===text&&/[\p{L}\p{N}]/u.test(text),'Invalid approved synthesis span');
        const source=spans.get(id)??{text:excerpts[0],ranges:[]};
        requireValid(source.ranges.every(prior=>prior.end<=start),'Overlapping or reordered synthesis spans');
        source.ranges.push({start,end});spans.set(id,source);spokenSpan={start,end};
      }else requireValid(excerpts.includes(text),
        'Exact spoken text must match approved S01 segment and revision: '+id);
    }else requireValid(!range,'Synthesis spans require an approved source');
    const selected=entry.voicePreference==null?null:voices.find(v=>v.id===entry.voicePreference);
    const requestedLocale=string(entry.language??plan.language??selected?.language??'en','Language').toLowerCase();
    const locale=requestedLocale==='en'&&selected?.language.startsWith('en-')?selected.language.toLowerCase():requestedLocale;
    const language=({'en':'en-US','en-us':'en-US','en-gb':'en-GB','vi':'vi-VN','vi-vn':'vi-VN'} as Record<string,string>)[locale];
    requireValid(['vi-VN','en-US','en-GB'].includes(language)&&(context||entry.codeSwitch!==true||selected?.provider==='omnivoice'),
      'Use separate approved monolingual segments or imported narration for mixed speech');
    requireValid(!language.startsWith('en-')||!/[ăâđêôơưàáảãạằắẳẵặầấẩẫậèéẻẽẹềếểễệìíỉĩịòóỏõọồốổỗộờớởỡợùúủũụừứửữựỳýỷỹỵ]/iu.test(text),
      'Possible language mismatch; confirm approved segment language');
    const key=JSON.stringify([speakerId,language]);
    const existing=assigned.get(key);
    requireValid(entry.voicePreference==null||selected?.language===language,'Voice preference does not match language');
    requireValid(!existing||!selected||existing.id===selected.id,'Conflicting casting for speaker and language');
    const candidates=voices.filter(v=>v.language===language&&v.provider!=='omnivoice');
    const used=new Set([...assigned.values()].map(v=>v.id));
    const directed=context?planVoiceTurn(context,entry,text,language,voices,selected,existing,used):null;
    const voice=directed?.voice??existing??selected??candidates.find(v=>!used.has(v.id))??candidates[0];
    requireValid(entry.codeSwitch!==true||voice.provider==='omnivoice','Mixed speech requires a whole-turn bilingual voice');
    if(voice.provider==='omnivoice'){
      requireValid(plan.usage==='NONCOMMERCIAL','Custom voice requires an explicit NONCOMMERCIAL usage scope');
      requireValid(!range,'Custom speaker requires a complete bilingual turn');
      requireValid([...assigned.entries()].every(([k,v])=>JSON.parse(k)[0]!==speakerId||v.id===voice.id),
        'Custom speaker must keep the same voice across languages');
      customOwners.set(speakerId,voice.id);
    }
    requireValid(!customOwners.has(speakerId)||customOwners.get(speakerId)===voice.id,
      'Custom speaker must keep the same voice across languages');
    assigned.set(key,voice);
    const delivery=string(entry.deliveryProfile??plan.deliveryProfile??'neutral','Delivery profile');
    requireValid(Object.hasOwn(deliveryProfiles,delivery),'Unknown delivery profile: '+delivery);
    const defaults=deliveryProfiles[delivery as keyof typeof deliveryProfiles];
    const pace=directed&&voice.provider!=='kokoro'?1:entry.speakingPace??directed?.pace??(voice.provider==='kokoro'?defaults.englishPace:1);
    const pauseMs=entry.pauseAfterMs??directed?.pauseMs??defaults.pauseAfterMs;
    requireValid(!directed||entry.speakingPace===undefined||typeof entry.speakingPace==='number'&&Number.isFinite(entry.speakingPace)&&entry.speakingPace>=.75&&entry.speakingPace<=1.25,'Invalid requested speaking pace');
    requireValid(typeof pace==='number'&&Number.isFinite(pace)&&pace>=.75&&pace<=1.25,'Invalid speaking pace');
    requireValid(typeof pauseMs==='number'&&Number.isSafeInteger(pauseMs)&&pauseMs>=0&&pauseMs<=15000,'Invalid pause');
    const direction=directed?{tone:'neutral',emotion:'neutral'}:{tone:string(entry.tone??'neutral','Tone'),emotion:string(entry.emotion??'neutral','Emotion')};
    const reviewedWav=entry.reviewedWav===undefined?null:object(entry.reviewedWav,'Reviewed WAV');
    if(reviewedWav)requireValid(approved&&!range&&Object.keys(reviewedWav).length===3&&
      typeof reviewedWav.file==='string'&&reviewedWav.file.endsWith('.wav')&&
      typeof reviewedWav.sha256==='string'&&/^[a-f0-9]{64}$/.test(reviewedWav.sha256)&&
      typeof reviewedWav.evidence==='string'&&reviewedWav.evidence.trim(),'Reviewed WAV requires approved whole-unit narration and a file, digest and provenance');
    requireValid(entry.pronunciation===undefined||voice.provider==='omnivoice'&&!reviewedWav,
      'Pronunciation synthesis policy requires a custom voice and a newly generated WAV');
    const pronunciation=entry.pronunciation===undefined?undefined:planPronunciation(text,entry.pronunciation);
    return {id,sceneId,speakerId,language,text,voice,pace,pauseMs,direction,...(directed?{speechDirection:{...directed.direction,pace,pauseAfterMs:pauseMs}}:{}),...(pronunciation?{pronunciation}:{}),...(spokenSpan?{spokenSpan}:{}),
      ...(reviewedWav?{reviewedWav:{file:String(reviewedWav.file),sha256:String(reviewedWav.sha256),evidence:String(reviewedWav.evidence)}}:{})};
  });
  for(const source of spans.values()){
    let end=0;
    for(const range of source.ranges){
      requireValid(!/\S/u.test(source.text.slice(end,range.start)),'Missing approved speech between synthesis spans');
      end=range.end;
    }
    requireValid(!/\S/u.test(source.text.slice(end)),'Missing approved speech after synthesis spans');
  }
  return cast;
}

export function voiceCacheKey(segment:ReturnType<typeof castVoicePlan>[number], providerPin:string, take=0){
  const {speechDirection:_directorMetadata,...synthesis}=segment;
  return sha256(canonical({version:'voice-engine-v1',segment:synthesis,providerPin,take}));
}

type VoiceSourceBlock = {text?:unknown; ordinal:number; key?:unknown; revision?:unknown; sourceRef?:unknown};
type Casting = ReturnType<typeof castVoicePlan>[number];

export function matchesPriorVoice(
  previous:VoiceSourceBlock|undefined, current:VoiceSourceBlock, earlier:Casting, next:Casting, revisionReuse:boolean,
){
  if(!previous||previous.text!==current.text)return false;
  if(revisionReuse ? previous.ordinal!==current.ordinal : previous.key!==current.key||
    previous.revision!==current.revision||canonical(previous.sourceRef as Json)!==canonical(current.sourceRef as Json))return false;
  const {id:_oldId,pauseMs:_oldPause,...priorCast}=earlier;
  const {id:_newId,pauseMs:_newPause,...nextCast}=next;
  return canonical(priorCast)===canonical(nextCast);
}

export function technicalSpeechQa(bytes:Buffer){
  const pcm=decodeWav(bytes), measurement=stats(pcm);
  let positiveClipping=false;
  for(const v of pcm) if(v>=32767/32768){positiveClipping=true;break;}
  const interiorSilence=measurement.silence.filter(s=>s.startSample>0&&s.endSample<measurement.sampleFrames);
  return {decode:'PASS',sampleRate:rate,channels:2,seconds:measurement.sampleFrames/rate,...measurement,interiorSilence,
    technical:measurement.peakDbFS!==null&&!positiveClipping&&!measurement.clippedSampleFrames?'PASS':'FAIL',
    transcript:{missingWords:'NOT_RUN',repeatedWords:'NOT_RUN',languageMatch:'NOT_RUN'},
    listening:{pronunciation:'NOT_RUN',speakerConsistency:'NOT_RUN',naturalness:'NOT_RUN'}};
}
