import {randomUUID} from 'node:crypto';
import {resolve} from 'node:path';
import {canonical} from './runtime.ts';
import type {Json,Step} from './runtime.ts';
import {list,object,readInput,requireValid,sha256,string} from '../skills/s01/input.ts';
import {createS01} from '../skills/s01/executor.ts';
import {createS02} from '../skills/s02/executor.ts';
import {createS03} from '../skills/s03/executor.ts';
import {buildMotion} from '../skills/s04/executor.ts';
import {prepare} from '../skills/s05/executor.ts';
import {compileAudio,checkCueWindow} from '../skills/s06/planner.ts';
import {renderCaptions} from '../skills/s06/captions.ts';
import {technicalSpeechQa} from '../skills/s06/voice-engine.ts';
import {resolveTypography} from '../typography/input.ts';
import {earlyVoicePlan} from './early-voice.ts';
import {checkCreativeHandoff,checkCreativeRender} from './native-creative.ts';
import type {nativeCreative} from './native-creative.ts';
import {requestFor} from './production-plan.ts';
import type {Brief,TaskId} from './production-plan.ts';
import {resolveBindings} from './runtime-bindings.ts';
import type {VerifiedSource} from './runtime-bindings.ts';

type Doc=Record<string,Json>;
type Package=NonNullable<ReturnType<typeof nativeCreative>>;
const digest=(value:Json)=>sha256(canonical(value));
const rows=(value:unknown,label:string)=>list(value,label).map(row=>object(row,label));
function executeDraft(step:Step){
  const context={mode:'EXECUTION' as const,input:step.input,dependencies:{},refs:{},attempt:1};
  const artifact=step.execute(context);
  step.validate(artifact,context);
  return object(artifact.data,'Native draft data');
}
function reference(doc:Doc,kind:'Script'|'Storyboard'|'AssetManifest'|'MotionSpec',runId:string){
  const sha256=digest(doc);
  return {kind,runId,id:string(doc.id,'Draft ID'),revision:integer(doc.revision,'revision'),sha256,exportSha256:sha256,
    reviewFingerprint:string(doc.reviewFingerprint??object(doc.validation??{},'Draft validation').reviewFingerprint??sha256,'Draft review fingerprint')};
}
const integer=(value:Json,label:string)=>{
  requireValid(typeof value==='number'&&Number.isSafeInteger(value)&&value>=0,'Invalid preview '+label);
  return value;
};

function pinnedWav(file:string,checksum:string){
  const bytes=readInput(resolve('output'),file);
  requireValid(sha256(bytes)===checksum,'Native preview WAV digest mismatch: '+file);
  const qa=technicalSpeechQa(bytes);
  requireValid(qa.technical==='PASS'&&qa.sampleRate===48000,'Native preview needs verified 48 kHz speech: '+file);
  return qa.sampleFrames;
}

function previewVoice(brief:Brief,scope:Json,script:Doc):VerifiedSource{
  const {voicePlan,cast,tail}=earlyVoicePlan(brief,scope,script);
  let cursor=0;
  const segments=cast.map((voice,index)=>{
    const pin=voice.reviewedWav;
    requireValid(pin&&!voice.spokenSpan,'Native preview requires a pinned whole-unit WAV for '+voice.sceneId);
    const sampleFrames=pinnedWav(pin.file,pin.sha256);
    const voiceFrames=Math.ceil(sampleFrames/1600),startFrame=cursor;
    cursor+=voiceFrames+tail+Math.ceil(voice.pauseMs*30/1000);
    return {segmentId:voice.id,segmentRevision:voicePlan.segments[index].segmentRevision,sceneId:voice.sceneId,
      wav:{id:'voice-'+(index+1),provider:'IMPORTED',file:pin.file,sha256:pin.sha256,source:pin.evidence,license:'Scoped narration'},
      sampleFrames,voiceFrames,durationMs:Math.ceil(sampleFrames/48),startMs:Math.ceil(startFrame*1000/30),
      endMs:Math.ceil(cursor*1000/30),range:{startFrame,endFrame:cursor}};
  });
  const scenes: {key:string;startMs:number;endMs:number;range:{startFrame:number;endFrame:number}}[]=[];
  for(const segment of segments){
    const prior=scenes.at(-1);
    if(prior?.key===segment.sceneId){
      prior.endMs=segment.endMs;
      prior.range.endFrame=segment.range.endFrame;
    }else scenes.push({key:segment.sceneId,startMs:segment.startMs,endMs:segment.endMs,range:{...segment.range}});
  }
  const document={segments,scenes,totalFrames:cursor};
  return {document,pin:{id:'preview-measured-voice',revision:1,artifactSha256:digest(document)}};
}

