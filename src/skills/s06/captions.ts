import {requireValid} from '../s01/input.ts';
import {quantizeFrame} from './dsp.ts';
export type Caption={startFrame:number;endFrame:number;segmentId:string;segmentRevision:number;text:string};
export function phrases(text:string){
  return [...new Intl.Segmenter('vi',{granularity:'sentence'}).segment(text)]
    .map(({segment})=>({text:segment.trim(),phrases:segment.trim().split(/(?<=[,;:])\s+/u),
      pronunciationHints:[] as string[],pauseAfterMs:200}));
}
export function renderCaptions(cues:Caption[],totalFrames:number,n:number,d:number){
  let end=0;
  const stamp=(ms:number)=>{
    const prefix=[Math.floor(ms/3600000),Math.floor(ms/60000)%60,Math.floor(ms/1000)%60]
      .map(v=>String(v).padStart(2,'0')).join(':');
    return prefix+','+String(ms%1000).padStart(3,'0');
  };
  const blocks=cues.map((cue,index)=>{
    const {startFrame,endFrame,text}=cue;
    requireValid(Number.isInteger(startFrame)&&Number.isInteger(endFrame)&&startFrame>=end&&endFrame<=totalFrames&&
      startFrame<endFrame&&text.trim()===text&&text.length>0&&!/\r|\n\s*\n|-->/u.test(text),'Caption range, order, overlap or text invalid');
    const start=quantizeFrame(startFrame,n,d,1000),stop=quantizeFrame(endFrame,n,d,1000);
    requireValid(stop-start>=350,'Caption display interval too short');
    end=endFrame;
    return (index+1)+'\n'+stamp(start)+' --> '+stamp(stop)+'\n'+text;
  });
  return blocks.length?blocks.join('\n\n')+'\n':'';
}
