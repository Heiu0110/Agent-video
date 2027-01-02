import {existsSync} from 'node:fs';
import {canonical} from './runtime.ts';
import type {Json} from './runtime.ts';
import {sha256,object,requireValid} from '../skills/s01/input.ts';
import {chooseComponent,components} from '../typography/education.ts';
import {directionFor} from '../typography/visual-direction.ts';
import {editorialProfiles} from '../skills/s05/intelligence.ts';
import type {Genre} from '../skills/s05/intelligence.ts';
import {dependencies,productionTasks,taskIds} from './production-plan.ts';
import type {Brief,TaskId} from './production-plan.ts';

export function durationPreflight(brief:Brief,scope?:Json){
  const voice=object(brief.metadata.voicePlan??{},'Voice plan');
  const declared=voice.estimatedSeconds;
  const scoped=object(scope??{},'Production scope');
  const early=object(scoped.earlyVoice??{},'Early Voice settings');
  const range=early.durationRangeSeconds;
  const measuredLimits=Array.isArray(range)&&range.length===2&&range.every(v=>typeof v==='number'&&Number.isFinite(v))
    ?range as [number,number]:null;
  const spoken=Array.isArray(scoped.spoken)?scoped.spoken.flatMap(v=>{
    const text=object(v,'Spoken cue').text;
    return typeof text==='string'?[text]:[];
  }):[];
  const words=spoken.join(' ').match(/[\p{L}\p{N}]+/gu)?.length??0;
  const source=typeof declared==='number'&&Number.isFinite(declared)&&declared>0?'DECLARED':
    words?'SPOKEN_TEXT_HEURISTIC':'NOT_AVAILABLE';
  const estimate=source==='DECLARED'?declared as number:words?Math.ceil(words/2.5):null;
  const target=object(brief.metadata.productionBrief??{},'Production brief').targetDurationSeconds;
  const softTargetSeconds=typeof target==='number'&&Number.isFinite(target)&&target>0?target:null;
  const upper=measuredLimits?.[1]??softTargetSeconds;
  return {source,estimatedSpeechSeconds:estimate,softTargetSeconds,measuredLimitsSeconds:measuredLimits,
    status:estimate===null||upper===null?'NOT_ASSESSED':estimate>upper?'POSSIBLE_OVERRUN':'WITHIN_UPPER_ESTIMATE',
    estimateIncludesPauses:false,authority:'ADVISORY_ONLY'};
}

export function taskFingerprint(id:TaskId,request:Json,pins:Partial<Record<TaskId,Json>>,mode:'ENGINEERING'|'DIRECTOR'|'AUTONOMOUS_PRODUCTION'){
  const upstream=dependencies(id).map(dep=>{
    const pin=pins[dep];
    requireValid(pin!==undefined,'Missing task fingerprint dependency: '+dep);
    return {task:dep,pin};
  });
  return sha256(canonical({version:2,task:id,mode,request,upstream}));
}

export function failureDisposition(kind:unknown,timedOut=false){
  if(timedOut)return {kind:'INTERRUPTED',status:'BLOCKED',resume:'Wait for native writer to exit; resume the same request fingerprint and native run ID'};
  if(kind==='REVIEW')return {kind,status:'WAITING_APPROVAL',resume:'Resolve the exact native approval or evidence gate'};
  if(kind==='TRANSIENT')return {kind,status:'BLOCKED',resume:'Resume same native run ID; Runtime owns the bounded retry budget'};
  return {kind:'TECHNICAL',status:'BLOCKED',resume:'Verify or repair inputs; do not automatically repeat a technical failure'};
}

export function bindFreezeAlignment(packet:Json, evidenceSha256:string, draftPin:Record<string,Json>){
  const {producer,...feedback}=object(packet,'Native S06 alignment evidence');
  requireValid(producer==='S06'&&feedback.mode==='MEASURED'&&feedback.result==='ALIGNED'&&
    (feedback.round===1||feedback.round===2),'Measured converged S06 alignment required');
  const expected={id:draftPin.id,revision:draftPin.revision,sha256:draftPin.exportSha256};
  requireValid(canonical(feedback.timeline)===canonical(expected),'S06 alignment references a stale DRAFT pin');
  requireValid(/^[a-f0-9]{64}$/u.test(evidenceSha256),'Invalid S06 alignment checksum');
  return {...feedback,evidenceSha256};
}

const routes:Record<TaskId,string>={
  s01:'Canonical source and semantic annotations',s02:'Storyboard, authored action and scene references',
  s03:'Approved vector scope, registry and actual assets',s04:'Motion plan, pinned visual assets and technical preview',
  's05-draft':'Draft edit, source frame mapping and editorial preview',
  's06-provisional':'Pinned narration, measured mix/caption cues and provenance',
  's05-freeze':'Exact reviewed DRAFT and measured S06 alignment where applicable',
  's06-final':'FINAL audio matched to FROZEN timeline and approved media',
  s07:'Render profile, FINAL audio, technical receipt and independent human playback',
};

