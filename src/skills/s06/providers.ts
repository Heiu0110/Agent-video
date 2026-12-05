import {writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {readInput,requireValid,sha256} from '../s01/input.ts';
import {rate} from './dsp.ts';
import {normalizeImported} from './media.ts';
export type Recipe='DROPLET'|'SHELL'|'SOIL'|'BIRD'|'WIND'|'MUSIC';
export type AudioAsset=
  {provider:'IMPORTED';file:string;sha256:string;source:string;license:string} |
  {provider:'PROCEDURAL';recipe:Recipe;seed:number;frames:number;source:string;license:string};
interface AudioProvider<T extends AudioAsset> {
  materialize(asset:T,context:{root:string;temp:string;key:string}):{samples:Float32Array;format:string;codec:string};
}
function synth(asset:Extract<AudioAsset,{provider:'PROCEDURAL'}>){
  const {recipe,frames}=asset;
  let state=asset.seed>>>0,low=0,slow=0;
  const data=new Float32Array(frames*2);
  const chords=[[130.81,196,261.63,329.63],[110,164.81,220,261.63],[87.31,130.81,174.61,220],[98,146.83,196,246.94]];
  const wave=(f:number,t:number)=>Math.sin(2*Math.PI*f*t);
  for(let i=0;i<frames;i++){
    const t=i/rate;
    state=(Math.imul(1664525,state)+1013904223)>>>0;
    const noise=state/2147483648-1;
    low+=.035*(noise-low);
    slow+=.002*(low-slow);
    let sound=0,spread=0;
    const attack=Math.min(1,i/100);
    switch(recipe){
      case 'DROPLET':
        sound=(.49*Math.sin(2*Math.PI*(510*t+870*(1-Math.exp(-13*t))/13))
          +.2*wave(2410,t)*Math.exp(-36*t)+.18*(noise-low)*Math.exp(-23*t))*Math.exp(-12*t)*attack;
        break;
      case 'SHELL':
        sound=(.72*(noise-low)+.24*wave(970,t))*Math.exp(-56*t)*attack +
          .30*noise*Math.exp(-80*Math.max(0,t-.049))*(t>=.049?Math.min(1,(t-.049)*5000):0);
        break;
      case 'SOIL':
        sound=(1.35*low+.22*(noise-low))*Math.exp(-5*t)*attack*(.69+.31*wave(31,t));
        spread=.10*low;break;
      case 'BIRD': {
        const phase=t%.26, env=Math.sin(Math.PI*Math.min(1,phase/.21))**2;
        sound=(.57*Math.sin(2*Math.PI*(1680*phase+2480*phase*phase))+.14*wave(3750,phase))*env*Math.exp(-1.3*t);
        break;
      }
      case 'WIND':
        sound=(slow*4+.75*low)*(.65+.23*wave(.41,t)+.12*wave(.83,t));
        spread=.45*slow*wave(.6,t);break;
      case 'MUSIC': {
        const chord=chords[Math.floor(t/2.75)%chords.length], local=t%2.75;
        const pad=Math.min(1,local/.44,(2.75-local)/.55);
        sound=pad*chord.reduce((v,f,j)=>v+wave(f,t)*(.12-j*.018),0);
        const beat=t%.69, note=chord[Math.floor(t/.69)%chord.length]*2;
        sound+=.17*(wave(note,beat)+.19*wave(note*2,beat))*Math.exp(-6*beat)*Math.min(1,beat/.017);
        spread=.035*wave(chord[1]*1.002,t)*pad;
        break;
      }
    }
    data[2*i]=sound+spread;data[2*i+1]=sound-spread;
  }
  return data;
}
const procedural:AudioProvider<Extract<AudioAsset,{provider:'PROCEDURAL'}>>={
  materialize(asset){return {samples:synth(asset),format:'procedural',codec:'synthesis-v1'};},
};
const imported:AudioProvider<Extract<AudioAsset,{provider:'IMPORTED'}>>={
  materialize(asset,{root,temp,key}){
    const bytes=readInput(root,asset.file);
    requireValid(sha256(bytes)===asset.sha256,'Imported audio checksum mismatch: '+key);
    const input=join(temp,key+'.input'), output=join(temp,key+'-normal.wav');
    writeFileSync(input,bytes,{flag:'wx'});
    return normalizeImported(input,output);
  },
};
export function renderAsset(asset:AudioAsset,context:{root:string;temp:string;key:string}){
  return asset.provider==='PROCEDURAL'?procedural.materialize(asset,context):imported.materialize(asset,context);
}
