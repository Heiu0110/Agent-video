import {spawnSync} from 'node:child_process';
import {existsSync,mkdirSync,mkdtempSync,readFileSync,realpathSync,renameSync,rmSync,writeFileSync} from 'node:fs';
import {dirname,join,posix,relative,resolve} from 'node:path';
import {canonical} from './runtime.ts';
import type {Json} from './runtime.ts';
import {object,readInput,requireValid,sha256,string} from '../skills/s01/input.ts';
import {inspectMotionPreview} from '../skills/s04/preview-qa.ts';

type Stage='s04'|'s05-draft';
export function previewInput(stage:Stage,draft:Record<string,Json>,bytes:Buffer){
  const review=object(draft.reviewContent,'Verified draft review');
  const draftSha256=string(review.draftSha256,'Draft render props checksum');
  const props=object(JSON.parse(bytes.toString('utf8')),'Draft render props');
  const motion=object(props.motion,'Pinned motion props');
  const bound=stage==='s04'?Buffer.from(JSON.stringify(motion,null,2)+'\n'):bytes;
  requireValid(sha256(bound)===draftSha256,'Draft render props integrity mismatch');
  const canvas=object(motion.canvas,'Preview canvas');
  const frames=stage==='s04'?motion.evaluatedFrames:object(props.timeline,'Edit map').totalFrames;
  requireValid([canvas.width,canvas.height,motion.fpsNumerator,motion.fpsDenominator,frames].every(
    n=>typeof n==='number'&&Number.isSafeInteger(n)&&n>0),'Invalid preview canvas or timing');
  return {draftSha256,expected:{canvas:{width:Number(canvas.width),height:Number(canvas.height)},
    fpsNumerator:Number(motion.fpsNumerator),fpsDenominator:Number(motion.fpsDenominator),evaluatedFrames:Number(frames)},
    entry:stage==='s04'?'src/index.ts':'src/skills/s05/preview-entry.tsx',
    composition:stage==='s04'?'MotionPreview':'EditorialPreview'};
}
export function materializePreview(stage:Stage,draft:Record<string,Json>,pin:Record<string,Json>,cacheDirectory='production-preview-cache'){
  const root=resolve('output');
  const propsFile=posix.join(posix.dirname(string(pin.file,'Verified draft export')),'render-props.json');
  const bytes=readInput(root,propsFile),spec=previewInput(stage,draft,bytes);
  const sourcePaths=['package-lock.json',spec.entry,...(stage==='s04'?['src/Root.tsx']:[]),'src/skills/s04/MotionPreview.tsx','src/skills/s04/engine.ts',
    'src/skills/s05/engine.ts','src/typography/Typography.tsx','src/typography/layout.ts',
    'src/typography/education.ts','src/typography/visual-direction.ts','src/skills/s04/educational-motion.ts'];
  const key=sha256(canonical({version:1,stage,artifact:pin.artifactSha256,props:sha256(bytes),spec,
    sources:sourcePaths.map(file=>sha256(readFileSync(file)))}));
  const cache=resolve(root,cacheDirectory);
  const cacheRelative=relative(root,cache);
  requireValid(cacheRelative.length>0&&!cacheRelative.startsWith('..')&&!cacheRelative.includes(':'),'Technical preview cache must remain under output');
  let parent=cache;
  while(!existsSync(parent))parent=dirname(parent);
  requireValid(realpathSync(parent)===parent,'Redirected technical preview cache parent');
  mkdirSync(cache,{recursive:true});
  requireValid(realpathSync(cache)===cache,'Redirected technical preview cache');
  const output=join(cache,key);
  const asLocator=(path:string)=>relative(root,path).replaceAll('\\','/');
  const existing=()=>{
    const receipt=object(JSON.parse(readInput(root,asLocator(join(output,'receipt.json'))).toString('utf8')),'Preview cache receipt');
    const sha=string(receipt.sha256,'Preview cache checksum'),file=asLocator(join(output,'preview.mp4'));
    requireValid(receipt.key===key&&receipt.draftSha256===spec.draftSha256&&sha256(readInput(root,file))===sha,'Cached technical preview integrity mismatch');
    return {binding:{file,sha256:sha,draftSha256:spec.draftSha256},receipt,cacheHit:true};
  };
  if(existsSync(output))return existing();
  const temp=mkdtempSync(join(cache,'pending-'));
  try{
    const renderProps=join(temp,'props.json'),media=join(temp,'preview.mp4');
    writeFileSync(renderProps,bytes,{flag:'wx'});
    const cli=resolve('node_modules/@remotion/cli/remotion-cli.js');
    const result=spawnSync(process.execPath,[cli,'render',spec.entry,spec.composition,media,'--props='+renderProps,'--muted','--codec=h264','--concurrency=2','--log=warn'],
      {encoding:'utf8',windowsHide:true,timeout:600_000,maxBuffer:8*1024*1024});
    requireValid(result.status===0&&!result.error,'Technical preview render failed: '+(result.error?.message??result.stderr??'').slice(-1000));
    const video=readInput(root,asLocator(media)),sha=sha256(video);
    const qa=inspectMotionPreview(video,{sha256:sha,draftSha256:spec.draftSha256},spec.expected);
    writeFileSync(join(temp,'receipt.json'),JSON.stringify({key,sha256:sha,draftSha256:spec.draftSha256,qa})+'\n',{flag:'wx'});
    try{renameSync(temp,output);}catch(error){if(!existsSync(output))throw error;return existing();}
    return {...existing(),cacheHit:false};
  }finally{rmSync(temp,{recursive:true,force:true});}
}
