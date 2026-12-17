import {StepError} from '../../orchestrator/runtime.ts';
import {requireValid,string} from '../s01/input.ts';
import {evaluateEdit} from '../s05/engine.ts';
import {quantizeFrame} from './dsp.ts';
import {records} from './planner.ts';
import {exactNarration,narrationExcerpts} from './narration.ts';
import type {loadAudioRequest,Doc} from './input.ts';
import type {Role,compileAudio} from './planner.ts';

type Input=ReturnType<typeof loadAudioRequest>;
type Plan=ReturnType<typeof compileAudio>;
type Window={shotKey:string;sourceRefs:{id:string;revision:number}[];status:ReturnType<typeof classifyAudioClaim>['status'];role:Role|null;cues:string[];frames:number[]};
export type CueSignal={cueId:string;activeSamples:number;peak:number;firstActiveSample:number|null};
export type Timing={cueId:string;scheduledSample:number;endSample:number;onsetSample:number|null};
const threshold=.001;
export function classifyAudioClaim(text:string):{status:'REQUIRED'|'OPTIONAL'|'SILENT'|'UNCERTAIN';roles:Role[]}{
  const value=text.normalize('NFC').toLowerCase().trim();
  if(/^(silent|silence only|no audio|im lặng|không (?:có |thêm )?âm thanh)[.!]?$/u.test(value)){
    return {status:'SILENT',roles:[]};
  }
  // Recognize explicit audio directions in the approved claim, never plan labels.
  const roles:Role[]=[];
  const hasVoice=/(?:lời thoại|lời dẫn|giọng đọc|narration|dialogue|voiceover|voice-over|\bvoice\s*:)/u.test(value);
  if(hasVoice&&!/(?:không|without|no)\s+(?:(?:có|thêm|bổ sung|add|more)\s+)?(?:lời thoại|lời dẫn|giọng đọc|narration|dialogue|voiceover|voice-over)/u.test(value)) roles.push('VOICE');
  if(/(?:nhạc|\bmusic\b|score\b|soundtrack)/u.test(value)&&!/(?:không (?:có|thêm|dùng) nhạc|no (?:music|score)|without music)/u.test(value)) roles.push('MUSIC');
  if(/(?:ambience|ambient|room tone|background noise|gió|không khí nền|\bwind\b)/u.test(value)&&!/(?:no wind|không (?:có|thêm) gió)/u.test(value)) roles.push('AMBIENCE');
  const specificSfx=/(?:\bsfx\b|foley|tiếng chim|bird(?:song| call| chirp)|\bchirp\b|tiếng (?:nước|mưa|đất|bước chân)|\b(?:drip|crack|foots?teps?|rustle|impact)\b|âm thanh (?:nứt|va chạm))/u;
  if(specificSfx.test(value)||(!roles.length&&!hasVoice&&/^(?:tiếng\s|âm thanh\s|sound effects?\b)/u.test(value))) roles.push('SFX');
  if(!roles.length) return {status:'UNCERTAIN',roles};
  return {status:/^(?:tùy chọn|có thể|optional|may use)(?:\s|:|$)/u.test(value)?'OPTIONAL':'REQUIRED',roles};
}

function verifiedClaim(script:Doc,approved:Map<unknown,Doc>,claim:Doc){
  const text=string(claim.text,'Approved audio claim');
  const refs=records(claim.sourceRefs,'Audio claim segments').map(ref=>{
    const segment=approved.get(ref.id);
    requireValid(segment&&segment.revision===ref.revision&&segment.text===ref.text,'Audio claim disagrees with pinned source segment');
    return {id:string(segment.id,'Audio segment ID'),revision:Number(segment.revision)};
  });
  requireValid(claim.basis==='SOURCE'&&refs.length>0,'Audio intent must have an approved source claim');
  if(!records(claim.sourceRefs,'Audio claim segments').some(r=>typeof r.text==='string'&&r.text.includes(text))){
    throw new StepError('REVIEW','Audio claim text is not traceable to the approved source');
  }
  const excerpts=refs.filter(ref=>exactNarration(script,approved.get(ref.id)!,text)!==null);
  if(excerpts.length>1) throw new StepError('REVIEW','Ambiguous approved narration source');
  const classified=classifyAudioClaim(text);
  if(excerpts.length){
    if(refs.length!==1||classified.status==='SILENT'){
      throw new StepError('REVIEW','Conflicting approved narration claim');
    }
    return {text,refs,status:'REQUIRED' as const,roles:['VOICE' as const]};
  }
  return {text,refs,...classified};
}

