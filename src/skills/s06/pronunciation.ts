import {canonical} from '../../orchestrator/runtime.ts';
import {object,requireValid,sha256} from '../s01/input.ts';
import type {Json} from '../../orchestrator/runtime.ts';

const digits=['không','một','hai','ba','bốn','năm','sáu','bảy','tám','chín'];
function group(n:number,leading=false){
  const h=Math.floor(n/100),t=Math.floor(n/10)%10,u=n%10;
  return [h||leading?digits[h]+' trăm':'',
    t===1?'mười':t>1?digits[t]+' mươi':(h||leading)&&u?'lẻ':'',
    u?(t>1&&u===1?'mốt':t&&u===5?'lăm':digits[u]):''].filter(Boolean).join(' ');
}
export function vietnameseNumber(value:string){
  requireValid(/^(0|[1-9]\d{0,8})$/u.test(value),'Unsupported Vietnamese integer');
  const n=Number(value);
  if(!n)return digits[0];
  const millions=Math.floor(n/1e6),thousands=Math.floor(n/1000)%1000,rest=n%1000;
  return [millions?group(millions)+' triệu':'',thousands?group(thousands,!!millions&&thousands<100)+' nghìn':'',
    rest?group(rest,n>=1000&&rest<100):''].filter(Boolean).join(' ');
}

const units:Record<string,string>={kg:'ki lô gam',km:'ki lô mét',cm:'xen ti mét',mm:'mi li mét',m:'mét',VND:'đồng',USD:'đô la Mỹ','₫':'đồng','%':'phần trăm'};
const acronyms:Record<string,string>={TPHCM:'Thành phố Hồ Chí Minh','TP.HCM':'Thành phố Hồ Chí Minh',VNĐ:'đồng Việt Nam'};
const glossary=['delicious','sweet','salty','spicy','bland','I want a chicken sandwich',"I'd like a chicken sandwich, please",
  'Could I have a cup of coffee, please',"I'd like a cup of coffee, please",'What do you recommend','A glass of water'];
const arpa=/^(?:[A-Z]{1,3}[012]?)(?: [A-Z]{1,3}[012]?){0,30}$/u;

