import {spawnSync} from 'node:child_process';
import {copyFileSync,existsSync,lstatSync,mkdirSync,mkdtempSync,readFileSync,realpathSync,renameSync,rmSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {canonical,StepError} from '../../orchestrator/runtime.ts';
import {requireValid,sha256} from '../s01/input.ts';
import {resolvePreviewTool} from '../s04/preview-qa.ts';
import {tool} from '../s06/media.ts';
import type {loadRenderRequest} from './input.ts';

type Input=ReturnType<typeof loadRenderRequest>;
export const productionPictureEntry='src/skills/s05/preview-entry.tsx', productionPictureComposition='EditorialPreview';
export const productionPictureFlags=['--codec=h264','--pixel-format=yuv420p','--muted','--log=warn','--concurrency=2'] as const;
const entry=productionPictureEntry, composition=productionPictureComposition;
const cli='node_modules/@remotion/cli/remotion-cli.js';
const encoder='s07-render-v2';

export function environment(){
  const version=(name:'ffmpeg'|'ffprobe')=>{
    const result=spawnSync(resolvePreviewTool(name),['-version'],{encoding:'utf8',timeout:10000,windowsHide:true});
    requireValid(result.status===0&&!result.error,'Missing or unavailable '+name);
    return result.stdout.split(/\r?\n/)[0];
  };
  return {platform:process.platform,arch:process.arch,node:process.version,
    renderer:JSON.parse(readFileSync('node_modules/remotion/package.json','utf8')).version as string,
    ffmpeg:version('ffmpeg'),ffprobe:version('ffprobe')};
}
export type Environment=ReturnType<typeof environment>;
export function directory(path:string){
  mkdirSync(path,{recursive:true});
  requireValid(realpathSync(path)===resolve(path),'Redirected S07 output directory');
  return path;
}
export function pictureSourcePaths(typography:boolean){
  const sources=[entry,'src/skills/s05/engine.ts','src/skills/s04/MotionPreview.tsx','src/skills/s04/engine.ts','package-lock.json'];
  if(typography)sources.push('src/typography/layout.ts','src/typography/Typography.tsx','src/typography/education.ts',
    'src/skills/s04/educational-motion.ts','src/typography/visual-direction.ts');
  return sources;
}
function cacheKey(input:Input,env:Environment,legacy:boolean){
  const sources=pictureSourcePaths(!!input.typography);
  const {aacBitrateKbps:_bitrate,...oldProfile}=input.profile;
  return sha256(canonical({version:legacy?'s07-render-v1':encoder,environment:env,profile:legacy?oldProfile:input.profile,props:input.pins.renderPropsSha256,
    master:input.pins.media.find(m=>m.name==='master-mix.wav')!.sha256,
    ...(input.typography?{typography:input.typography.fingerprint,
      resolvedOverlay:sha256(canonical(input.typography.overlay.cues))}:{}),
    sources:sources.map(path=>({path,sha256:sha256(readFileSync(path))}))}));
}
export function renderKey(input:Input,env:Environment){
  return cacheKey(input,env,false);
}
export function audioEncodeArgs(bitrate:Input['profile']['aacBitrateKbps']){
  return ['-c:a','aac','-profile:a','aac_low','-b:a',bitrate+'k'];
}
type Command={command:string[];startedAt:string;endedAt:string;exitCode:number;signal:string|null};
type RenderRecord={key:string;kind:string;composition:string;environment:Environment;commands:Command[];
  intermediateSha256:string;mp4Sha256:string;encoderVersion?:string;aacBitrateKbps?:number;
  typographyPropsSha256?:string;
  pictureReuse?:{cacheKey:string;sourceMp4Sha256:string;renderLogSha256:string}};
function observe(executable:string,args:string[],command:string[],timeout:number){
  const startedAt=new Date().toISOString();
  const child=spawnSync(executable,args,{timeout,encoding:'utf8',windowsHide:true,maxBuffer:16*1024*1024});
  const observed={command,startedAt,endedAt:new Date().toISOString(),exitCode:child.status??-1,signal:child.signal};
  if(child.error||child.status!==0){
    const detail=(child.stderr||child.stdout||child.error?.message||'No diagnostics').replaceAll(process.cwd(),'<workspace>').trim().slice(-900);
    const transient=child.error?.message.includes('ETIMEDOUT')||/resource temporarily unavailable|browser disconnected/i.test(detail);
    const code=transient?'TRANSIENT':'TECHNICAL';
    throw new StepError(code,JSON.stringify({observed,detail}));
  }
  return observed;
}
export function renderPicture(input:Input,env:Environment,root:string,key:string){
  requireValid(sha256(readFileSync(input.master))===input.pins.media.find(m=>m.name==='master-mix.wav')?.sha256,
    'Approved master WAV changed before render or mux');
  const parent=directory(join(root,'render-cache')), cache=join(parent,key);
  const approvedProps=JSON.parse(input.props.toString('utf8'));
  requireValid(!Object.hasOwn(approvedProps,'typography'),'Editorial props cannot supply S07 typography');
  const composedProps=input.typography?JSON.stringify({...approvedProps,typography:input.typography.overlay}):null;
  const verify=(folder:string,expectedKey:string)=>{
    requireValid(realpathSync(folder)===resolve(folder),'Redirected render cache');
    const paths=['props.json','render-log.json','picture.mp4','final-video.mp4'].map(name=>join(folder,name));
    requireValid(paths.every(path=>lstatSync(path).isFile()),'Invalid render cache files');
    const log=readFileSync(paths[1]);
    const record=JSON.parse(log.toString('utf8')) as RenderRecord;
    requireValid(record.key===expectedKey&&record.kind==='DIRECTLY_OBSERVED'&&record.composition===composition&&
      canonical(record.environment)===canonical(env)&&Array.isArray(record.commands)&&record.commands.length>=2&&
      record.commands.every(c=>c.exitCode===0)&&sha256(readFileSync(paths[0]))===input.pins.renderPropsSha256&&
      sha256(readFileSync(join(folder,'picture.mp4')))===record.intermediateSha256&&
      sha256(readFileSync(join(folder,'final-video.mp4')))===record.mp4Sha256,'Render cache verification failed');
    return {record,video:paths[3],picture:paths[2],logSha256:sha256(log)};
  };
  const bitrate=input.profile.aacBitrateKbps;
  const encoding=audioEncodeArgs(bitrate);
  const current=()=>{
    const result=verify(cache,key),command=result.record.commands.at(-1)!.command;
    requireValid(result.record.encoderVersion===encoder&&result.record.aacBitrateKbps===bitrate&&
      encoding.every((arg,i)=>command[command.indexOf('-c:a')+i]===arg),'Cached AAC configuration differs');
    if(composedProps){
      const file=join(cache,'typography-props.json');
      requireValid(lstatSync(file).isFile()&&sha256(readFileSync(file))===sha256(composedProps)&&
        result.record.typographyPropsSha256===sha256(composedProps),'Cached typography props differ');
    }
    return result;
  };
  if(existsSync(cache))return current();
  const videoFormat=(path:string)=>{
    const result=JSON.parse(tool('ffprobe',['-v','error','-select_streams','v:0','-show_entries',
      'stream=pix_fmt,color_range','-of','json',path]).stdout);
    return result.streams[0] as {pix_fmt?:string;color_range?:string};
  };
  const legacyKey=cacheKey(input,env,true);
  const legacyFolder=input.typography?undefined:[join(parent,legacyKey+'-limited'),join(parent,legacyKey)].find(existsSync);
  const previous=legacyFolder?verify(legacyFolder,legacyKey):null;
  const priorFormat=previous?videoFormat(previous.video):null;
  const copyPrior=priorFormat?.pix_fmt==='yuv420p'&&priorFormat.color_range==='tv';
  const temp=mkdtempSync(join(parent,'render-'));
  try{
    const props=join(temp,'props.json'),picture=join(temp,'picture.mp4'),video=join(temp,'final-video.mp4');
    writeFileSync(props,input.props,{flag:'wx'});
    const renderProps=input.typography?join(temp,'typography-props.json'):props;
    if(composedProps)writeFileSync(renderProps,composedProps,{flag:'wx'});
    const flags=productionPictureFlags;
    const commands=previous?[...previous.record.commands]:[observe(process.execPath,
      [cli,'render',entry,composition,picture,'--props='+renderProps,...flags],
      ['node',cli,'render',entry,composition,'<picture.mp4>',composedProps?'--props=<pinned typography props>':'--props=<pinned props>',...flags],12*60*1000)];
    if(previous)copyFileSync(previous.picture,picture);
    const source=copyPrior?previous!.video:picture;
    const format=copyPrior?priorFormat:videoFormat(picture);
    requireValid(format.pix_fmt==='yuv420p'||format.pix_fmt==='yuvj420p','Unexpected Remotion picture format: '+format.pix_fmt);
    const full=format.pix_fmt==='yuvj420p'||format.color_range==='pc';
    const videoCodec=format.pix_fmt==='yuv420p'&&format.color_range==='tv'?['-c:v','copy']:
      ['-vf','scale=in_range='+(full?'full':'limited')+':out_range=limited,format=yuv420p','-c:v','libx264','-crf','17','-color_range','tv'];
    const muxArgs=['-map','0:v:0','-map','1:a:0',...videoCodec,...encoding,'-movflags','+faststart'];
    const mux=observe(resolvePreviewTool('ffmpeg'),['-v','error','-xerror','-n','-i',source,'-i',input.master,...muxArgs,video],
      ['ffmpeg','-v','error','-xerror','-n','-i',copyPrior?'<verified cached picture stream>':'<picture.mp4>',
        '-i','<pinned master.wav>',...muxArgs,'<final-video.mp4>'],120000);
    const record:RenderRecord={key,kind:'DIRECTLY_OBSERVED',composition,environment:env,commands:[...commands,mux],
      intermediateSha256:sha256(readFileSync(picture)),mp4Sha256:sha256(readFileSync(video)),
      encoderVersion:encoder,aacBitrateKbps:bitrate,...(composedProps?{typographyPropsSha256:sha256(composedProps)}:{}),...(previous?{pictureReuse:{cacheKey:legacyKey,
        sourceMp4Sha256:copyPrior?previous.record.mp4Sha256:previous.record.intermediateSha256,renderLogSha256:previous.logSha256}}:{})};
    writeFileSync(join(temp,'render-log.json'),canonical(record),{flag:'wx'});
    try{renameSync(temp,cache);}catch(error){if(!existsSync(cache))throw error;}
    return current();
  }finally{rmSync(temp,{recursive:true,force:true});}
}
