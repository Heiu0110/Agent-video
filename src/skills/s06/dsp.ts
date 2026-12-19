import {requireValid} from '../s01/input.ts';
export const rate=48000;
export const dbGain=(db:number)=>10**(db/20);
export function quantizeFrame(frame:number,numerator:number,denominator:number,units=rate){
  requireValid(Number.isSafeInteger(frame)&&frame>=0&&Number.isSafeInteger(numerator)&&numerator>0&&
    Number.isSafeInteger(denominator)&&denominator>0&&Number.isSafeInteger(units)&&units>0,'Invalid timebase');
  const n=BigInt(frame)*BigInt(denominator)*BigInt(units), d=BigInt(numerator);
  const result=Number((2n*n+d)/(2n*d));
  requireValid(Number.isSafeInteger(result),'Timebase overflow');
  return result;
}
export function encodeWav(stereo:Float32Array){
  requireValid(stereo.length%2===0,'Expected complete stereo samples');
  const bytes=Buffer.alloc(44+stereo.length*2);
  bytes.write('RIFF');bytes.writeUInt32LE(bytes.length-8,4);bytes.write('WAVEfmt ',8);
  bytes.writeUInt32LE(16,16);bytes.writeUInt16LE(1,20);bytes.writeUInt16LE(2,22);bytes.writeUInt32LE(rate,24);
  bytes.writeUInt32LE(rate*4,28);bytes.writeUInt16LE(4,32);bytes.writeUInt16LE(16,34);bytes.write('data',36);
  bytes.writeUInt32LE(stereo.length*2,40);
  stereo.forEach((v,i)=>{
    requireValid(Number.isFinite(v)&&Math.abs(v)<=1,'Mix clips or contains invalid samples');
    bytes.writeInt16LE(Math.round(v<0?v*32768:v*32767),44+i*2);
  });
  return bytes;
}
export function decodeWav(bytes:Buffer){
  requireValid(bytes.length>=44&&bytes.toString('ascii',0,4)==='RIFF'&&bytes.toString('ascii',8,12)==='WAVE','Expected PCM WAV');
  let format=false;
  for(let offset=12;offset+8<=bytes.length;){
    const code=bytes.toString('ascii',offset,offset+4),size=bytes.readUInt32LE(offset+4),start=offset+8;
    requireValid(start+size<=bytes.length,'Truncated WAV');
    if(code==='fmt '){
      format=size>=16&&bytes.readUInt16LE(start)===1&&bytes.readUInt16LE(start+2)===2&&
        bytes.readUInt32LE(start+4)===rate&&bytes.readUInt16LE(start+14)===16;
    }
    if(code==='data'){
      requireValid(format&&size>0&&size%4===0,'WAV must be 48 kHz PCM stereo after normalization');
      return Float32Array.from({length:size/2},(_,i)=>bytes.readInt16LE(start+i*2)/32768);
    }
    offset=start+size+(size%2);
  }
  throw new Error('WAV has no sample data');
}
export type DuckEnvelope={duckDb:number;attackSamples:number;releaseSamples:number};
export function duckAt(at:number,voice:readonly {start:number;end:number}[],config:DuckEnvelope){
  let amount=0;
  for(const v of voice){
    const distance=at<v.start?(v.start-at)/config.attackSamples:at>=v.end?(at-v.end+1)/config.releaseSamples:0;
    const x=1-Math.min(distance,1);
    amount=Math.max(amount,x*x*(3-2*x));
  }
  return dbGain(-config.duckDb*amount);
}
export type MixCue={samples:Float32Array;from:number;to:number;offset:number;gainDb:number;fadeIn:number;fadeOut:number;pan:number;duck:boolean;envelope?:DuckEnvelope};
export function place(stem:Float32Array,cue:MixCue,voice:readonly {start:number;end:number}[]){
  const {samples,from,to,offset,fadeIn,fadeOut,pan}=cue, length=to-from;
  requireValid([from,to,offset,fadeIn,fadeOut].every(Number.isSafeInteger)&&from>=0&&length>0&&to*2<=samples.length&&
    offset>=0&&(offset+length)*2<=stem.length&&fadeIn>=0&&fadeOut>=0&&fadeIn+fadeOut<=length&&
    Number.isFinite(cue.gainDb)&&Math.abs(pan)<=1,'Invalid audio sample range, fade or placement');
  const gain=dbGain(cue.gainDb), l=pan>0?1-pan:1,r=pan<0?1+pan:1;
  let peak=0,activeSamples=0,firstActiveSample:number|null=null;
  for(let i=0;i<length;i++){
    const at=offset+i;
    const f=Math.min(1,fadeIn?i/fadeIn:1,fadeOut?(length-1-i)/fadeOut:1);
    const duck=cue.duck?(cue.envelope?duckAt(at,voice,cue.envelope):voice.reduce((a,v)=>{
      const distance=Math.max(v.start-at,at-v.end+1,0);
      return Math.min(a,dbGain(-7*(1-Math.min(distance/(.06*rate),1))));
    },1)):1;
    const left=samples[2*(from+i)]*gain*f*l*duck;
    const right=samples[2*(from+i)+1]*gain*f*r*duck;
    stem[2*at]+=left;
    stem[2*at+1]+=right;
    const value=Math.max(Math.abs(left),Math.abs(right));
    peak=Math.max(peak,value);
    if(value>.001){activeSamples++;firstActiveSample??=at;}
  }
  return {peak,activeSamples,firstActiveSample};
}
export function stats(samples:Float32Array){
  let peak=0,clipped=0;
  const silence:{startSample:number;endSample:number}[]=[];
  let quiet=-1;
  for(let i=0;i<samples.length;i+=2){
    const v=Math.max(Math.abs(samples[i]),Math.abs(samples[i+1]));
    peak=Math.max(peak,v);
    if(v>=1) clipped++;
    if(v<.001&&quiet<0) quiet=i/2;
    if(v>=.001&&quiet>=0){
      if(i/2-quiet>=rate*.18) silence.push({startSample:quiet,endSample:i/2});
      quiet=-1;
    }
  }
  if(quiet>=0&&samples.length/2-quiet>=rate*.18) silence.push({startSample:quiet,endSample:samples.length/2});
  return {sampleFrames:samples.length/2,peakDbFS:peak?20*Math.log10(peak):null,clippedSampleFrames:clipped,silence};
}
