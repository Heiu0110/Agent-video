import {closeSync,openSync,readFileSync,readSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {join,resolve} from 'node:path';
import {object,requireValid,sha256} from '../s01/input.ts';
import {canonical} from '../../orchestrator/runtime.ts';

export const customVoices=[
  {id:'CUSTOM_VN_F01',preset:'Warm Teacher',language:'vi-VN',provider:'omnivoice',casting:'OWNER_SELECTED',
    gender:'female',characteristics:['warm','clear','teaching'] as string[],languages:['vi-VN','en'] as string[],genres:['education','quiz','knowledge-shorts'] as string[]},
  {id:'CUSTOM_VN_F02',preset:'Soft Narrator',language:'vi-VN',provider:'omnivoice',casting:'OWNER_SELECTED',
    gender:'female',characteristics:['soft','expressive','narration'] as string[],languages:['vi-VN','en'] as string[],genres:['fairy-tale','folklore','storytelling','explainer'] as string[]},
] as const;

export const customRoot=resolve('runtime/voice/custom-voices');
export const customPython=join(customRoot,'.venv/Scripts/python.exe');
export const customProvider={status:'LOCAL_NONCOMMERCIAL',languages:['vi-VN','en'] as string[],model:'k2-fsa/OmniVoice',
  revision:'3fc979d1cd72492cd679c5ac2611e0d7ac047ba1',sdk:'omnivoice 0.2.1',backend:'PyTorch 2.8.0 FP32 CPU',
  license:'CC BY-NC model weights; Boson Higgs Audio 2 tokenizer terms; local noncommercial only',
  productionReady:false,fallback:'BLOCK_WITHOUT_SPEAKER_SUBSTITUTION',pace:[1]};

const identities={
  CUSTOM_VN_F01:{file:'Candidate-A-Synthetic-Reference.wav',sha256:'f2c81ede379fd651e890458c3eeafecce51b766ba3642480c73b0a9efc85a703',seed:18711},
  CUSTOM_VN_F02:{file:'Candidate-C-Synthetic-Reference.wav',sha256:'a8f697bc8a4066a3e9b9ac2ba3ef5b778f6431179f7169278d5926152a5ec5e4',seed:18757},
} as const;

export function customIdentity(id:keyof typeof identities){
  const identity=identities[id];
  const selection=JSON.parse(readFileSync(join(customRoot,'selection.json'),'utf8').replace(/^\uFEFF/u,''));
  const profile=object(selection.profiles.find((row:{voiceId:string})=>row.voiceId===id||row.voiceId===
    (id==='CUSTOM_VN_F01'?'CUSTOM_VN_F01-A':'CUSTOM_VN_F01-C')),'Selected voice profile');
  requireValid(selection.ownerApprovedForSelection===true&&selection.usage==='LOCAL_NONCOMMERCIAL_ONLY'&&
    profile.model===customProvider.model&&profile.revision===customProvider.revision&&profile.backend==='PyTorch FP32 CPU'&&
    profile.syntheticReference===identity.file&&profile.referenceSha256===identity.sha256&&profile.seed===identity.seed&&profile.numStep===12&&
    profile.referenceText==='Chào các bạn. Hôm nay mình sẽ cùng học cách gọi món bằng tiếng Anh. Hãy nghe kỹ và thử nói lại nhé!',
    'Approved custom speaker metadata mismatch');
  requireValid(sha256(readFileSync(join(customRoot,identity.file)))===identity.sha256,'Custom speaker reference checksum mismatch');
  const manifestBytes=readFileSync(join(customRoot,'runtime-pins.json'));
  requireValid(sha256(manifestBytes)===RUNTIME_PIN,'Custom runtime inventory checksum mismatch');
  verifyRuntimeFiles(manifestBytes);
  return {profile,providerPin:sha256(canonical({id,profile,runtime:RUNTIME_PIN})),runtimePin:RUNTIME_PIN};
}

const RUNTIME_PIN='549fc15741fe12a1ef23435ecc7ea1aaee46f30ea169e33de70da3890a4d580a';



let runtimeVerified=false;
function verifyRuntimeFiles(manifest:Buffer){
  if(runtimeVerified)return;
  const chunk=Buffer.allocUnsafe(4*1024*1024);
  for(const spec of JSON.parse(manifest.toString('utf8')) as {file:string;sha256:string}[]){
    const file=openSync(join(customRoot,spec.file),'r');
    const hash=createHash('sha256');
    try{
      let bytes:number;
      while((bytes=readSync(file,chunk,0,chunk.length,null))>0)hash.update(chunk.subarray(0,bytes));
    }finally{closeSync(file);}
    requireValid(hash.digest('hex')===spec.sha256,'Custom runtime file checksum mismatch: '+spec.file);
  }
  runtimeVerified=true;
}
