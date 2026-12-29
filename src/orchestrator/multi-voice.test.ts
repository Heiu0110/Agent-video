import assert from 'node:assert/strict';
import {test} from 'node:test';
import {earlyVoicePlan,joinSpeechWavs} from './early-voice.ts';
import {castVoicePlan,voiceCacheKey} from '../skills/s06/voice-engine.ts';
import {encodeWav,decodeWav} from '../skills/s06/dsp.ts';
import {adaptScript} from './production-input.ts';
import {creativeAuthorization,creativePackage} from './director-policy.ts';
import {measureEarlyVoice} from './early-voice.ts';
import {canonical} from './runtime.ts';
import {sha256} from '../skills/s01/input.ts';
import {mkdirSync,mkdtempSync,readFileSync,writeFileSync,rmSync} from 'node:fs';
import {resolve,dirname,join} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import type {Json} from './runtime.ts';

const lines=['Xin chào.','Hello.','Từ “sweet” là ngọt.'];
const sha='e'.repeat(64);
const script={segments:lines.map((text,i)=>({id:'source-'+i,revision:1,text,key:'key-'+i,sourceRef:{key:'canonical',sha256:sha}})),
  annotations:lines.map((text,i)=>({kind:'narration',basis:'SOURCE',value:text,
    evidence:[{segmentKey:'key-'+i,sourceKey:'canonical',sha256:sha,quote:text}]}))};
const vi={voiceId:'VN_F01',speakerId:'teacher',locale:'vi-VN',pace:1};
const en={voiceId:'EN_US_F01',speakerId:'teacher',locale:'en-US',pace:1};
const mixed={...vi,synthesisSpans:[{start:0,end:2},
  {start:3,end:10,...en},{start:11,end:19}]};
const scope={voice:'REQUIRED',spoken:lines.map((text,i)=>({source:text,text,segmentKey:'key-'+i})),
  earlyVoice:{fps:30,tailFrames:0,sceneKeys:['one','one','two'],casting:[vi,en,mixed] as Record<string,Json>[]}};
const brief={...adaptScript('fixture.txt',Buffer.from(lines.join('\n'))),reference:{format:'SPP-1.0',sha256:sha,file:'fixture'}} as ReturnType<typeof adaptScript>;

test('Early coordinator routes speakers and locales while retaining exact source units',()=>{
  const plan=earlyVoicePlan(brief,scope,script);
  assert.deepEqual(plan.cast.map(s=>s.voice.id),['VN_F01','EN_US_F01','VN_F01','EN_US_F01','VN_F01']);
  assert.deepEqual(plan.cast.slice(2).map(s=>s.text),['Từ','“sweet”','là ngọt.']);
  assert.equal(plan.cast[4].id,'source-2');
  const waiter=structuredClone(scope);waiter.earlyVoice.casting[1]={...en,speakerId:'waiter',voiceId:'EN_US_M01'};
  assert.equal(earlyVoicePlan(brief,waiter,script).cast[1].voice.preset,'am_michael');
});

test('Exact span coverage rejects missing, repeated, reordered or altered speech',()=>{
  for(const spans of [[{start:0,end:2},{start:11,end:19}],
    [{start:0,end:2},{start:0,end:2}], [{start:11,end:19},{start:0,end:2}]]){
    const bad=structuredClone(scope);bad.earlyVoice.casting[2]={...vi,synthesisSpans:spans};
    assert.throws(()=>earlyVoicePlan(brief,bad,script));
  }
  const missing=structuredClone(scope);missing.spoken.pop();missing.earlyVoice.casting.pop();missing.earlyVoice.sceneKeys.pop();
  assert.throws(()=>earlyVoicePlan(brief,missing,script),/Missing approved spoken/);
  const altered=structuredClone(scope);altered.spoken[1].text='Invented.';
  assert.throws(()=>earlyVoicePlan(brief,altered,script),/approved S01/);
  const reordered=structuredClone(scope);reordered.spoken.reverse();
  assert.throws(()=>earlyVoicePlan(brief,reordered,script));
});

test('Voice-locale mismatch and non-contiguous scenes are blocked',()=>{
  const bad=structuredClone(scope);bad.earlyVoice.casting[0]={...vi,locale:'en-US'};
  assert.throws(()=>earlyVoicePlan(brief,bad,script),/mismatch|language/);
  const scenes=structuredClone(scope);scenes.earlyVoice.sceneKeys=['one','two','one'];
  assert.throws(()=>earlyVoicePlan(brief,scenes,script),/contiguous/);
});