export function planPronunciation(canonicalText:string,value:Json){
  const policy=object(value,'Pronunciation policy');
  requireValid(policy.mode==='VI_BOUNDED'&&Object.keys(policy).every(k=>['mode','overrides'].includes(k)),
    'Unsupported pronunciation policy');
  const overrides=policy.overrides===undefined?{}:object(policy.overrides,'Reviewed English pronunciation overrides');
  requireValid(Object.keys(overrides).length<=12,'Too many pronunciation overrides');
  for(const [word,phones] of Object.entries(overrides)){
    requireValid(/^[A-Za-z][A-Za-z'-]{0,39}$/u.test(word)&&typeof phones==='string'&&arpa.test(phones)&&
      [...canonicalText.matchAll(/[A-Za-z]+(?:['-][A-Za-z]+)*/gu)].some(m=>m[0]===word),'Invalid English pronunciation override');
  }
  const languageSpans=glossary.flatMap(phrase=>{
    const escaped=phrase.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
    return [...canonicalText.matchAll(new RegExp('(?<![\\p{L}])'+escaped+'(?![\\p{L}])','giu'))]
      .map(m=>({start:m.index,end:m.index+m[0].length,language:'en',basis:'KNOWN_PHRASE'}));
  });
  for(const word of Object.keys(overrides)){
    const matches=[...canonicalText.matchAll(/[A-Za-z]+(?:['-][A-Za-z]+)*/gu)].filter(m=>m[0]===word);
    requireValid(matches.every(m=>languageSpans.some(span=>m.index>=span.start&&m.index+m[0].length<=span.end)),
      'English override requires a known English span');
  }
  const changes:{start:number;end:number;from:string;to:string;rule:string}[]=[];
  const issues:{text:string;start:number;reason:string}[]=[];
  const pattern=/(?<![\p{L}\d])(?:\d{1,4}[/-]\d{1,2}[/-]\d{1,4}|\d+(?:[.,]\d+)+(?:[ \t]?(?:kg|km|cm|mm|m|VND|USD|₫|%))?|\d+(?:[ \t]?(?:kg|km|cm|mm|m|VND|USD|₫|%))?|[A-ZĐ]{2,}(?:\.[A-ZĐ]+)*|[A-Za-z]+(?:['-][A-Za-z]+)*)(?![\p{L}\d])/gu;
  const synthesisText=canonicalText.replace(pattern,(token:string,start:number)=>{
    let next=token,rule='';
    if(typeof overrides[token]==='string'){next='['+overrides[token]+']';rule='REVIEWED_CMU_HINT';}
    else if(Object.hasOwn(acronyms,token)){next=acronyms[token];rule='VI_ACRONYM';}
    else if(/^\d/u.test(token)){
      const date=/^(\d{4})-(\d{2})-(\d{2})$/u.exec(token);
      const numeric=/^(0|[1-9]\d{0,8})(?:[ \t]?(kg|km|cm|mm|m|VND|USD|₫|%))?$/u.exec(token);
      if(date){
        const [year,month,day]=date.slice(1).map(Number);
        const actual=new Date(Date.UTC(year,month-1,day));
        if(year>=1000&&actual.getUTCFullYear()===year&&actual.getUTCMonth()===month-1&&actual.getUTCDate()===day){
          next=(/ngày\s+$/iu.test(canonicalText.slice(0,start))?'':'ngày ')+vietnameseNumber(String(day))+' tháng '+vietnameseNumber(String(month))+' năm '+vietnameseNumber(String(year));
          rule='ISO_DATE';
        }
      }else if(numeric&&!languageSpans.some(span=>start>=span.start&&start<span.end)){
        next=vietnameseNumber(numeric[1])+(numeric[2]?' '+units[numeric[2]]:'');rule=numeric[2]?'VI_UNIT':'VI_INTEGER';
      }
      if(!rule)issues.push({text:token,start,reason:'AMBIGUOUS_NUMBER_OR_DATE'});
    }else if(/^[A-ZĐ]{2,}$/u.test(token))issues.push({text:token,start,reason:'UNKNOWN_ACRONYM'});
    if(rule)changes.push({start,end:start+token.length,from:token,to:next,rule});
    return next;
  });
  const sentenceBoundaries=[...canonicalText.matchAll(/[!?。]|\.(?=\s|$)/gu)].map(m=>m.index+1);
  return {version:'VI_BOUNDED_V1',canonicalSha256:sha256(canonicalText),synthesisText,changes,languageSpans,issues,
    sentenceBoundaries,delivery:'PUNCTUATION_AND_WHOLE_TURN_ONLY'};
}

const words=(s:string)=>s.normalize('NFC').toLocaleLowerCase('vi').match(/[\p{L}\d]+(?:['’][\p{L}]+)*/gu)??[];
export function compareTranscript(expected:string,observed:string){
  const a=words(expected),b=words(observed);
  requireValid(a.length>0&&a.length<=500&&b.length<=500,'Transcript outside bounded QA scope');
  const cost=Array.from({length:a.length+1},(_,i)=>Array.from({length:b.length+1},(_,j)=>i?j?0:i:j));
  for(let i=1;i<=a.length;i++)for(let j=1;j<=b.length;j++)
    cost[i][j]=Math.min(cost[i-1][j]+1,cost[i][j-1]+1,cost[i-1][j-1]+Number(a[i-1]!==b[j-1]));
  const findings:{kind:string;expected?:string;observed?:string}[]=[];
  let i=a.length,j=b.length;
  while(i||j){
    if(i&&j&&cost[i][j]===cost[i-1][j-1]+Number(a[i-1]!==b[j-1])){
      if(a[i-1]!==b[j-1])findings.push({kind:'SUBSTITUTED',expected:a[i-1],observed:b[j-1]});i--;j--;
    }else if(i&&cost[i][j]===cost[i-1][j]+1){findings.push({kind:'MISSING',expected:a[--i]});}
    else{const observed=b[--j];findings.push({kind:observed===b[j-1]||observed===b[j+1]?'POSSIBLE_REPEAT':'UNEXPECTED',observed});}
  }
  const distance=cost[a.length][b.length];
  return {method:'TOKEN_EDIT_DISTANCE',wordErrorRate:distance/a.length,findings:findings.reverse(),
    status:distance?'REVIEW_REQUIRED':'TRANSCRIPT_MATCH',pronunciation:'NOT_EVALUATED'};
}

export function pronunciationRecovery(currentTake:number,attempts:number,prepared:ReturnType<typeof planPronunciation>,observed:string|null,expectedSpokenText?:string){
  requireValid(Number.isSafeInteger(currentTake)&&currentTake>=0&&Number.isSafeInteger(attempts)&&attempts>=0,'Invalid retake state');
  if(observed===null||prepared.issues.length||!expectedSpokenText)return {status:'REVIEW_REQUIRED',reason:'Confirmed transcript input and unambiguous normalization are required'};
  const qa=compareTranscript(expectedSpokenText,observed);
  if(!qa.findings.length)return {status:'TRANSCRIPT_MATCH',qa};
  if(attempts>=2||!prepared.changes.length)return {status:'REVIEW_REQUIRED',qa};
  return {status:'RETAKE_ONE_TURN',take:currentTake+1,attempts:attempts+1,qa,
    synthesisPin:sha256(canonical(prepared))};
}

export async function recoverPronunciationTurn<T extends {observed:string|null;sampleFrames:number;wavSha256:string}>(
  prepared:ReturnType<typeof planPronunciation>, expectedSpokenText:string, initialTake:number, first:T,
  regenerate:(input:{take:number;synthesisText:string;canonicalSha256:string})=>Promise<T>,
){
  let current=first,take=initialTake,attempts=0;
  const takes:{take:number;sampleFrames:number;wavSha256:string}[]=[];
  while(true){
    requireValid(Number.isSafeInteger(current.sampleFrames)&&current.sampleFrames>0&&
      /^[a-f0-9]{64}$/u.test(current.wavSha256),'Retake did not return measured WAV evidence');
    takes.push({take,sampleFrames:current.sampleFrames,wavSha256:current.wavSha256});
    const decision=pronunciationRecovery(take,attempts,prepared,current.observed,expectedSpokenText);
    if(decision.status!=='RETAKE_ONE_TURN'||decision.take===undefined)return {decision,attempts,takes,
      timing:{sampleFrames:current.sampleFrames,durationMs:Math.ceil(current.sampleFrames/48),
        voiceFramesAt30:Math.ceil(current.sampleFrames/1600)},invalidation:'S05_S06_CONSUMERS_OF_THIS_WAV_PIN'};
    take=decision.take;
    attempts++;
    current=await regenerate({take,synthesisText:prepared.synthesisText,canonicalSha256:prepared.canonicalSha256});
  }
}