export function resolveVoiceClaim(script:Doc,shot:Doc,segmentId:unknown,segmentRevision:unknown){
  const approved=new Map(records(script.segments,'Approved script segments').map(s=>[s.id,s]));
  const segment=typeof segmentId==='string'?approved.get(segmentId):undefined;
  if(!segment||segment.revision!==segmentRevision) throw new StepError('REVIEW','Voice segment ID or revision mismatch');
  const matches=records(shot.audio??[],'Approved shot audio').map(claim=>verifiedClaim(script,approved,claim))
    .filter(claim=>claim.roles.includes('VOICE')&&claim.refs.some(ref=>ref.id===segmentId&&ref.revision===segmentRevision));
  if(matches.length!==1||matches[0].roles.length!==1){
    throw new StepError('REVIEW','VOICE cue needs exactly one approved spoken source, separate from music and SFX');
  }
  const [claim]=matches;
  const exact=exactNarration(script,segment,claim.text);
  if(exact!==null) return exact;
  if(narrationExcerpts(script,segment).length||classifyAudioClaim(segment.text as string).roles.some(role=>role!=='VOICE')||
    claim.refs.length!==1||claim.text.includes('\n')){
    throw new StepError('REVIEW','VOICE cue does not resolve to exact approved narration');
  }
  return claim.text.replace(/^(?:lời dẫn|lời thoại|giọng đọc|narration|dialogue|voiceover|voice-over|voice)\s*:\s*/iu,'');
}

export function requiredCoverage(input:Input,plan:Plan,authorizedCues:ReadonlySet<string>=new Set()){
  const segments=new Map(records(input.script.segments,'Approved script segments').map(s=>[s.id,s]));
  const shots=records(input.board.scenes,'Scenes').flatMap(s=>records(s.shots,'Shots'));
  const active=new Map<string,number[]>();
  for(let f=0;f<input.map.totalFrames;f++) for(const k of new Set(evaluateEdit(input.map,f).map(s=>s.shotKey))){
    const list=active.get(k)??[];
    list.push(f);active.set(k,list);
  }
  const requirements=shots.flatMap(shot=>{
    const key=string(shot.key,'Shot key'),frames=active.get(key);
    if(!frames?.length) return [];
    return records(shot.audio??[],'Approved shot audio').map(claim=>({shotKey:key,frames,...verifiedClaim(input.script,segments,claim)}));
  });
  // Global audio instructions must stay traceable through the approved shot claims.
  for(const claim of records(input.board.constraints??[],'Storyboard constraints')){
    const text=string(claim.text,'Source constraint');
    const classified=classifyAudioClaim(text);
    if(classified.roles.length===0&&classified.status!=='SILENT') continue;
    const refs=records(claim.sourceRefs,'Global cue refs');
    if(!requirements.some(q=>refs.some(r=>q.refs.some(s=>s.id===r.id&&s.revision===r.revision)))){
      const negatedVoice=/(?:không|without|no)\s+(?:(?:bổ sung|thêm|có|add)\s+)?(?:lời thoại|lời dẫn|giọng đọc|narration|dialogue)/u.test(text.toLowerCase());
      if(!negatedVoice&&!(input.audioIntent==='SILENT'&&classified.status==='SILENT')){
        throw new StepError('REVIEW','Unmapped approved global audio requirement: '+text);
      }
    }
  }
  if(requirements.some(r=>r.status==='UNCERTAIN')){
    throw new StepError('REVIEW','REVIEW_REQUIRED: unclassified approved audio claim: '+requirements.find(r=>r.status==='UNCERTAIN')!.text);
  }
  for(const cue of plan.cues){
    const matching=requirements.filter(r=>r.shotKey===cue.shotRef.key&&
      r.refs.some(ref=>ref.id===cue.segmentRef.id&&ref.revision===cue.segmentRef.revision));
    if(!matching.some(r=>r.roles.includes(cue.role))&&!(cue.role!=='VOICE'&&authorizedCues.has(cue.id))) {
      throw new StepError('REVIEW','Audio cue role does not match approved source claim: '+cue.id);
    }
    if(cue.role==='VOICE') resolveVoiceClaim(input.script,shots.find(s=>s.key===cue.shotRef.key)!,cue.segmentRef.id,cue.segmentRef.revision);
  }
  if(input.audioIntent==='SILENT'){
    if(plan.cues.length||requirements.some(r=>r.roles.length)){
      throw new StepError('REVIEW','SILENT timeline conflicts with approved audio requirements');
    }
    return {intent:'SILENT',requirements:[],sampleWindows:[]};
  }
  if(requirements.every(r=>r.status==='SILENT')||!requirements.length){
    throw new StepError('REVIEW','REVIEW_REQUIRED: no classified audio requirements for a non-silent timeline');
  }
  const toSample=(f:number)=>quantizeFrame(f,input.fpsNumerator,input.fpsDenominator);
  const windows=requirements.flatMap<Window>(r=>r.status==='SILENT'?[{
    shotKey:r.shotKey,sourceRefs:r.refs,status:r.status,role:null,cues:[],frames:r.frames,
  }]:r.roles.map(role=>{
    const continuous=role==='MUSIC'||role==='AMBIENCE';
    const cues=plan.cues.filter(c=>c.role===role&&(continuous ?
      r.frames.some(f=>toSample(f+1)>c.offsetSample&&toSample(f)<c.limitSample) :
      c.shotRef.key===r.shotKey&&r.refs.some(ref=>ref.id===c.segmentRef.id&&ref.revision===c.segmentRef.revision)));
    if(r.status==='REQUIRED'&&!cues.length) throw new StepError('REVIEW',
      'Required audio coverage missing: '+r.shotKey+' / '+role+' / '+r.refs.map(ref=>ref.id).join(','));
    return {shotKey:r.shotKey,sourceRefs:r.refs,status:r.status,role,cues:cues.map(c=>c.id),frames:r.frames};
  }));
  return {intent:'CLASSIFIED',requirements:windows.map(({frames,...r})=>r),sampleWindows:windows.map(({frames,...r})=>({
    ...r,first:toSample(frames[0]),end:toSample(frames[frames.length-1]+1),frameWindows:frames.map(f=>[toSample(f),toSample(f+1)]),
  }))};
}

