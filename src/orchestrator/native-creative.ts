import {canonical} from './runtime.ts';
import type {Json} from './runtime.ts';
import {list, object, requireValid, sha256, string} from '../skills/s01/input.ts';
import {productionProfiles} from './production-profiles.ts';
import type {Brief, TaskId} from './production-plan.ts';

const owners = {
  CHARACTER:'s03', BACKGROUND:'s03', PROP:'s03', ILLUSTRATION:'s03', STATE:'s03',
  MOTION:'s04', TYPOGRAPHY:'s07', LAYOUT:'s07', REVEAL:'s07',
} as const;
type Kind = keyof typeof owners;
const stableId = /^[a-z][a-z0-9_-]{0,63}$/u;
const digest = /^[a-f0-9]{64}$/u;
type RecordJson = Record<string, Json>;
type Component = {
  id:string; kind:Kind; shot:string; key:string; owner:(typeof owners)[Kind];
  dependencies:string[]; variant?:string;
};
const nested = (value:Json|undefined, label:string) => object(value,label);
const rows = (value:Json|undefined, label:string) => list(value,label).map(item=>object(item,label));
function find(items:RecordJson[], field:string, value:string, label:string) {
  const matches=items.filter(item=>item[field]===value);
  requireValid(matches.length===1,'Missing or ambiguous creative '+label+': '+value);
  return matches[0];
}
function key(value:Json|undefined,label:string) {
  const id=string(value,label);
  requireValid(stableId.test(id),'Invalid '+label+': '+id);
  return id;
}
function hash(value:Json) { return sha256(canonical(value)); }

