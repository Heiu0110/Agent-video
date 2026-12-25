import {list,object,requireValid,sha256,string} from './input.ts';
import type {Json} from '../../orchestrator/runtime.ts';
import {normalizeSource} from './input.ts';

export type SpokenSpan={source:string;text:string;segmentKey?:string};
const technical=/^\s*(?:[-*]\s+)?(?:\*\*)?(?:#{1,6}\s+|\[|(?:visual|camera|action|on[- ]screen|title|caption|music|sound|sfx|setting|đạo diễn|hình ảnh|hành động|chữ trên màn hình|âm thanh)\s*[:：])/iu;
const narrator=/^\s*(?:[-*]\s+)?(?:\*\*)?(?:narration|narrator|voice[- ]?over|lời dẫn|người dẫn)[:：](?:\*\*)?\s*(.+?)\s*$/iu;
const speaker=/^\s*(?:[-*]\s+)?(?:\*\*)?([\p{L}][\p{L} .'-]{0,35})[:：](?:\*\*)?\s*["“](.+)["”]\s*$/u;
const surroundingQuotes=/^["“](.+)["”]$/u;

export function classifyCanonical(script:string,voice:'REQUIRED'|'SILENT'|'UNSPECIFIED',approvedSpoken:readonly SpokenSpan[]=[],segmentBoundaries?:number[]){
  const digest=sha256(script);
  const blocks=normalizeSource({key:'canonical',format:'text',locator:'canonical',sha256:digest,originalText:script,segmentKeys:null,
    ...(segmentBoundaries===undefined?{}:{segmentBoundaries})});
  requireValid(voice!=='SILENT'||!approvedSpoken.length,'Silent plan cannot specify spoken excerpts');
  const annotations:Json[]=[];
  const issues:Json[]=[];
  const keys=new Set<string>();
  for(const span of approvedSpoken){
    const matches=blocks.filter(b=>b.text===span.source&&(span.segmentKey===undefined||b.key===span.segmentKey));
    requireValid(matches.length===1&&span.text.trim()===span.text&&span.text.length>0&&span.source.includes(span.text)&&
      !span.source.split('\n').some(line=>line.includes(span.text)&&technical.test(line)),'Approved narration must bind one exact source span outside technical directions');
    requireValid(!keys.has(matches[0].key),'Multiple approved narration excerpts in one source block require clarification');
    keys.add(matches[0].key);
    const start=span.source.indexOf(span.text);
    requireValid(start===span.source.lastIndexOf(span.text),'Approved speech must identify one exact source span');
    annotations.push({kind:'narration',basis:'SOURCE',value:span.text,classification:'APPROVED_SPOKEN_EXCERPT',
      evidence:[{segmentKey:matches[0].key,quote:span.text,span:{start,end:start+span.text.length}}]});
  }
  for(const block of blocks){
    if(keys.has(block.key))continue;
    let cursor=0;
    for(const quote of block.text.split('\n')){
      const start=cursor;cursor+=quote.length+1;
      if(!quote.trim())continue;
      const evidence=[{segmentKey:block.key,quote,span:{start,end:start+quote.length}}];
      const n=technical.test(quote)?null:narrator.exec(quote),d=technical.test(quote)?null:speaker.exec(quote);
      const line=n?.[1]??d?.[2];
      if(n&&voice==='SILENT'){
        issues.push({kind:'CONFLICTING_PRODUCTION_INTENT',quote,segmentKey:block.key});
      }
      if(line&&voice!=='SILENT'){
        const value=surroundingQuotes.exec(line)?.[1]??line;
        annotations.push({kind:n?'narration':'dialogue',basis:'SOURCE',value,classification:n?'EXPLICIT_NARRATOR_LABEL':'EXPLICIT_QUOTED_SPEAKER',
          ...(d?{speaker:d[1]}:{}),evidence});
      }else{
        annotations.push({kind:'action',basis:'SOURCE',value:quote,classification:technical.test(quote)?'NON_SPOKEN_DIRECTION':'UNCLASSIFIED_AS_SPEECH',
          evidence});
      }
    }
  }
  const voiced=new Set<string>();
  for(const annotation of annotations){
    const a=object(annotation,'Semantic annotation');
    if(a.kind==='narration'||a.kind==='dialogue'){
      const key=string(object(list(a.evidence,'Evidence')[0],'Evidence').segmentKey,'Segment key');
      if(voiced.has(key))issues.push({kind:'AMBIGUOUS_SPEECH_BLOCK',segmentKey:key,quote:string(a.value,'Speech')});
      voiced.add(key);
    }
  }
  return {sourceChecksums:[{key:'canonical',sha256:digest}],annotations,
    issues:issues.map(value=>{const issue=object(value,'Classification issue');return {kind:'MISSING_INFORMATION',
      message:issue.kind,evidence:[{segmentKey:issue.segmentKey,quote:issue.quote}]};}),
    productionVoice:voice};
}
