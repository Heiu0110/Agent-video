import {list, object, requireValid, sha256,string} from '../skills/s01/input.ts';
import {canonical} from './runtime.ts';
import type {Json} from './runtime.ts';
import type {Brief, TaskId} from './production-plan.ts';
import {productionTasks} from './production-plan.ts';
import {classifyCanonical} from '../skills/s01/classification.ts';
import {nativeCreative} from './native-creative.ts';
import type {loadNativePreview} from './native-preview.ts';

export const directorVersion = 'DIRECTOR-1.0';

export function selectPolicy(brief: Brief, explicit?: string) {
  const instruction = brief.metadata.productionHandoff;
  const selected = explicit ?? (instruction && typeof instruction === 'object' && !Array.isArray(instruction)
    ? instruction.policy : undefined) ?? 'AUTONOMOUS_PRODUCTION';
  requireValid(selected === 'DIRECTOR' || selected === 'ENGINEERING' || selected === 'AUTONOMOUS_PRODUCTION', 'Unsupported production policy');
  return selected;
}

export function scopedTemplates(brief:Brief,scopeValue:Json,submitted:Record<string,Json>){
  const scope=object(scopeValue,'Director scope');
  requireValid(scope.version==='DIRECTOR-SCOPE-1.0'&&
    Object.keys(scope).every(k=>['version','voice','spoken','recipes','earlyVoice'].includes(k)),'Unsupported Director scope');
  const voice=scope.voice;
  requireValid(voice==='REQUIRED'||voice==='SILENT'||voice==='UNSPECIFIED','Director scope must declare voice intent');
  const spoken=list(scope.spoken,'Approved spoken spans').map(entry=>{
    const span=object(entry,'Spoken span');
    return {source:string(span.source,'Exact source block'),text:string(span.text,'Exact spoken excerpt'),
      ...(span.segmentKey===undefined?{}:{segmentKey:string(span.segmentKey,'Exact source segment key')})};
  });
  const recipes=object(scope.recipes,'Bounded production recipes');
  requireValid(!Object.hasOwn(recipes,'s01')&&Object.keys(recipes).every(id=>Object.hasOwn(productionTasks,id)),'Unknown or reserved scope recipe');
  for(const [id,value] of Object.entries(recipes)){
    const recipe=object(value,'Scoped recipe');
    requireValid(Object.keys(productionTasks[id as TaskId].deps).every(key=>!Object.hasOwn(recipe,key)),
      'Scope recipe cannot prebind verified upstream: '+id);
  }
  const handoff=object(brief.metadata.productionHandoff??{},'Production handoff');
  const boundaries=handoff.segmentBoundaries===undefined?undefined:list(handoff.segmentBoundaries,'Canonical segmentation').map(value=>{
    requireValid(typeof value==='number','Canonical segmentation offset must be numeric');return value;
  });
  const templates:Record<string,Json>={...recipes,s01:{analysis:classifyCanonical(brief.script,voice,spoken,boundaries)}};
  for(const [key,value] of Object.entries(submitted)){
    requireValid(Object.hasOwn(recipes,key),'Task is outside approved recipe scope: '+key);
    const recipe=object(recipes[key],'Scoped recipe'), request=object(value,'Late execution recipe');
    const dependencyKeys=Object.keys(productionTasks[key as TaskId].deps);
    const {creative,bindings}=Object.fromEntries(['creative','bindings'].map(name=>[name,Object.fromEntries(
      Object.entries(request).filter(([field])=>(name==='bindings')===dependencyKeys.includes(field)))]));
    requireValid(dependencyKeys.every(field=>!Object.hasOwn(recipe,field))&&canonical(recipe)===canonical(creative),
      'Late request changes approved recipe content: '+key);
    templates[key]={...recipe,...bindings};
  }
  return templates;
}

export function creativePackage(runId: string, brief: Brief, templates: Record<string, Json>, preferences: Json = {},scope?:Json,
  preview?:ReturnType<typeof loadNativePreview>) {
  const nativeCreativePackage=nativeCreative(brief,scope,'DIRECTOR');
  for (const [id, value] of Object.entries(templates)) {
    const task = object(value, 'Director task ' + id);
    requireValid(task.approval == null && task.humanReview == null &&
      (id !== 's07' || task.typography==null || object(task.typography,'Typography direction').approval==null) &&
      (id !== 's01' || object(task.analysis ?? {}, 'Semantic analysis').approval == null),
    'Director task must not supply a native approval: ' + id);
  }
  const content = {policy: scope===undefined?directorVersion:'DIRECTOR-1.1', runId, canonicalScript: brief.script, metadata: brief.metadata,
    ...(nativeCreativePackage?{nativeCreativePackage}:{}),
    ...(preview?{nativePreview:{file:preview.file,sha256:preview.sha256,renderer:preview.receipt.renderer,
      selection:preview.receipt.selection,mp4Sha256:preview.receipt.mp4Sha256}}:{}),
    ...(scope===undefined?{tasks:templates}:{scope,semanticPolicy:'s01-source-classification-1'}),
    preferences, derivedLifecycle: ['s05-freeze from exact DRAFT plus measured alignment', 's06-final from exact PROVISIONAL plan and FROZEN timeline'],
    authority: scope===undefined?'DELEGATE_EXACT_TASKS':'DELEGATE_BOUNDED_RECIPES'};
  return {content, fingerprint: sha256(canonical(content))};
}

export function creativeAuthorization(expected: ReturnType<typeof creativePackage>, submitted: Json | undefined) {
  if (submitted === undefined) return null;
  const approval = object(submitted, 'Human creative approval');
  requireValid(approval.decision === 'APPROVE_AND_DELEGATE' && approval.fingerprint === expected.fingerprint &&
    typeof approval.reviewer === 'string' && approval.reviewer.trim().length > 0,
  'Creative package changed or human delegation is missing');
  requireValid(!expected.content.nativeCreativePackage||expected.content.nativePreview,
    'Native creative authorization requires a rendered preview receipt');
  return {kind: 'HUMAN_CREATIVE_APPROVAL', reviewer: approval.reviewer.trim(), fingerprint: expected.fingerprint};
}

export type AutonomousAuthority = {kind:'AUTONOMOUS_EXECUTION';fingerprint:string;intakeSha256:string};

export function delegatedDecision(id: TaskId, authorization: NonNullable<ReturnType<typeof creativeAuthorization>> | AutonomousAuthority,
  fingerprint: Json, evidence: Json, reuse = false) {
  requireValid(id !== 's07', 'Human playback cannot be delegated');
  requireValid(typeof fingerprint === 'string' && /^[a-f0-9]{64}$/.test(fingerprint), 'Native review fingerprint is invalid');
  const autonomous=authorization.kind==='AUTONOMOUS_EXECUTION';
  return {kind: autonomous ? (reuse?'INTERNAL_ACCEPTANCE_REUSE':'INTERNAL_ACCEPTANCE') :
    reuse ? 'APPROVAL_REUSE' : 'DELEGATED_CREATIVE_DECISION', task: id, fingerprint,
    authority: authorization, evidence,
    native: {reviewer: autonomous?'AUTONOMOUS_SYSTEM':'DIRECTOR_DELEGATE', fingerprint}};
}
