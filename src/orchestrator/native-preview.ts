import {spawnSync} from 'node:child_process';
import {existsSync,mkdirSync,mkdtempSync,readFileSync,realpathSync,renameSync,rmSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {canonical} from './runtime.ts';
import type {Json} from './runtime.ts';
import {list,object,readInput,requireValid,sha256,string} from '../skills/s01/input.ts';
import {inspectMotionPreview} from '../skills/s04/preview-qa.ts';
import {pictureSourcePaths,productionPictureComposition,productionPictureEntry,productionPictureFlags} from '../skills/s07/render.ts';
import type {nativeCreative} from './native-creative.ts';
import type {compileNativePreview} from './native-preview-input.ts';

type Package=NonNullable<ReturnType<typeof nativeCreative>>;
type Compiled=ReturnType<typeof compileNativePreview>;
const prefix='native-creative-preview';
const digest=(value:Json)=>sha256(canonical(value));
const mediaRoot=()=>resolve('output');

export function nativePreviewRenderer(){
  const compiler=['src/orchestrator/native-preview-input.ts','src/orchestrator/runtime-bindings.ts',
    'src/skills/s01/executor.ts','src/skills/s02/executor.ts','src/skills/s03/design.ts','src/skills/s03/vector.ts',
    'src/skills/s04/plan.ts','src/skills/s05/editorial.ts','src/skills/s06/planner.ts',
    'src/typography/input.ts','src/typography/motion-input.ts'];
  return {entry:productionPictureEntry,composition:productionPictureComposition,flags:[...productionPictureFlags],
    sourceSha256:digest(pictureSourcePaths(true).map(file=>({file,sha256:sha256(readFileSync(file))}))),
    compilerSha256:digest(compiler.map(file=>({file,sha256:sha256(readFileSync(file))})))};
}

const previewKey=(runId:string,packageChecksum:string,renderer:Json,selection:Json,order:Json,assets:Json)=>
  digest({version:'NATIVE-PREVIEW-1.0',runId,packageChecksum,renderer,selection,order,assets});

export function loadNativePreview(runId:string,pkg:Package,locator:string,root=mediaRoot()){
  const match=/^native-creative-preview\/([a-f0-9]{64})\/receipt\.json$/u.exec(locator);
  requireValid(match,'Expected a Coordinator native preview receipt locator');
  const bytes=readInput(root,locator);
  const receipt=object(JSON.parse(bytes.toString('utf8')),'Native preview receipt');
  requireValid(receipt.version==='NATIVE-PREVIEW-1.0'&&receipt.runId===runId&&receipt.packageChecksum===pkg.checksum&&
    receipt.recipeSha256===pkg.recipeSha256&&receipt.revision===pkg.revision,'Native preview belongs to a different package or run');
  requireValid(canonical(receipt.renderer)===canonical(nativePreviewRenderer()),'Native preview renderer changed');
  const selection=object(receipt.selection,'Approved native preview selection');
  requireValid(match[1]===previewKey(runId,pkg.checksum,receipt.renderer,selection,receipt.eventOrder,receipt.assetInventory),
    'Native preview cache identity mismatch');
  const shots=list(selection.shots,'Preview shots');
  const scoped=pkg.components.filter(component=>shots.includes(component.shot)).map(component=>component.id).sort();
  requireValid(scoped.length>0&&canonical(selection.componentIds)===canonical(scoped),
    'Native preview omits required creative components in the reviewed shots');
  const base=prefix+'/'+match[1]+'/';
  for(const [name,field] of [['render-props.json','propsSha256'],['preview.mp4','mp4Sha256']] as const)
    requireValid(sha256(readInput(root,base+name))===receipt[field],'Native preview '+name+' checksum mismatch');
  const qa=object(receipt.qa,'Native preview QA');
  requireValid(qa.probe==='PASS'&&qa.decode==='PASS'&&qa.mp4Sha256===receipt.mp4Sha256&&
    qa.renderInputSha256===receipt.propsSha256,'Native preview decode evidence mismatch');
  return {file:locator,sha256:sha256(bytes),receipt};
}

export function renderNativePreview(runId:string,pkg:Package,compiled:Compiled){
  const root=mediaRoot(),renderer=nativePreviewRenderer();
  const key=previewKey(runId,pkg.checksum,renderer,compiled.selection,compiled.order,compiled.assetInventory);
  const parent=join(root,prefix),destination=join(parent,key),receiptFile=prefix+'/'+key+'/receipt.json';
  mkdirSync(parent,{recursive:true});
  requireValid(realpathSync(parent)===parent,'Redirected native preview cache');
  const existing=()=>{
    const result=loadNativePreview(runId,pkg,receiptFile,root);
    requireValid(canonical(result.receipt.selection)===canonical(compiled.selection)&&
      canonical(result.receipt.assetInventory)===canonical(compiled.assetInventory)&&
      canonical(result.receipt.eventOrder)===canonical(compiled.order),'Cached native preview semantic inputs changed');
    return result;
  };
  if(existsSync(destination))return {...existing(),cacheHit:true};
  const temp=mkdtempSync(join(parent,'pending-'));
  try{
    const props=Buffer.from(JSON.stringify(compiled.props)+'\n');
    const propsSha256=sha256(props),propsFile=join(temp,'render-props.json'),video=join(temp,'preview.mp4');
    writeFileSync(propsFile,props,{flag:'wx'});
    const start=performance.now();
    const child=spawnSync(process.execPath,[resolve('node_modules/@remotion/cli/remotion-cli.js'),'render',
      renderer.entry,renderer.composition,video,'--props='+propsFile,
      '--frames='+compiled.selection.startFrame+'-'+(compiled.selection.endFrame-1),...renderer.flags],
    {encoding:'utf8',windowsHide:true,timeout:600_000,maxBuffer:8*1024*1024});
    requireValid(child.status===0&&!child.error,'Native preview render failed: '+(child.error?.message??child.stderr??'').slice(-1200));
    const mp4=readFileSync(video),mp4Sha256=sha256(mp4);
    const qa=inspectMotionPreview(mp4,{sha256:mp4Sha256,draftSha256:propsSha256},compiled.expected);
    const receipt={version:'NATIVE-PREVIEW-1.0',runId,packageChecksum:pkg.checksum,recipeSha256:pkg.recipeSha256,
      revision:pkg.revision,renderer,selection:compiled.selection,eventOrder:compiled.order,assetInventory:compiled.assetInventory,
      propsSha256,mp4Sha256,qa,elapsedSeconds:(performance.now()-start)/1000,productionReady:false};
    writeFileSync(join(temp,'receipt.json'),JSON.stringify(receipt,null,2)+'\n',{flag:'wx'});
    try{renameSync(temp,destination);}catch(error){if(!existsSync(destination))throw error;return {...existing(),cacheHit:true};}
    return {...existing(),cacheHit:false};
  }finally{rmSync(temp,{recursive:true,force:true});}
}

export function checkNativePreviewAssets(receipt:Record<string,Json>,asset:Record<string,Json>){
  const review=object(asset.reviewContent,'Asset export review');
  const files=list(review.files,'Exported SVG pins').map(value=>{
    const entry=object(value,'SVG pin');
    return {path:string(entry.path,'SVG path'),sha256:string(entry.sha256,'SVG checksum')};
  }).sort((a,b)=>a.path.localeCompare(b.path));
  requireValid(canonical(files)===canonical(receipt.assetInventory),'Production asset bytes differ from approved native preview');
}

export function checkNativePreviewOrder(receipt:Record<string,Json>,order:string[][]){
  requireValid(canonical(order)===canonical(receipt.eventOrder),'Native preview reveal ordering changed; creative review required');
}