/** SPP metadata owns identity and policy. The existing bounded scope owns every recipe. */
export function nativeCreative(brief:Brief, scope:Json|undefined, policy:string) {
  const notes=brief.metadata.sourceNotes;
  if(notes===undefined)return undefined;
  const value=object(notes,'SPP source notes').nativeCreativePackage;
  if(value===undefined)return undefined;
  requireValid((policy==='DIRECTOR'||policy==='AUTONOMOUS_PRODUCTION')&&scope!==undefined,
    'Native creative package requires a bounded production scope');
  const manifest=object(value,'Native creative manifest');
  requireValid(manifest.version==='NATIVE-CREATIVE-1.0'&&typeof manifest.revision==='number'&&
    Number.isSafeInteger(manifest.revision)&&manifest.revision>0,'Invalid native creative manifest version or revision');
  requireValid(Object.keys(manifest).every(field=>['version','revision','scriptSha256','timing','components','limitations'].includes(field)),
    'Unexpected native creative field');
  requireValid(manifest.scriptSha256===sha256(brief.script),'Native creative Canonical Script digest mismatch');
  const direction=object(brief.metadata.sceneProductionDirection,'Creative direction');
  requireValid(Object.keys(direction).length>0,'Native creative direction is empty');
  const profile=object(brief.metadata.productionBrief,'Production brief').productionProfile;
  requireValid(productionProfiles.some(item=>item===profile),'Native creative production profile must be explicit');
  const limitations=list(manifest.limitations,'Capability limitations').map(item=>string(item,'Capability limitation'));
  requireValid(limitations.every(item=>item.trim()),'Capability limitations must be explicit');
  const bounded=object(scope,'Director scope');
  const timing=manifest.timing;
  requireValid(timing==='FIXED'||timing==='MEASURED_BINDINGS','Unknown creative timing policy');
  requireValid(timing!=='MEASURED_BINDINGS'||bounded.earlyVoice!==undefined,'Measured creative timing requires Early Voice');
  const recipes=object(bounded.recipes,'Native recipes');
  for(const stage of ['s02','s03','s04','s05-draft','s06-provisional','s07'])object(recipes[stage],'Required recipe '+stage);
  const timingBindings:string[]=[];
  function inspectBindings(value:Json,path:string) {
    if(Array.isArray(value)){value.forEach((item,index)=>inspectBindings(item,path+'/'+index));return;}
    if(!value||typeof value!=='object')return;
    if(Object.hasOwn(value,'$bind')){
      const bind=object(value.$bind,'Native creative binding');
      if(bind.producer==='early-voice'){
        requireValid(timing==='MEASURED_BINDINGS','Fixed creative timing forbids Early Voice substitutions');
        const type=String(bind.type);
        if(['frame','frameRange','frameCount','durationMs','samples'].includes(type)){
          requireValid(/\/(?:startMs|endMs|frame|startFrame|endFrame|timeline|totalFrames|frames|durationFrames|durationSamples)$/u.test(path),
            'Creative timing binding targets a non-timing field: '+path);
          timingBindings.push(path);
        }else{
          const legalReference=(type==='artifactId'&&path.endsWith('/segmentId'))||
            (type==='revision'&&path.endsWith('/segmentRevision'))||
            (type==='wav'&&/^\/s06-provisional\/plan\/assets\/\d+$/u.test(path));
          requireValid(legalReference,'Early Voice binding targets an unexpected creative field: '+path);
        }
      }
      return;
    }
    for(const [name,child] of Object.entries(value))inspectBindings(child,path+'/'+name);
  }
  inspectBindings(recipes,'');

  const board=object(object(recipes.s02,'Storyboard recipe').plan,'Storyboard plan');
  const shots=rows(board.scenes,'Scenes').flatMap(scene=>rows(scene.shots,'Shots'));
  const design=object(object(recipes.s03,'Asset recipe').design,'Visual design');
  const motion=object(object(recipes.s04,'Motion recipe').plan,'Motion plan');
  const edit=object(object(recipes['s05-draft'],'Edit recipe').edit,'Edit plan');
  const render=object(recipes.s07,'Render recipe');
  const components:Component[]=rows(manifest.components,'Required creative components').map(item=>{
    const id=key(item.id,'Component ID'), kind=string(item.kind,'Component kind') as Kind;
    requireValid(Object.hasOwn(owners,kind)&&item.owner===owners[kind],'Invalid creative owner: '+id);
    requireValid(Object.keys(item).every(field=>['id','kind','shot','key','owner','dependencies','variant'].includes(field)),
      'Unexpected component field: '+id);
    const variant=item.variant===undefined?undefined:key(item.variant,'Layer variant');
    requireValid(owners[kind]==='s03'&&kind!=='STATE'?variant!==undefined:variant===undefined,'Invalid variant for '+id);
    return {id,kind,owner:owners[kind],shot:key(item.shot,'Shot key'),key:key(item.key,'Native key'),
      dependencies:list(item.dependencies,'Creative dependencies').map(dep=>key(dep,'Dependency ID')),...(variant?{variant}:{})};
  });
  const byId=new Map(components.map(item=>[item.id,item]));
  requireValid(components.length>0&&byId.size===components.length,'Missing or duplicate creative component identity');
  requireValid(new Set(components.map(item=>JSON.stringify([item.kind,item.shot,item.key]))).size===components.length,
    'Duplicate required creative target');
  const checked=new Set<string>();
  function dependencies(component:Component,active=new Set<string>()) {
    if(checked.has(component.id))return;
    requireValid(!active.has(component.id),'Creative dependency cycle: '+component.id);
    active.add(component.id);
    for(const id of component.dependencies){
      const dep=byId.get(id);
      requireValid(dep&&dep.shot===component.shot,'Creative dependency shot mismatch: '+component.id+' → '+id);
      dependencies(dep!,active);
    }
    active.delete(component.id);
    checked.add(component.id);
  }
  for(const component of components){
    dependencies(component);
    const shot=find(shots,'key',component.shot,'storyboard shot');
    requireValid(rows(edit.clips,'Edit clips').some(clip=>clip.shotKey===component.shot),'Creative shot absent in edit: '+component.shot);
    if(component.owner==='s03'){
      const state=find(rows(design.states,'Visual states'),'shotKey',component.shot,'visual state');
      if(component.kind==='STATE'){
        requireValid(state.key===component.key,'Creative state key mismatch: '+component.id);
        continue;
      }
      const layer=find(rows(design.layers,'Visual layers'),'key',component.key,'asset layer');
      find(rows(layer.variants,'Layer variants'),'key',component.variant!,'asset variant');
      requireValid(list(shot.assetKeys,'Shot asset requirements').includes(layer.requirementKey),'Creative asset requirement mismatch: '+component.id);
      requireValid(find(rows(state.uses,'State layer uses'),'layer',component.key,'state layer').variant===component.variant,
        'Creative state variant mismatch: '+component.id);
    }else if(component.owner==='s04'){
      const shotMotion=find(rows(motion.shots,'Motion shots'),'shotKey',component.shot,'motion shot');
      const layer=find(rows(shotMotion.layers,'Motion layers'),'layer',component.key,'authored motion');
      const track=rows(layer.track,'Authored motion track');
      requireValid(new Set(track.map(frame=>canonical(frame.pose))).size>1,
        'Required creative motion needs an authored pose change: '+component.id);
      requireValid(component.dependencies.some(id=>byId.get(id)?.owner==='s03'&&byId.get(id)?.key===component.key),
        'Required motion needs its exact visual layer dependency: '+component.id);
    }else{
      const typography=object(object(render.typography,'Render typography').direction,'Typography direction');
      const cue=find(rows(typography.cues,'Typography cues'),'id',component.key,'typography cue');
      if(component.kind==='LAYOUT')object(object(cue.component,'Required layout component').placement,'Required explicit placement');
      if(component.kind==='REVEAL')object(cue.motion,'Required reveal motion');
    }
  }
  // Resolve media through the ordinary Coordinator pin checks. No second recipe copy.
  const identity={version:'NATIVE-CREATIVE-1.0',revision:manifest.revision,scriptSha256:manifest.scriptSha256,
    directionSha256:hash(direction),recipeSha256:hash(recipes),scopeSha256:hash(bounded),
    productionContextSha256:hash(Object.fromEntries(Object.entries(brief.metadata).filter(([name])=>name!=='sourceNotes'))),
    profile,timing,timingBindings,limitations,components};
  return {...identity,checksum:hash(identity)};
}

