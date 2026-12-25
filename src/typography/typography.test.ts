import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {canonical} from '../orchestrator/runtime.ts';
import {sha256} from '../skills/s01/input.ts';
import {renderKey} from '../skills/s07/render.ts';
import type {loadRenderRequest} from '../skills/s07/input.ts';
import {resolveTypography} from './input.ts';
import {activeAt,cueBounds,lane,wrapText} from './layout.ts';
import {chooseComponent,components,contrast,inferComponent} from './education.ts';
import {educationalDirection} from './planning.ts';
import type {Json} from '../orchestrator/runtime.ts';

function cmap(first:number,last:number) {
  const bytes=Buffer.alloc(68);
  bytes.writeUInt32BE(0x10000);
  bytes.writeUInt16BE(1,4);
  bytes.write('cmap',12);
  bytes.writeUInt32BE(28,20);
  bytes.writeUInt32BE(40,24);
  bytes.writeUInt16BE(1,30);
  bytes.writeUInt16BE(3,32);
  bytes.writeUInt16BE(10,34);
  bytes.writeUInt32BE(12,36);
  bytes.writeUInt16BE(12,40);
  bytes.writeUInt32BE(28,44);
  bytes.writeUInt32BE(1,52);
  bytes.writeUInt32BE(first,56);
  bytes.writeUInt32BE(last,60);
  bytes.writeUInt32BE(1,64);
  return bytes;
}
function fixture(t:{after(cb:()=>void):void}) {
  const root=mkdtempSync(join(tmpdir(),'typography-'));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const fonts=[cmap(32,126),cmap(32,0x1eff)].map((bytes,index)=>{
    const file='font-'+index+'.ttf';
    writeFileSync(join(root,file),bytes);
    return {file,sha256:sha256(bytes),source:'Synthetic cmap fixture',license:'Test fixture'};
  });
  const ctx={root,captions:[{text:'Nước chảy.',segmentId:'seg',segmentRevision:2,startFrame:5,endFrame:30}],
    frames:60,width:720,height:1280,pictureSha256:'a'.repeat(64),audioFingerprint:'b'.repeat(64)};
  const cue={id:'caption',preset:'BILINGUAL_EXPLAINER',anchor:'BOTTOM',source:'Pinned script',
    segmentId:'seg',segmentRevision:2,startFrame:5,endFrame:30,timing:'SEGMENT_ALIGNED',
    lines:[{text:'Nước chảy.'.normalize('NFD'),language:'vi-VN',role:'CAPTION'},{text:'Water flows.',language:'en',role:'EXPLANATION'}]};
  const direction={version:'TYPOGRAPHY-1.0',pictureSha256:ctx.pictureSha256,audioFingerprint:ctx.audioFingerprint,
    protectedZones:[] as {x:number;y:number;width:number;height:number;startFrame:number;endFrame:number}[],fonts,cues:[cue]};
  const request=(d:Json=direction)=>({direction:d,approval:{reviewer:'FIXTURE',fingerprint:sha256(canonical(d))}});
  return {direction,ctx,cue,request};
}
test('Exact approved Vietnamese caption uses NFC, verified glyph fallback and exclusive frame end', t=>{
  const {ctx,request}=fixture(t);
  const result=resolveTypography(request(),ctx)!;
  const [cue]=result.overlay.cues;
  assert.equal(cue.lines[0].text,'Nước chảy.');
  assert.equal(cue.font,1);
  assert.deepEqual([4,5,29,30].map(f=>activeAt(cue,f)),[false,true,true,false]);
  assert.equal(resolveTypography(undefined,ctx),undefined);
});
test('Tampered approval text, timing, pins and font files fail closed',t=>{
  const {direction,ctx,cue,request}=fixture(t);
  assert.throws(()=>resolveTypography({...request(),direction:{...direction,fonts:[]}},ctx),/approval/);
  assert.throws(()=>resolveTypography(request({...direction,audioFingerprint:'bad'}),ctx),/dependency/);
  assert.throws(()=>resolveTypography(request({...direction,cues:[{...cue,endFrame:61}]}),ctx),/range/);
  assert.throws(()=>resolveTypography(request({...direction,cues:[{...cue,segmentRevision:1}]}),ctx),/exact approved/);
  assert.throws(()=>resolveTypography(request({...direction,cues:[{...cue,lines:[{...cue.lines[0],text:'Nuoc chay.'}]}]}),ctx),/exact approved/);
  assert.throws(()=>resolveTypography(request({...direction,fonts:direction.fonts.slice(0,1)}),ctx),/Missing glyph/);
  assert.throws(()=>resolveTypography(request({...direction,fonts:[{...direction.fonts[0],sha256:'bad'}]}),ctx),/checksum/);
});
test('Safe lanes protect authored visual bounds and reject overlapping text or fake word timing',t=>{
  const {ctx,cue,direction,request}=fixture(t);
  const second={...cue,id:'card',timing:'UNVERIFIED',lines:[{text:'Water flows.',language:'en',role:'EXAMPLE'}]};
  assert.throws(()=>resolveTypography(request({...direction,cues:[cue,second]}),ctx),/collision/);
  assert.throws(()=>resolveTypography(request({...direction,protectedZones:[{...lane('BOTTOM',720,1280),startFrame:6,endFrame:7}]}),ctx),/protected visual/);
  const falseAlignment={...cue,wordAlignment:[]};
  assert.throws(()=>resolveTypography(request({...direction,cues:[falseAlignment]}),ctx),/word-level/);
  assert.deepEqual(wrapText('Nước chảy xuống thấp',10,s=>s.length),['Nước chảy','xuống thấp']);
  assert.throws(()=>wrapText('Unbreakable',3,s=>s.length),/overflow/);
  for(const [w,h] of [[720,1280],[720,720],[1280,720]]){
    const box=lane('BOTTOM',w,h);
    assert(box.x>0&&box.y+box.height<h);
  }
});
test('Changed typography approval invalidates render cache while disabled option retains the ordinary key',t=>{
  const {ctx,cue,direction,request}=fixture(t);
  const a=resolveTypography(request(),ctx);
  const changed={...cue,preset:'STORY_NARRATION'};
  const b=resolveTypography(request({...direction,cues:[changed]}),ctx);
  const input={profile:{aacBitrateKbps:256},pins:{renderPropsSha256:'base',
    media:[{name:'master-mix.wav',sha256:'master'}]}} as unknown as ReturnType<typeof loadRenderRequest>;
  const environment={platform:process.platform,arch:process.arch,node:'test',renderer:'test',ffmpeg:'test',ffprobe:'test'};
  const key=(typography:typeof a)=>renderKey({...input,typography},environment);
  assert.equal(key(undefined),renderKey(input,environment));
  assert.equal(new Set([key(undefined),key(a),key(b)]).size,3);
});
test('Education mapping preserves exact script and authored content, and emits untimed plain-text suggestions',()=>{
  const script='Vocabulary: current\nQuiz: What is a current?';
  const line={text:'current',language:'en-US',role:'WORD'};
  const metadata={education:{entries:[{id:'word',purpose:'từ vựng',excerpt:'Vocabulary: current',
    source:'Script excerpt',startFrame:12,endFrame:80,timing:'UNVERIFIED',lines:[line]}]}};
  const tasks={s07:{typography:{direction:{cues:[]}}}};
  const mapped=educationalDirection(script,metadata,tasks);
  assert.equal(mapped.mapped,1);
  assert.deepEqual(mapped.suggestions.map(x=>x.component),['VOCABULARY_CARD','QUIZ_CARD']);
  assert.match(canonical(mapped.templates),/"kind":"VOCABULARY_CARD"/u);
  assert.match(canonical(mapped.templates),/"text":"current"/u);
  assert.deepEqual(tasks.s07.typography.direction.cues,[]);
  assert.throws(()=>educationalDirection(script,{education:{entries:[{...metadata.education.entries[0],excerpt:'Not from script'}]}},tasks),/verbatim/);
  assert.throws(()=>educationalDirection(script,{education:{entries:[{...metadata.education.entries[0],purpose:'Unknown'}]}},tasks),/Unresolved/);
  assert.equal(Object.keys(components).length,13);
  assert.equal(chooseComponent('Phiên âm'),'PRONUNCIATION_CARD');
  assert.equal(inferComponent(['HEADLINE','OPTION','OPTION']),'QUIZ_CARD');
  assert.equal(inferComponent(['BODY']),undefined);
});
test('Educational layout keeps normalized cards and sidecar captions independent and rejects unsafe changes',t=>{
  const {cue,ctx,direction,request}=fixture(t);
  const card={...cue,id:'word',timing:'UNVERIFIED',lines:[{text:'Water',language:'en-US',role:'WORD'}],
    component:{kind:'VOCABULARY_CARD',placement:{x:.1,y:.1,width:.8,height:.22}}};
  const draft={...direction,captionDelivery:'SIDECAR',cues:[card]};
  const resolved=resolveTypography(request(draft),ctx)!;
  assert.equal(resolved.captionDelivery,'SIDECAR');
  assert.deepEqual(cueBounds(resolved.overlay.cues[0],720,1280),{x:72,y:128,width:576,height:281});
  assert.throws(()=>resolveTypography(request({...draft,captionDelivery:'BURN_IN'}),ctx),/cover/);
  assert.throws(()=>resolveTypography(request({...draft,cues:[card,cue]}),ctx),/SIDECAR/);
  const bad={...card,component:{...card.component,placement:{x:.01,y:.1,width:.8,height:.22}}};
  assert.throws(()=>resolveTypography(request({...draft,cues:[bad]}),ctx),/outside typography safe area/);
  const poor={...card,component:{...card.component,design:{foreground:'#333333'}}};
  assert.throws(()=>resolveTypography(request({...draft,cues:[poor]}),ctx),/contrast/);
  assert(contrast('#ffffff','#152438')>15);
});
test('Pronunciation and comparison cards require explicit approved evidence and roles',t=>{
  const {cue,ctx,direction,request}=fixture(t);
  const pronunciation={...cue,id:'ipa',timing:'UNVERIFIED',lines:[{text:'/ˈkʌrənt/',language:'en-GB',role:'PRONUNCIATION'}],
    component:{kind:'PRONUNCIATION_CARD'}};
  const candidate={...direction,captionDelivery:'SIDECAR',cues:[pronunciation]};
  assert.throws(()=>resolveTypography(request(candidate),ctx),/pronunciation provenance/);
  const authored={...pronunciation,pronunciationSource:'Developer-owned fixture pronunciation'};
  assert.equal(resolveTypography(request({...candidate,cues:[authored]}),ctx)!.overlay.cues[0].font,1);
  const comparison={...pronunciation,component:{kind:'CORRECT_INCORRECT'},
    lines:[{text:'A current flows.',language:'en-US',role:'CORRECT'},{text:'A current flow.',language:'en-US',role:'INCORRECT'}]};
  assert.doesNotThrow(()=>resolveTypography(request({...candidate,cues:[comparison]}),ctx));
  assert.throws(()=>resolveTypography(request({...candidate,cues:[{...comparison,lines:[...comparison.lines].reverse()}]}),ctx),/ordered/);
});

test('Light open typography keeps the same contrast floor and exact captions',t=>{
  const {direction,ctx,cue,request}=fixture(t);
  const card={...cue,id:'word',anchor:'TOP',timing:'ESTIMATED',
    lines:[{text:'Spicy',role:'WORD',language:'en-US'}],
    component:{kind:'VOCABULARY_CARD',open:true,design:{background:'#FFF6E7',foreground:'#29352C'}}};
  const light={...direction,cues:[cue,card]};
  const result=resolveTypography(request(light),ctx)!;
  assert.equal(result.overlay.cues[1].component?.open,true);
  assert.equal(result.overlay.cues[0].lines[0].text,'Nước chảy.');
  const weak={...card,component:{...card.component,design:{background:'#FFF6E7',foreground:'#EFD6B6'}}};
  assert.throws(()=>resolveTypography(request({...direction,cues:[cue,weak]}),ctx),/contrast policy/);
});
