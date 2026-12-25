import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mkdtempSync,writeFileSync,readFileSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {normalizeSource,readManifest,sha256} from '../skills/s01/input.ts';
import {createS01,previewReview,validateScriptHandoff} from '../skills/s01/executor.ts';
import {classifyCanonical} from '../skills/s01/classification.ts';
import {adaptScript} from './production-input.ts';
import {requestFor} from './production-plan.ts';

const context={mode:'EXECUTION' as const,input:null,dependencies:{},refs:{},attempt:1};
const text='Teacher:\nXin chào!\nGuest:\nHello.\nTeacher:\nHẹn gặp lại!';
const boundaries=[text.indexOf('Hello.'),text.indexOf('Hẹn gặp lại!')];
const source={key:'canonical',format:'text' as const,locator:'canonical',sha256:sha256(text),
  originalText:text,segmentKeys:null,segmentBoundaries:boundaries};

test('Explicit canonical segmentation preserves original bytes and defaults to legacy paragraphs',()=>{
  const blocks=normalizeSource(source);
  assert.equal(blocks.length,3);
  assert.equal(source.originalText,text);
  assert.equal(blocks[1].sourceSha256,sha256(text));
  const {segmentBoundaries:_boundaries,...legacy}=source;
  assert.equal(normalizeSource(legacy).length,1);
  for(const invalid of [[],[0],[boundaries[1],boundaries[0]],[text.length],[1,1]])
    assert.throws(()=>normalizeSource({...source,segmentBoundaries:invalid}),/segmentation|boundaries/);
  assert.throws(()=>normalizeSource({...source,originalText:'a😀b',segmentBoundaries:[2]}),/boundaries/);
});

test('Native S01 verifies explicit spoken units and previous identity with unchanged canonical text',async()=>{
  const root=mkdtempSync(join(tmpdir(),'segmented-source-'));
  try{
    const blocks=normalizeSource(source);
    const spoken=blocks.map((block,i)=>({source:block.text,text:['Xin chào!','Hello.','Hẹn gặp lại!'][i]}));
    const analysis=classifyCanonical(text,'REQUIRED',spoken,boundaries);
    const file=join(root,'request.json');
    const request={sources:[{key:'canonical',text,segmentBoundaries:boundaries}],analysis,requireSemanticReview:true};
    writeFileSync(file,JSON.stringify(request));
    const preview=previewReview(readManifest(file));
    writeFileSync(file,JSON.stringify({...request,analysis:{...analysis,
      approval:{reviewer:'ISOLATED_SEGMENTATION_TEST',fingerprint:preview.fingerprint}}}));
    const step=createS01(readManifest(file),'source-segmentation-test');
    const artifact=await step.execute(context);step.validate(artifact,context);
    const script=artifact.data as Record<string,never>;
    validateScriptHandoff(script);
    assert.equal((artifact.data as {segments:unknown[]}).segments.length,3);
    const previous=join(root,'previous.json');writeFileSync(previous,JSON.stringify(artifact.data));
    const approved=JSON.parse(readFileSync(file,'utf8'));
    writeFileSync(file,JSON.stringify({...approved,previous:{file:'previous.json',sha256:sha256(readFileSync(previous))}}));
    const repeated=createS01(readManifest(file),'source-segmentation-test');
    const next=await repeated.execute(context);repeated.validate(next,context);
    assert.equal(next.id,artifact.id);assert.equal(next.revision,artifact.revision);
  }finally{rmSync(root,{recursive:true,force:true});}
});

test('Coordinator binds segmentation to the approved brief and rejects alternate source partitions',()=>{
  const original=adaptScript('source.txt',Buffer.from(text));
  const brief={...original,metadata:{productionHandoff:{segmentBoundaries:boundaries}}};
  const expected=[{key:'canonical',text,segmentBoundaries:boundaries}];
  assert.deepEqual(requestFor('s01',{},brief,{}).sources,expected);
  assert.throws(()=>requestFor('s01',{sources:[{key:'canonical',text,segmentBoundaries:[1]}]},brief,{}),/canonical script/);
});