/** Draft-only composition. The same native builders resolve the full graph before the render range is cut. */
export function compileNativePreview(brief:Brief,scope:Json,templates:Doc,pkg:Package,requestedShots:string[]){
  const run='native-creative-preview';
  const request=requestFor('s01',templates.s01,brief,{});
  const source=object(list(request.sources,'Canonical sources')[0],'Canonical source');
  const analysis=object(request.analysis,'Scoped semantic analysis');
  const s01=createS01({sources:[{key:'canonical',format:'text',locator:'canonical',originalText:brief.script,sha256:pkg.scriptSha256,
    segmentKeys:null,...(source.segmentBoundaries===undefined?{}:{segmentBoundaries:list(source.segmentBoundaries,'Boundaries').map(Number)})}],
    analysis,lineage:[],previous:null,requireSemanticReview:false},run);
  const script=executeDraft(s01);
  const pinned=(doc:Doc):VerifiedSource=>({document:doc,pin:{id:doc.id,revision:doc.revision,
    artifactSha256:digest(doc),exportSha256:digest(doc),
    reviewFingerprint:doc.reviewFingerprint??object(doc.validation??{},'Validation').reviewFingerprint??digest(doc)}});
  const sources:Partial<Record<TaskId|'early-voice',VerifiedSource>>={s01:pinned(script)};
  if(pkg.timing==='MEASURED_BINDINGS')sources['early-voice']=previewVoice(brief,scope,script);
  const resolveRecipe=(id:TaskId)=>resolveBindings(id,templates[id],producer=>{
    const artifact=sources[producer];
    requireValid(artifact,'Native preview dependency unavailable: '+producer);
    return artifact;
  },(file,checksum)=>requireValid(sha256(readInput(resolve('output'),file))===checksum,'Native preview dependency checksum mismatch')).request;
  const boardRequest=resolveRecipe('s02');
  const s02=createS02({script,scriptRef:reference(script,'Script',run),
    plan:object(boardRequest.plan,'Storyboard plan'),previous:null,approval:null},run);
  const board=executeDraft(s02);
  sources.s02=pinned(board);
  checkCreativeHandoff(pkg,'s02',board,boardRequest);
  const storyboardRef=reference(board,'Storyboard',run);
  const assetRequest=resolveRecipe('s03');
  const s03=createS03({board:object(board.storyboard,'Storyboard'),storyboardRef,
    design:object(assetRequest.design,'Native design'),previous:null,approval:null},run);
  const asset=executeDraft(s03);
  const manifest=object(asset.manifest,'Asset manifest');
  checkCreativeHandoff(pkg,'s03',manifest,assetRequest);
  sources.s03=pinned(manifest);
  const motionRequest=resolveRecipe('s04');
  const vectors=Object.fromEntries(Object.entries(object(asset.visualFiles,'Native vectors')).map(([file,svg])=>[file,string(svg,'SVG')]));
  const built=buildMotion({board:object(board.storyboard,'Storyboard'),storyboardRef,manifest,
    review:object(manifest.reviewContent,'Asset review'),vectors,
    plan:object(motionRequest.plan,'Native motion'),assetRef:reference(manifest,'AssetManifest',run),
    previous:null,approval:null,evidence:null,previewSource:null},run,new Date().toISOString(),randomUUID);
  sources.s04=pinned(built.spec);
  checkCreativeHandoff(pkg,'s04',built.spec,motionRequest);
  const editRequest=resolveRecipe('s05-draft');
  const edit=object(editRequest.edit,'Native edit');
  const editOutput=prepare({motion:built.renderInput,edit,board:object(board.storyboard,'Storyboard'),
    storyboardRef,motionRef:reference(built.spec,'MotionSpec',run),previous:null,visual:[],
    evidence:null,previewSource:null,approval:null,alignmentEvidenceSha256:null,
    assetRef:reference(manifest,'AssetManifest',run),sourcePreviewSha256:digest(built.spec)} as Parameters<typeof prepare>[0]);
  const editDoc={reviewContent:{edit:editOutput.edit}};
  sources['s05-draft']=pinned(editDoc);
  checkCreativeHandoff(pkg,'s05-draft',editDoc,editRequest);
  const audioRequest=resolveRecipe('s06-provisional');
  const compiled=compileAudio({root:'output',plan:object(audioRequest.plan,'Native audio plan'),
    script,board:object(board.storyboard,'Storyboard'),map:editOutput.edit.map,
    audioIntent:editOutput.edit.audioIntent,fpsNumerator:editOutput.edit.fpsNumerator,
    fpsDenominator:editOutput.edit.fpsDenominator} as Parameters<typeof compileAudio>[0]);
  // Preview is picture-only. Verify imported dependencies and derive the same caption duration as S06.
  const samples=new Map(compiled.assets.flatMap(asset=>asset.provider==='IMPORTED'?
    [[asset.id,pinnedWav(asset.file,asset.sha256)] as const]:[]));
  const {map,fpsNumerator:n,fpsDenominator:d}=editOutput.edit;
  const captions=compiled.cues.filter(cue=>cue.role==='VOICE').map(cue=>{
    const available=samples.get(cue.assetId);
    requireValid(available!==undefined,'Missing native preview narration');
    const end=cue.sourceEnd??available,count=end-cue.sourceStart;
    requireValid(count>0&&end<=available,'Native preview narration source window invalid');
    checkCueWindow(cue.id,cue.offsetSample,count,cue.limitSample);
    return {startFrame:cue.frame,endFrame:cue.frame+Math.ceil(count*n/(48000*d)),
      segmentId:string(cue.segmentRef.id,'Caption ID'),segmentRevision:integer(cue.segmentRef.revision,'Caption revision'),text:cue.spoken!};
  }).sort((a,b)=>a.startFrame-b.startFrame);
  renderCaptions(captions,map.totalFrames,n,d);
  const captionProjection={reviewContent:{captions}};
  // Preview uses the measured caption projection, without publishing an S06 FINAL artifact.
  sources['s06-final']={document:captionProjection,pin:{id:'preview-caption-projection',revision:1,
    artifactSha256:digest(captionProjection)}};
  const render=resolveRecipe('s07');
  checkCreativeRender(pkg,render,editDoc);
  const canvas=built.renderInput.canvas;
  const profile=object(render.profile,'Native render profile');
  requireValid(profile.width===canvas.width&&profile.height===canvas.height&&profile.frames===map.totalFrames&&
    profile.fpsNumerator===n&&profile.fpsDenominator===d,'Native preview render profile disagrees with timeline');
  const pictureSha256=digest(editDoc),audioFingerprint=digest({captions});
  const direction={...object(object(render.typography,'Native typography').direction,'Native typography direction'),
    pictureSha256,audioFingerprint};
  const overlay=resolveTypography({direction,approval:{reviewer:'PREVIEW_COMPILER',fingerprint:digest(direction)}},
    {root:'output',captions,frames:map.totalFrames,width:canvas.width,height:canvas.height,pictureSha256,audioFingerprint,
      cuts:map.clips.slice(1).map(clip=>clip.timeline.startFrame),fps:n/d,
      measured:captions.map(c=>({segmentId:c.segmentId,segmentRevision:c.segmentRevision,mode:'MEASURED',
        unit:'SEGMENT',timeline:{startFrame:c.startFrame,endFrame:c.endFrame},durationFrames:c.endFrame-c.startFrame}))})!.overlay;
  const selection=previewSelection(pkg,map.clips,requestedShots);
  return {props:{...editOutput.props,typography:overlay},selection,
    expected:{canvas,fpsNumerator:n,fpsDenominator:d,evaluatedFrames:selection.endFrame-selection.startFrame},
    order:creativeEventOrder(pkg,overlay.cues,built.renderInput.shots,map.clips),
    assetInventory:Object.entries(vectors).map(([path,svg])=>({path,sha256:sha256(svg)})).sort((a,b)=>a.path.localeCompare(b.path))};
}

