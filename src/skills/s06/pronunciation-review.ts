import {canonical} from '../../orchestrator/runtime.ts';
import {requireValid,sha256} from '../s01/input.ts';
import type {planPronunciation} from './pronunciation.ts';

export type PronunciationRule={
  language:'en';canonicalExpression:string;synthesisOverride:string;
  scope:{voiceId:'CUSTOM_VN_F01'|'CUSTOM_VN_F02';backend:'omnivoice';modelRevision:string};
  evidenceSha256:string;ownerApproval:{status:'APPROVED'|'PENDING';reviewer:string};revision:number;checksum:string;
};

export function approvedPronunciationOverrides(rules:readonly PronunciationRule[],scope:PronunciationRule['scope']){
  const overrides:Record<string,string>={};
  for(const {checksum,...rule} of rules){
    requireValid(checksum===sha256(canonical(rule)),'Pronunciation rule checksum mismatch');
    if(canonical(rule.scope)!==canonical(scope)||rule.ownerApproval.status!=='APPROVED')continue;
    requireValid(rule.ownerApproval.reviewer.trim()&&Number.isSafeInteger(rule.revision)&&rule.revision>0&&
      /^[a-f0-9]{64}$/u.test(rule.evidenceSha256)&&/^[A-Za-z][A-Za-z'-]{0,39}$/u.test(rule.canonicalExpression)&&
      /^(?:[A-Z]{1,3}[012]?)(?: [A-Z]{1,3}[012]?){0,30}$/u.test(rule.synthesisOverride),
      'Invalid approved pronunciation rule');
    requireValid(!Object.hasOwn(overrides,rule.canonicalExpression),'Conflicting approved pronunciation rule');
    Object.defineProperty(overrides,rule.canonicalExpression,{value:rule.synthesisOverride,enumerable:true});
  }
  return overrides;
}

export function pronunciationSpans(text:string,prepared:ReturnType<typeof planPronunciation>){
  const index=(offset:number)=>offset+prepared.changes.filter(x=>x.end<=offset).reduce((n,x)=>n+x.to.length-x.from.length,0);
  const ranges=[
    ...prepared.changes.filter(x=>x.rule!=='REVIEWED_CMU_HINT').map(x=>({start:x.start,end:x.end,
      kind:x.rule==='ISO_DATE'?'VI_DATE':x.rule==='VI_INTEGER'?'VI_NUMBER':'VI_ABBREVIATION_OR_UNIT',language:'vi'})),
    ...prepared.languageSpans.map(x=>({start:x.start,end:x.end,
      kind:/\s/u.test(text.slice(x.start,x.end))?'EN_PHRASE_OR_SENTENCE':'EN_VOCABULARY',language:'en'})),
  ].sort((a,b)=>a.start-b.start||b.end-a.end);
  const spans:{start:number;end:number;kind:string;language:string;canonicalText:string;normalizedSynthesisText:string}[]=[];
  let cursor=0;
  const add=(start:number,end:number,kind:string,language:string)=>{
    if(start>=end||!/[\p{L}\d]/u.test(text.slice(start,end)))return;
    spans.push({start,end,kind,language,canonicalText:text.slice(start,end),
      normalizedSynthesisText:prepared.synthesisText.slice(index(start),index(end))});
  };
  for(const r of ranges){
    if(r.start<cursor)continue;
    add(cursor,r.start,'VI_NARRATION','vi');
    add(r.start,r.end,r.kind,r.language);
    cursor=r.end;
  }
  add(cursor,text.length,'VI_NARRATION','vi');
  const boundaries=spans.flatMap((span,i)=>i&&spans[i-1].language!==span.language?
    [{offset:span.start,from:spans[i-1].language,to:span.language,audioTimeRange:null}]:[]);
  return {spans,boundaries};
}

export function conservativePronunciationSelection(input:{
  existingWavSha256:string;candidateWavSha256:string;attempts:number;
  technicalPass:boolean;identityAndCanonicalMatch:boolean;ownerApprovedSha256?:string;
}){
  const pin=(v:string)=>/^[a-f0-9]{64}$/u.test(v);
  requireValid(pin(input.existingWavSha256)&&pin(input.candidateWavSha256)&&
    Number.isSafeInteger(input.attempts)&&input.attempts>=0,'Invalid pronunciation selection evidence');
  if(input.technicalPass&&input.identityAndCanonicalMatch&&input.attempts<=2&&
    input.ownerApprovedSha256===input.candidateWavSha256)
    return {status:'OWNER_APPROVED',selectedWavSha256:input.candidateWavSha256};
  return {status:'HUMAN_REVIEW_REQUIRED',selectedWavSha256:input.existingWavSha256};
}
