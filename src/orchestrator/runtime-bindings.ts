import {canonical} from './runtime.ts';
import type {Json} from './runtime.ts';
import {dependencies,productionTasks} from './production-plan.ts';
import type {TaskId} from './production-plan.ts';
import {object,requireValid,sha256,string} from '../skills/s01/input.ts';

const types=['artifactId','runId','revision','checksum','scene','shot','asset','layer','motion','wav','samples',
  'durationMs','frameRange','timeline','frame','frameCount','preview','renderProps'] as const;
type Kind=typeof types[number];
type Producer=TaskId|'early-voice';
export type VerifiedSource={document:Json;pin:Record<string,Json>};
export type BindingProof={consumerPath:string;producer:Producer;sourcePath:string;type:Kind;artifactId:Json;revision:Json;sha256:Json;status:'RESOLVED'};

function ancestors(task:TaskId):Set<TaskId>{
  const result=new Set<TaskId>();
  const visit=(id:TaskId)=>{
    for(const dep of dependencies(id))if(!result.has(dep)){result.add(dep);visit(dep);}
  };
  visit(task);
  return result;
}
const digest=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{64}$/u.test(v);
const int=(v:unknown,min:number)=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=min;
const record=(v:Json)=>v!==null&&typeof v==='object'&&!Array.isArray(v)?v:null;
const exactRef=(v:Record<string,Json>|null)=>v&&typeof v.id==='string'&&int(v.revision,1);
function validateKind(kind:Kind,v:Json,producer:Producer,checkFile:(file:string,digest:string)=>void){
  const r=record(v);
  if(kind==='artifactId')return typeof v==='string'&&/^[0-9a-f-]{36}$/iu.test(v);
  if(kind==='runId')return producer!=='early-voice'&&typeof v==='string'&&/^[a-zA-Z0-9][a-zA-Z0-9_-]*$/u.test(v);
  if(kind==='revision')return int(v,1);
  if(kind==='checksum')return digest(v);
  if(kind==='samples'||kind==='durationMs')return producer==='early-voice'&&int(v,0);
  if(kind==='frameCount')return int(v,1);
  if(kind==='frame')return int(v,0);
  if(kind==='frameRange')return r&&int(r.startFrame,0)&&int(r.endFrame,1)&&Number(r.endFrame)>Number(r.startFrame);
  if(kind==='scene'||kind==='shot'||kind==='asset'||kind==='layer')return exactRef(r)&&typeof r?.key==='string';
  if(kind==='motion'||kind==='timeline')return exactRef(r)&&digest(r?.exportSha256);
  if(!r||typeof r.file!=='string'||!digest(r.sha256))return false;
  if(kind==='wav'&&(producer!=='early-voice'||!r.file.endsWith('.wav')))return false;
  if(kind==='preview'&&(!r.file.endsWith('.mp4')||!digest(r.draftSha256)))return false;
  if(kind==='renderProps'&&!r.file.endsWith('.json'))return false;
  checkFile(r.file,r.sha256);
  return true;
}

export function resolveBindings(task:TaskId,recipe:Json,verified:(producer:Producer)=>VerifiedSource,
  checkFile:(file:string,digest:string)=>void){
  const allowed=ancestors(task);
  const trace:BindingProof[]=[];
  const walk=(value:Json,at:string):Json=>{
    if(Array.isArray(value))return value.map((item,index)=>walk(item,at+'/'+index));
    const entry=record(value);
    if(!entry)return value;
    if(Object.hasOwn(entry,'$bind')){
      requireValid(Object.keys(entry).length===1,'Binding cannot overwrite an authored creative value');
      const slot=object(entry.$bind,'Typed binding');
      const producer=string(slot.producer,'Binding producer') as Producer;
      const type=string(slot.type,'Binding type') as Kind;
      const path=slot.path;
      requireValid(Object.keys(slot).length===3&&types.includes(type)&&Array.isArray(path)&&path.length>1&&path.length<=16&&
        (path[0]==='document'||path[0]==='pin')&&path.slice(1).every(key=>typeof key==='string'&&/^[\w-]{1,80}$/u.test(key)&&
          !['__proto__','constructor','prototype'].includes(key)),'Malformed binding slot');
      requireValid(producer==='early-voice'?allowed.has('s01'):Object.hasOwn(productionTasks,producer)&&allowed.has(producer),
        'Binding producer is outside approved dependencies: '+producer);
      const source=verified(producer);
      requireValid(int(source.pin.revision,1)&&typeof source.pin.id==='string'&&digest(source.pin.artifactSha256),
        'Binding source lacks verified provenance');
      let resolved:Json=path[0]==='pin'?source.pin:source.document;
      for(const key of path.slice(1)){
        requireValid(resolved!==null&&typeof resolved==='object'&&Object.hasOwn(resolved,String(key)),'Missing binding path '+path.join('/'));
        resolved=(resolved as Record<string,Json>)[String(key)];
      }
      requireValid(validateKind(type,resolved,producer,checkFile),'Binding value does not match '+type+' at '+at);
      trace.push({consumerPath:at,producer,sourcePath:path.join('/'),type,artifactId:source.pin.id,
        revision:source.pin.revision,sha256:source.pin.artifactSha256,status:'RESOLVED'});
      return structuredClone(resolved);
    }
    return Object.fromEntries(Object.entries(entry).map(([key,child])=>[key,walk(child,at+'/'+key)]));
  };
  const request=object(walk(recipe,''),'Materialized request');
  return {request,trace,fingerprint:sha256(canonical(request))};
}
