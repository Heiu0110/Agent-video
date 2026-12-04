import {spawnSync} from 'node:child_process';
import {existsSync,mkdtempSync,readdirSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {StepError} from '../../orchestrator/runtime.ts';
import {object,requireValid,sha256} from '../s01/input.ts';

export type PreviewBinding={sha256:string;draftSha256:string};
type Expected={canvas:{width:number;height:number};fpsNumerator:number;fpsDenominator:number;evaluatedFrames:number};
const policy='s04-preview-technical-v1';

export function resolvePreviewTool(name:'ffprobe'|'ffmpeg'):string {
  const configured=process.env[name==='ffprobe'?'S04_FFPROBE':'S04_FFMPEG'];
  if(configured) return configured;
  const dir=fileURLToPath(new URL('../../../node_modules/@remotion/',import.meta.url));
  const suffix=process.platform==='win32'?'.exe':'';
  const prefix='compositor-'+process.platform+'-'+process.arch;
  for(const folder of existsSync(dir)?readdirSync(dir):[]){
    if(folder!==prefix && !folder.startsWith(prefix+'-')) continue;
    const installed=join(dir,folder,name+suffix);
    if(existsSync(installed)) return installed;
  }
  return name+suffix;
}

function invoke(tool:'ffprobe'|'ffmpeg',args:string[]):string {
  const result=spawnSync(resolvePreviewTool(tool),args,{encoding:'utf8',windowsHide:true,timeout:120000,maxBuffer:1024*1024});
  if(result.error && (result.error as NodeJS.ErrnoException).code==='ENOENT'){
    throw new StepError('REVIEW','Motion preview QA blocked: missing '+tool);
  }
  requireValid(!result.error && result.status===0 && !result.stderr.trim(),
    tool+' rejected the motion preview: '+(result.error?.message??result.stderr??'').trim().slice(0,400));
  return result.stdout;
}

function checkMetadata(value:unknown,expected:Expected) {
  const m=object(value,'Preview video metadata');
  const fps=typeof m.fps==='string'?/^(\d+)\/(\d+)$/.exec(m.fps):null;
  const rateN=Number(fps?.[1]), rateD=Number(fps?.[2]);
  const frameSeconds=expected.fpsDenominator/expected.fpsNumerator;
  const duration=expected.evaluatedFrames*frameSeconds;
  requireValid(Number.isSafeInteger(rateN) && Number.isSafeInteger(rateD) && rateD>0 && rateN>0 &&
    BigInt(rateN)*BigInt(expected.fpsDenominator)===BigInt(rateD)*BigInt(expected.fpsNumerator) &&
    m.width===expected.canvas.width && m.height===expected.canvas.height &&
    m.frameCount===expected.evaluatedFrames &&
    typeof m.videoDuration==='number' && Math.abs(m.videoDuration-duration)<=frameSeconds/2 &&
    typeof m.containerDuration==='number' && Math.abs(m.containerDuration-duration)<=frameSeconds/2 &&
    typeof m.codec==='string' && m.codec.length>0,'Preview MP4 metadata does not match MotionSpec');
  return m;
}

export function checkPreviewReceipt(value:unknown,binding:PreviewBinding,expected:Expected) {
  const receipt=object(value,'Motion preview QA receipt');
  requireValid(receipt.policy===policy && receipt.mp4Sha256===binding.sha256 &&
    receipt.renderInputSha256===binding.draftSha256,'Motion preview QA receipt checksum mismatch');
  requireValid(receipt.probe==='PASS' && receipt.decode==='PASS' &&
    receipt.renderProvenance==='NOT_VERIFIED','Incomplete motion preview QA receipt');
  checkMetadata(receipt.video,expected);
  return receipt;
}

export function inspectMotionPreview(bytes:Buffer,binding:PreviewBinding,expected:Expected) {
  requireValid(sha256(bytes)===binding.sha256,'Motion preview MP4 checksum mismatch');
  const directory=mkdtempSync(join(tmpdir(),'agent-video-motion-qa-'));
  try {
    const path=join(directory,'motion-preview.mp4');
    writeFileSync(path,bytes,{flag:'wx'});
    const probe=object(JSON.parse(invoke('ffprobe',['-v','error','-count_frames','-show_entries',
      'stream=codec_type,codec_name,width,height,avg_frame_rate,nb_read_frames,duration:format=format_name,duration',
      '-of','json',path])),'FFprobe JSON');
    const format=object(probe.format,'FFprobe container');
    requireValid(typeof format.format_name==='string' && format.format_name.split(',').includes('mp4') &&
      bytes.toString('ascii',4,8)==='ftyp','Preview is not an MP4 container');
    requireValid(Array.isArray(probe.streams),'Missing preview streams');
    const video=probe.streams.map(s=>object(s,'FFprobe stream')).filter(s=>s.codec_type==='video');
    requireValid(video.length===1,'Preview must contain exactly one video stream');
    const stream=video[0];
    const metadata=checkMetadata({width:stream.width,height:stream.height,fps:stream.avg_frame_rate,
      frameCount:Number(stream.nb_read_frames),videoDuration:Number(stream.duration),
      containerDuration:Number(format.duration),codec:stream.codec_name},expected);
    invoke('ffmpeg',['-hide_banner','-v','error','-xerror','-err_detect','explode','-i',path,'-map',
      '0:v:0','-c:v','rawvideo','-f','null','-']);
    return checkPreviewReceipt({policy,mp4Sha256:binding.sha256,renderInputSha256:binding.draftSha256,
      probe:'PASS',decode:'PASS',renderProvenance:'NOT_VERIFIED',video:metadata},binding,expected);
  } finally {
    rmSync(directory,{recursive:true,force:true});
  }
}
