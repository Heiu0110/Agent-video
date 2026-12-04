import {readFileSync,realpathSync} from 'node:fs';
import {dirname,join} from 'node:path';
import {canonical,StepError} from '../../orchestrator/runtime.ts';
import type {Json} from '../../orchestrator/runtime.ts';
import {object,readInput,requireValid,sha256,string} from '../s01/input.ts';
import {loadPinnedArtifact,equal,digestPattern,revisionValid} from '../s02/input.ts';
import {validateStoryboardHandoff} from '../s02/executor.ts';
import {previousAssets} from '../s03/executor.ts';
type Doc=Record<string,Json>;
const parse=(bytes:Buffer)=>object(JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes)),'S04 document');

export function loadMotionRequest(path:string) {
  const file=realpathSync(path), root=dirname(file);
  const request=parse(readFileSync(file));
  const upstream=(()=>{
    try {
      const board=loadPinnedArtifact(root,request.storyboard,'S02','Storyboard',1);
      const storyboardRef={...board.ref,reviewFingerprint:validateStoryboardHandoff(board.document)};
      requireValid(object(request.storyboard,'Storyboard pin').reviewFingerprint===storyboardRef.reviewFingerprint,
        'Storyboard fingerprint pin mismatch');
      const asset=loadPinnedArtifact(root,request.assets,'S03','AssetManifest',1);
      const data=object(asset.artifactData,'S03 artifact data');
      const manifest=asset.document;
      const pin=object(request.assets,'AssetManifest pin');
      const exportBytes=readInput(root,string(pin.file,'Asset manifest file'));
      requireValid(equal(parse(exportBytes),manifest),'Asset export and Runtime artifact disagree');
      requireValid(manifest.kind==='AssetManifest' && manifest.schemaVersion===1 &&
        manifest.id===asset.ref.id && manifest.revision===asset.ref.revision,'Asset identity or schema mismatch');
      const provenance=object(manifest.provenance,'Asset provenance');
      requireValid(provenance.mode==='EXECUTION' && provenance.skillId==='S03' && provenance.skillVersion==='s03-v1' &&
        provenance.runId===asset.ref.runId,'Asset provenance mismatch');
      if(asset.ref.revision===1) requireValid(provenance.previous===null,'Unexpected asset parent');
      else {
        const prior=object(provenance.previous,'Asset parent');
        requireValid(prior.id===asset.ref.id && prior.revision===asset.ref.revision-1 &&
          typeof prior.sha256==='string' && digestPattern.test(prior.sha256),'Invalid asset parent');
      }
      const review=object(manifest.reviewContent,'Asset review content');
      requireValid(review.strategy==='VECTOR_FIRST' && review.policy==='s03-visual-review-v1' &&
        equal(review.storyboardRef,storyboardRef),'Asset review or storyboard binding mismatch');
      const fingerprint=sha256(canonical(review));
      const approval=object(manifest.approval,'S03 approval');
      const validation=object(manifest.validation,'S03 validation');
      const handoff=object(validation.handoff,'S03 handoff');
      requireValid(string(approval.reviewer,'S03 reviewer').trim() && approval.fingerprint===fingerprint &&
        pin.reviewFingerprint===fingerprint && validation.reviewFingerprint===fingerprint &&
        validation.technical==='PASS' && validation.visualQuality==='REVIEW_RECORDED' &&
        handoff.ready===true && handoff.structural==='PASS' && handoff.reason===null,'S03 approval or handoff mismatch');
      const registry=previousAssets({...manifest,id:asset.ref.id,revision:asset.ref.revision});
      const payload=object(data.visualFiles,'S03 artifact SVGs');
      requireValid(registry.size===Object.keys(payload).length,'S03 SVG registry count mismatch');
      const vectors:Record<string,string>={};
      for(const [relative,entry] of registry) {
        requireValid(/^vectors\/[a-z][a-z0-9-]*\.svg$/.test(relative),'Invalid SVG path');
        const bytes=readInput(root,join(dirname(string(pin.file,'Asset file')),relative).replaceAll('\\','/'));
        const svg=string(payload[relative],'Runtime SVG');
        requireValid(sha256(bytes)===entry.sha256 && bytes.equals(Buffer.from(svg)),'Asset SVG checksum mismatch: '+relative);
        vectors[relative]=svg;
      }
      return {board:object(board.document.storyboard,'Storyboard'),storyboardRef,manifest,review,
        assetRef:{...asset.ref,exportSha256:sha256(exportBytes),reviewFingerprint:fingerprint},vectors};
    } catch(error) {
      throw new StepError('REVIEW','S04 input blocked: '+(error as Error).message);
    }
  })();
  const previous=request.previous===undefined ? null : (() => {
    const p=object(request.previous,'Previous MotionSpec pin');
    const bytes=readInput(root,string(p.file,'Previous MotionSpec file'));
    requireValid(sha256(bytes)===p.sha256,'Previous MotionSpec checksum mismatch');
    return {sha256:sha256(bytes),spec:parse(bytes)};
  })();
  const preview=request.preview===undefined ? null : (() => {
    const p=object(request.preview,'Motion preview evidence');
    const file=string(p.file,'Motion preview MP4');
    const bytes=readInput(root,file);
    const checksum=sha256(bytes);
    requireValid(checksum===p.sha256,'Motion preview MP4 checksum mismatch');
    requireValid(typeof p.draftSha256==='string' && digestPattern.test(p.draftSha256),'Missing preview render-input checksum');
    return {binding:{sha256:checksum,draftSha256:p.draftSha256},source:{root,file}};
  })();
  return {...upstream,plan:object(request.plan,'Motion plan'),previous,evidence:preview?.binding??null,
    previewSource:preview?.source??null,approval:request.approval??null};
}