export function inspectSignal(samples:Float32Array,start:number,end:number,include:(at:number)=>boolean=()=>true){
  let peak=0,activeSamples=0,firstActiveSample:number|null=null;
  for(let f=start;f<end;f++){
    if(!include(f)) continue;
    const value=Math.max(Math.abs(samples[f*2]),Math.abs(samples[f*2+1]));
    peak=Math.max(peak,value);
    if(value>threshold){activeSamples++;firstActiveSample??=f;}
  }
  return {peak,activeSamples,firstActiveSample};
}

export function verifyCoverageSignals(coverage:ReturnType<typeof requiredCoverage>,plan:Plan,timings:Timing[],
  master:Float32Array,stems:Map<Role,Float32Array>,isolated?:CueSignal[]){
  const cueSignals=plan.cues.map(c=>{
    const timing=timings.find(t=>t.cueId===c.id);
    const stem=stems.get(c.role);
    requireValid(timing&&stem&&timing.scheduledSample===c.offsetSample&&timing.endSample>c.offsetSample&&
      timing.endSample<=c.limitSample,'Invalid cue signal evidence: '+c.id);
    const others=timings.filter(t=>t.cueId!==c.id&&plan.cues.find(k=>k.id===t.cueId)?.role===c.role);
    const measured=isolated?.find(s=>s.cueId===c.id);
    const signal=measured??inspectSignal(stem,timing.scheduledSample,timing.endSample,
      at=>!others.some(t=>at>=t.scheduledSample&&at<t.endSample));
    if(signal.activeSamples<24||signal.peak<=threshold) throw new StepError('REVIEW','No attributable audio signal: '+c.id);
    const masterStart=inspectSignal(master,Math.max(0,timing.scheduledSample-480),timing.scheduledSample);
    const mixed=inspectSignal(master,timing.scheduledSample,Math.min(timing.endSample,timing.scheduledSample+1600));
    return {cueId:c.id,scheduledSample:c.offsetSample,method:measured?'ISOLATED_POST_GAIN_FADE_PAN_DUCK':'EXCLUSIVE_STEM_WINDOW',
      activeSamples:signal.activeSamples,peak:signal.peak,
      firstExclusiveSignalSample:measured?null:signal.firstActiveSample,
      measuredCueOnsetSample:measured||!others.some(t=>t.endSample>timing.scheduledSample&&
        signal.firstActiveSample!==null&&t.scheduledSample<signal.firstActiveSample)?signal.firstActiveSample:null,
      mixedAudioOnset:masterStart.activeSamples?{state:'MIX_ALREADY_ACTIVE',sample:null}:
        {state:mixed.firstActiveSample===null?'NOT_DETECTED':'FIRST_SIGNAL_IN_WINDOW',sample:mixed.firstActiveSample},
      perceptualAvSync:'NOT_RUN'};
  });
  const masterSignal=inspectSignal(master,0,master.length/2);
  if(coverage.intent==='SILENT'){
    requireValid(master.every(n=>n===0),'SILENT timeline contains audio samples');
  }else if(masterSignal.activeSamples<24&&coverage.requirements.some(r=>r.status==='REQUIRED')){
    throw new StepError('REVIEW','Master is silent despite required audio');
  }
  for(const w of coverage.sampleWindows){
    if(w.status==='SILENT'){
      requireValid(master.subarray(w.first*2,w.end*2).every(n=>n===0),'Explicitly silent shot contains audio');
      continue;
    }
    if(w.status!=='REQUIRED') continue;
    const stem=stems.get(w.role!);
    const matching=timings.filter(t=>w.cues.includes(t.cueId));
    const hasSignal=stem&&inspectSignal(stem,w.first,w.end,at=>matching.some(t=>at>=t.scheduledSample&&at<t.endSample)).activeSamples>=24;
    if(!hasSignal) throw new StepError('REVIEW','Required audio has no signal in its picture window: '+w.shotKey+' / '+w.role);
    if(w.role==='MUSIC'||w.role==='AMBIENCE'){
      const mapped=w.frameWindows.filter(([start,end])=>matching.some(t=>t.scheduledSample<end&&t.endSample>start));
      if(mapped.length<w.frameWindows.length*.8) throw new StepError('REVIEW','Sustained audio coverage is too short: '+w.shotKey+' / '+w.role);
    }
  }
  return {policy:'s06-source-audio-coverage-v1',intent:coverage.intent,requirements:coverage.requirements,cueSignals,
    masterSignal,thresholdDbFS:-60,perceptualAvSync:'NOT_RUN'};
}