test('Span cache isolation preserves unaffected children and legacy cache identities',()=>{
  const rows=earlyVoicePlan(brief,scope,script).cast;
  const keys=rows.map(s=>voiceCacheKey(s,'provider'));
  for(const patch of [{pace:.9},{text:'Changed.'},{voice:{...rows[3].voice,id:'EN_US_M01'}},
    {language:'en-GB'},{spokenSpan:{start:1,end:10}}]){
    const changed=rows.map((s,i)=>voiceCacheKey(i===3?{...s,...patch} as typeof s:s,'provider'));
    assert.deepEqual(changed.map((key,i)=>key===keys[i]),[true,true,true,false,true]);
  }
  assert.notEqual(voiceCacheKey(rows[3],'other-model'),keys[3]);
  const legacy={segmentId:'source-0',segmentRevision:1,sceneId:'one',speakerId:'teacher',language:'vi-VN',exactSpokenText:lines[0]};
  const [cast]=castVoicePlan({segments:[legacy]},script);
  assert.equal(Object.hasOwn(cast,'spokenSpan'),false);
  assert.equal(voiceCacheKey(cast,'provider'),voiceCacheKey(cast,'provider',0));
  const single={voice:'REQUIRED',spoken:[scope.spoken[0]],earlyVoice:{fps:30,tailFrames:0,sceneKeys:['one'],...vi}};
  assert.equal(earlyVoicePlan(brief,single,{segments:[script.segments[0]],annotations:[script.annotations[0]]}).cast[0].voice.id,'VN_F01');
});

test('Child WAV assembly preserves every decoded sample without mixing or resampling',()=>{
  const a=encodeWav(new Float32Array([.1,-.2,.3,-.4]));
  const b=encodeWav(new Float32Array([.2,-.1]));
  assert.deepEqual([...decodeWav(joinSpeechWavs([a,b]))],[...decodeWav(a),...decodeWav(b)]);
  assert.throws(()=>joinSpeechWavs([a,Buffer.from('fake')]),/PCM WAV/);
});

test('Changed casting or source boundaries invalidate native authorization',()=>{
  const native=creativePackage('test',brief,{}, {},scope as Json);
  const approval={reviewer:'ISOLATED_TEST',decision:'APPROVE_AND_DELEGATE',fingerprint:native.fingerprint};
  assert(creativeAuthorization(native,approval));
  const changed=structuredClone(scope);changed.earlyVoice.casting[1]={...en,voiceId:'EN_US_M01'};
  assert.throws(()=>creativeAuthorization(creativePackage('test',brief,{}, {},changed as Json),approval),/changed/);
  assert.throws(()=>creativeAuthorization(creativePackage('test',{...brief,metadata:{...brief.metadata,productionHandoff:{segmentBoundaries:[1]}}},{},{},scope as Json),approval),/changed/);
});