export function scriptProposal(brief:Brief,templates:Record<string,Json>,preferences:Json={}){
  const prefs=object(preferences,'Production preferences');
  requireValid(Object.keys(prefs).every(k=>['genre','language','narration','visualStyle'].includes(k))&&
    Object.values(prefs).every(v=>typeof v==='string'&&v.trim()),'Unsupported or empty production preference');
  requireValid(prefs.language===undefined||['en-US','en-GB','vi-VN'].includes(String(prefs.language)),'Unsupported preferred locale');
  requireValid(prefs.narration===undefined||['NARRATED','SILENT'].includes(String(prefs.narration)),'Unsupported narration preference');
  const supplied=object(brief.metadata.productionBrief??{},'Production brief');
  const voicePlan=object(brief.metadata.voicePlan??{},'Voice plan');
  const rawScenes=brief.script.split(/\r?\n\s*\r?\n/u).filter(x=>x.trim());
  const scenes=rawScenes.map((source,index)=>{
    const label=/^\s*(?:#+\s*)?([^:：\r\n]{1,30})[:：]/u.exec(source)?.[1];
    const component=label?chooseComponent(label):undefined;
    const speakerLabels=[...new Set(source.split(/\r?\n/u).flatMap(line=>{
      const speaker=/^\s*([^:：\r\n]{1,30})[:：]\s*["“]/u.exec(line)?.[1]?.trim();
      return speaker&&!chooseComponent(speaker)?[speaker]:[];
    }))];
    const detected=/[ăâđêôơưàáảãạằắẳẵặầấẩẫậèéẻẽẹềếểễệìíỉĩịòóỏõọồốổỗộờớởỡợùúủũụừứửữựỳýỷỹỵ]/iu.test(source)?'vi-VN':/[a-z]/iu.test(source)?'en-US':null;
    return {id:'scene-'+(index+1),source,sourceSha256:sha256(source),component:component??null,
      visualDirection:component?directionFor[component]:null,locale:prefs.language??detected,
      speakerRoleHints:speakerLabels,status:'PROPOSED'};
  });
  const inferred:Genre=scenes.some(s=>s.component==='VOCABULARY_CARD')?'VOCABULARY':
    scenes.some(s=>s.component==='GRAMMAR_FORMULA')?'GRAMMAR':scenes.some(s=>s.component==='QUIZ_CARD')?'QUIZ':
      scenes.some(s=>s.component==='DIALOGUE_BUBBLE'||s.speakerRoleHints.length>0)?'CONVERSATION':'STORYTELLING';
  const requested=prefs.genre??supplied.genre;
  if(prefs.genre!==undefined)requireValid(Object.hasOwn(editorialProfiles,String(prefs.genre)),'Unknown editorial genre preference');
  const genre=typeof requested==='string'&&Object.hasOwn(editorialProfiles,requested)?requested as Genre:inferred;
  const silent=prefs.narration==='SILENT'||supplied.narration==='SILENT';
  if(silent&&templates['s05-draft']!==undefined){
    const draft=object(templates['s05-draft'],'S05 draft request');
    requireValid(object(draft.edit,'Draft edit').audioIntent==='SILENT','Silent preference conflicts with authored timeline');
  }
  const locales=[...new Set(scenes.map(scene=>scene.locale).filter(Boolean))];
  const providers=[
    {id:'kokoro',locales:['en-US','en-GB'],manifest:existsSync('output/voice/kokoro/runtime-lock.json')?'PRESENT':'MISSING'},
    {id:'vieneu',locales:['vi-VN'],manifest:existsSync('output/r09.2-b02/voice-casting/model-codec-checksums.json')?'PRESENT':'MISSING'},
  ].filter(v=>!silent&&v.locales.some(language=>locales.includes(language)))
    .map(v=>({...v,executionReadiness:'PREFLIGHT_REQUIRED'}));
  return {status:'PROPOSED',preferences:prefs,genre,editorialProfile:editorialProfiles[genre],scenes,
    narration:{status:silent?'SILENT':'PROPOSED',locales,speakers:Array.isArray(voicePlan.segments)?
      voicePlan.segments.map(v=>object(v,'Voice segment').speakerId??null):[],providers,alignment:'NOT_RUN',pronunciation:'NOT_RUN'},
    visualStyle:prefs.visualStyle??supplied.visualStyle??'Original 2D vector; scene-specific composition',
    routing:taskIds.map(id=>({task:id,skill:productionTasks[id].skill,dependencies:dependencies(id),
      requiredInput:routes[id],state:id==='s01'||templates[id]!==undefined?'INPUT_PRESENT':
        id==='s05-freeze'&&templates['s05-draft']!==undefined||id==='s06-final'&&templates['s06-provisional']!==undefined?
          'DERIVE_AFTER_VERIFIED_HANDOFF':'MISSING_NATIVE_INPUT'})),
    humanGates:['Exact creative package approval','Exact final video playback review']};
}
