import {StepError} from '../../orchestrator/runtime.ts';
import {list,object,string} from '../s01/input.ts';
import type {Json} from '../../orchestrator/runtime.ts';
import type {Doc} from './input.ts';

const records=(value:Json,label:string)=>list(value,label).map(item=>object(item,label));

export function narrationExcerpts(script:Doc,segment:Doc):string[]{
  const text=string(segment.text,'Approved segment text');
  const ref=segment.sourceRef===undefined?null:object(segment.sourceRef,'Script source reference');
  const annotations=records(script.annotations??[],'Approved annotations').filter(a=>
    a.basis==='SOURCE'&&(a.kind==='narration'||a.kind==='dialogue')&&
    records(a.evidence,'Narration evidence').some(e=>e.segmentKey===segment.key&&ref!==null&&
      e.sourceKey===ref.key&&e.sha256===ref.sha256&&typeof e.quote==='string'&&text.includes(e.quote)&&
      typeof a.value==='string'&&e.quote.includes(a.value)));
  const excerpts=annotations.map(a=>string(a.value,'Narration text'));
  for(const match of text.matchAll(/^(?:Lời dẫn|Lời thoại|Narration|Dialogue):\s*["“]([^"”\r\n]+)["”]\s*$/gimu)){
    excerpts.push(match[1]);
  }
  return [...new Set(excerpts)];
}

export function exactNarration(script:Doc,segment:Doc,claim:string):string|null{
  const excerpts=narrationExcerpts(script,segment);
  if(excerpts.length>1) throw new StepError('REVIEW','Ambiguous approved narration for segment '+String(segment.id));
  if(!excerpts.length) return null;
  const [text]=excerpts;
  if(claim===text) return text;
  const labeled=/^(?:Lời dẫn|Lời thoại|Narration|Dialogue):\s*["“]([^"”\r\n]+)["”]$/iu.exec(claim);
  return labeled?.[1]===text?text:null;
}