test('Cached measured handoff assembles child speech, groups scenes and enforces duration without TTS',()=>{
  const original=process.cwd(),scratch=mkdtempSync(join(tmpdir(),'early-voice-fixture-'));
  const module=fileURLToPath(new URL('./early-voice.ts',import.meta.url));
  const cli=fileURLToPath(new URL('../skills/s06/voice-cli.ts',import.meta.url));
  const engine=fileURLToPath(new URL('../skills/s06/voice-engine.ts',import.meta.url));
  try{
    process.chdir(scratch);
    const root=resolve('output');
    const write=(name:string,value:Buffer|string)=>{const file=resolve(root,name);mkdirSync(dirname(file),{recursive:true});writeFileSync(file,value);};
    const providerFiles=['r09.2-b02/voice-casting/model-codec-checksums.json','voice/kokoro/runtime-lock.json'];
    providerFiles.forEach(f=>write(f,'ISOLATED_MEASUREMENT_FIXTURE'));
    const {voicePlan,cast}=earlyVoicePlan(brief,scope,script);
    const pin={id:'ISOLATED_FIXTURE',revision:1,artifactSha256:sha256('ISOLATED_FIXTURE')};
    const packageInput={...brief.metadata,version:'SPP-1.0',canonicalScript:brief.script,voicePlan};
    const key=sha256(canonical({packageInput,pin,providerInputs:providerFiles.map(f=>sha256(readFileSync(resolve(root,f)))),
      coordinator:sha256(readFileSync(module)),runner:sha256(readFileSync(cli)),engine:sha256(readFileSync(engine))}));
    const rows=cast.map((segment,i)=>{
      const bytes=encodeWav(new Float32Array(960).fill((i+1)/100));
      const cacheKey=voiceCacheKey(segment,'ISOLATED_PROVIDER');
      const file='voice/cache/'+cacheKey+'/voice.wav';write(file,bytes);
      return {segment,status:'TECHNICALLY_VERIFIED',importAsset:{provider:'IMPORTED',file,sha256:sha256(bytes),source:'ISOLATED_PCM_FIXTURE',license:'TEST_ONLY'},
        provenance:{key:cacheKey,providerPin:sha256('ISOLATED_PROVIDER')}};
    });
    write('voice/early-'+key.slice(0,32)+'/PFR-1.0.json',JSON.stringify({status:'TECHNICALLY_VERIFIED',scope:'VOICE_PREFLIGHT',sourcePin:pin,segments:rows}));
    const result=measureEarlyVoice(brief,scope,script,pin);
    assert.equal(result.cacheHit,true);
    assert.equal(result.document.segments.length,3);
    assert.equal(result.document.scenes.length,2);
    assert.deepEqual(result.document.scenes.map(s=>s.segmentIndices),[[0,1],[2]]);
    const joined=result.document.segments[2];
    assert.equal(joined.sampleFrames,1440);
    assert.equal(joined.synthesis.length,3);
    assert.equal(joined.durationMs,30);
    const limited={...scope,earlyVoice:{...scope.earlyVoice,durationRangeSeconds:[60,120]}};
    assert.throws(()=>measureEarlyVoice(brief,limited,script,pin),/approved duration range/);
    const tampered=rows.map(r=>({...r}));tampered[3]={...tampered[3],importAsset:{...tampered[3].importAsset,sha256:sha256('tampered')}};
    write('voice/early-'+key.slice(0,32)+'/PFR-1.0.json',JSON.stringify({status:'TECHNICALLY_VERIFIED',scope:'VOICE_PREFLIGHT',sourcePin:pin,segments:tampered}));
    assert.throws(()=>measureEarlyVoice(brief,scope,script,pin),/checksum mismatch/);
  }finally{process.chdir(original);rmSync(scratch,{recursive:true,force:true});}
});

test('Director custom voice keeps the approved mixed-language narration in one turn',()=>{
  const custom={...scope,earlyVoice:{...scope.earlyVoice,usage:'NONCOMMERCIAL',
    casting:[vi,{...en,speakerId:'waiter'},{...vi,speakerId:'guide',voiceId:'CUSTOM_VN_F02',codeSwitch:true}]}};
  const result=earlyVoicePlan(brief,custom,script);
  assert.equal(result.cast.length,3);
  assert.equal(result.cast[2].voice.id,'CUSTOM_VN_F02');
  assert.equal(result.cast[2].text,lines[2]);
  assert.equal(result.voicePlan.usage,'NONCOMMERCIAL');
});

test('Director context resolves automatic teacher casting before measured voice handoff',()=>{
  const directed={...scope,earlyVoice:{...scope.earlyVoice,usage:'NONCOMMERCIAL',
    director:{genre:'English education',audience:'beginners'},
    casting:[
      {speakerId:'teacher',locale:'vi-VN',speakerRole:'teacher',codeSwitch:false},
      {speakerId:'waiter',locale:'en-US',speakerRole:'character',codeSwitch:false},
      {speakerId:'teacher',locale:'vi-VN',speakerRole:'teacher',codeSwitch:true},
    ]}};
  const result=earlyVoicePlan(brief,directed,script);
  assert.deepEqual(result.cast.map(row=>row.voice.id),['CUSTOM_VN_F01','EN_US_F01','CUSTOM_VN_F01']);
  assert.equal(result.cast[2].text,lines[2]);
  assert.equal(result.cast[2].speechDirection?.rationale,'SPEAKER_CONTINUITY');
  assert.equal(result.cast[1].pace,.92);
});