export function checkCreativeHandoff(pkg:ReturnType<typeof nativeCreative>, stage:TaskId, doc:RecordJson, request:RecordJson) {
  if(!pkg)return;
  const relevant=pkg.components.filter(item=>item.owner===stage);
  if(stage==='s02'){
    const shots=rows(object(doc.storyboard,'Exported storyboard').scenes,'Exported scenes')
      .flatMap(scene=>rows(scene.shots,'Exported shots'));
    for(const shot of new Set(pkg.components.map(item=>item.shot)))find(shots,'key',shot,'exported storyboard shot');
  }
  if(stage==='s03'){
    for(const item of relevant){
      const matches=rows(doc.states,'Exported visual states').filter(state=>object(state.shotRef,'State shot').key===item.shot);
      requireValid(matches.length===1,'Missing creative state in export: '+item.id);
      if(item.kind==='STATE'){
        requireValid(matches[0].key===item.key,'Exported creative state changed: '+item.id);
        continue;
      }
      const layer=find(rows(doc.layers,'Exported layers'),'key',item.key,'exported layer');
      requireValid(rows(matches[0].layers,'Exported placements').some(use=>use.layerId===layer.id&&use.variant===item.variant),
        'Creative layer lost from exported state: '+item.id);
    }
  }
  if(stage==='s04'){
    const plan=nested(nested(doc.reviewContent,'Motion review').plan,'Exported motion plan');
    if(!relevant.length)return;
    const authored=rows(object(request.plan,'Resolved motion recipe').shots,'Resolved motion shots');
    for(const item of relevant){
      const shot=find(rows(plan.shots,'Exported motion shots'),'key',item.shot,'exported motion shot');
      const layer=find(rows(shot.layers,'Exported motion layers'),'key',item.key,'exported motion layer');
      const variant=pkg.components.find(dep=>item.dependencies.includes(dep.id)&&dep.owner==='s03'&&dep.key===item.key)?.variant;
      const authoredShot=find(authored,'shotKey',item.shot,'resolved motion shot');
      const expected=find(rows(authoredShot.layers,'Resolved motion layers'),'layer',item.key,'resolved motion layer');
      requireValid(layer.variant===variant&&canonical(layer.track)===canonical(expected.track),
        'Creative motion dependency lost from export: '+item.id);
    }
  }
  if(stage==='s05-draft'||stage==='s05-freeze'){
    const edit=object(object(doc.reviewContent,'Timeline review').edit,'Exported edit');
    const clips=rows(object(edit.map,'Exported edit map').clips,'Exported clips');
    for(const item of pkg.components)requireValid(clips.some(clip=>clip.shotKey===item.shot),
      'Required creative shot lost from timeline: '+item.shot);
  }
}

export function checkCreativeRender(pkg:ReturnType<typeof nativeCreative>, request:RecordJson, timeline:RecordJson) {
  const required=pkg?.components.filter(item=>item.owner==='s07')??[];
  if(!required.length)return;
  const direction=object(object(request.typography,'Resolved render typography').direction,'Resolved typography direction');
  const cues=rows(direction.cues,'Resolved typography cues');
  const edit=object(object(timeline.reviewContent,'Frozen review').edit,'Frozen edit');
  const clips=rows(object(edit.map,'Frozen edit map').clips,'Frozen clips');
  for(const item of required){
    const cue=find(cues,'id',item.key,'resolved typography cue');
    const start=cue.startFrame,end=cue.endFrame;
    requireValid(typeof start==='number'&&Number.isSafeInteger(start)&&typeof end==='number'&&Number.isSafeInteger(end)&&start<end,
      'Invalid resolved creative cue range: '+item.id);
    requireValid(clips.filter(clip=>clip.shotKey===item.shot).some(clip=>{
      const range=object(clip.timeline,'Frozen clip range');
      return typeof range.startFrame==='number'&&typeof range.endFrame==='number'&&start>=range.startFrame&&end<=range.endFrame;
    }),'Creative cue moved outside its approved shot: '+item.id);
  }
}