type Window={startFrame:number;endFrame:number};
type Clip={shotKey?:string|null;timeline:Window;source:Window|null};
export function previewSelection(pkg:Package,clips:Clip[],shots:string[]){
  requireValid(shots.length>0&&new Set(shots).size===shots.length,'Select unique native preview shots');
  const chosen=clips.filter(clip=>clip.shotKey&&shots.includes(clip.shotKey));
  const componentIds=pkg.components.filter(component=>shots.includes(component.shot)).map(component=>component.id).sort();
  requireValid(chosen.length>0&&shots.every(shot=>chosen.some(clip=>clip.shotKey===shot))&&componentIds.length>0,
    'Preview must cover selected native shots and at least one required component');
  const startFrame=chosen[0].timeline.startFrame,endFrame=chosen.at(-1)!.timeline.endFrame;
  requireValid(chosen.every((clip,index)=>index===0||clip.timeline.startFrame===chosen[index-1].timeline.endFrame),
    'Preview shots must be contiguous');
  return {shots:[...shots].sort(),startFrame,endFrame,
    windows:chosen.map(clip=>({shot:clip.shotKey!,...clip.timeline})),componentIds};
}

type EventCue={id:string;startFrame:number;motion?:{startFrame:number}};
type MotionShot={key:string;layers:{key:string;track:{frame:number;pose:unknown}[]}[]};
export function creativeEventOrder(pkg:Package,cues:EventCue[],shots:MotionShot[],clips:Clip[]){
  const events:{id:string;frame:number}[]=[];
  for(const component of pkg.components){
    if(component.kind==='MOTION'){
      const track=shots.find(shot=>shot.key===component.shot)?.layers.find(layer=>layer.key===component.key)?.track;
      const clip=clips.find(item=>item.shotKey===component.shot);
      requireValid(track&&clip?.source,'Required motion missing from rendered preview map: '+component.id);
      for(const [index,keyframe] of track.entries()){
        if(!index||JSON.stringify(track[index-1].pose)===JSON.stringify(keyframe.pose))continue;
        requireValid(keyframe.frame>=clip.source.startFrame&&keyframe.frame<clip.source.endFrame,
          'Required motion keyframe is not visible in its approved clip: '+component.id);
        events.push({id:component.id+'/'+index,frame:clip.timeline.startFrame+keyframe.frame-clip.source.startFrame});
      }
    }
    if(component.owner==='s07'){
      const cue=cues.find(value=>value.id===component.key);
      requireValid(cue,'Required cue missing from native preview: '+component.id);
      events.push({id:component.id,frame:cue.motion?.startFrame??cue.startFrame});
    }
  }
  events.sort((a,b)=>a.frame-b.frame||a.id.localeCompare(b.id));
  return events.reduce<string[][]>((groups,event,index)=>{
    if(index&&events[index-1].frame===event.frame)groups.at(-1)!.push(event.id);
    else groups.push([event.id]);
    return groups;
  },[]);
}
