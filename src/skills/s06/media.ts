import {spawnSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {StepError} from '../../orchestrator/runtime.ts';
import {resolvePreviewTool} from '../s04/preview-qa.ts';
import {requireValid,sha256} from '../s01/input.ts';
import {decodeWav,rate,stats} from './dsp.ts';

export function tool(name:'ffprobe'|'ffmpeg',args:string[]){
  const result=spawnSync(resolvePreviewTool(name),args,{encoding:'utf8',windowsHide:true,timeout:120000,maxBuffer:16*1024*1024});
  if(result.error&&(result.error as NodeJS.ErrnoException).code==='ENOENT') throw new StepError('REVIEW','S06 media tool missing: '+name);
  requireValid(!result.error&&result.status===0,name+' failed: '+(result.error?.message??result.stderr??'').trim().slice(-1600));
  return {stdout:result.stdout,stderr:result.stderr};
}
type Stream={codec_name:string;codec_type:string;sample_rate?:string;channels?:number;duration?:string;nb_frames?:string};
export function probe(file:string):{streams:Stream[];format:{format_name:string;duration:string}}{
  return JSON.parse(tool('ffprobe',['-v','error','-show_entries',
    'stream=codec_name,codec_type,sample_rate,channels,duration,nb_frames:format=format_name,duration','-of','json',file]).stdout);
}
function audioStream(file:string){
  const info=probe(file);
  const streams=info.streams.filter(s=>s.codec_type==='audio');
  requireValid(streams.length===1,'Expected exactly one audio stream');
  return {stream:streams[0],format:info.format.format_name};
}
export function normalizeImported(input:string,output:string){
  const {stream,format}=audioStream(input);
  requireValid((format==='mp3'&&stream.codec_name==='mp3')||
    (format==='wav'&&stream.codec_name.startsWith('pcm_')),'Imported audio must be valid PCM WAV or MP3');
  requireValid(Number(stream.duration)>0&&Number(stream.duration)<=180,'Imported audio duration outside supported bounds');
  tool('ffmpeg',['-v','error','-xerror','-err_detect','explode','-n','-i',input,'-map','0:a:0','-ar','48000','-ac','2',
    '-c:a','pcm_s16le',output]);
  return {samples:decodeWav(readFileSync(output)),format,codec:stream.codec_name};
}
export function checkAudioDuration(actualSamples:number,expectedSamples:number,tolerance=0){
  requireValid(Number.isSafeInteger(actualSamples)&&Math.abs(actualSamples-expectedSamples)<=tolerance,
    'Decoded audio duration differs from plan');
}
export function inspectMaster(file:string,expectedSamples:number,combineDecode=false){
  const {stream,format}=audioStream(file);
  requireValid(format==='wav'&&stream.codec_name==='pcm_s16le'&&Number(stream.sample_rate)===rate&&stream.channels===2,
    'Unexpected master audio format');
  const samples=decodeWav(readFileSync(file)), result=stats(samples);
  checkAudioDuration(result.sampleFrames,expectedSamples);
  requireValid(result.clippedSampleFrames===0,'Master clipping detected');
  if(!combineDecode)tool('ffmpeg',['-hide_banner','-v','error','-xerror','-err_detect','explode','-i',file,'-map','0:a:0','-c:a','pcm_s16le','-f','null','-']);
  const log=tool('ffmpeg',['-hide_banner','-v','info','-xerror',...(combineDecode?['-err_detect','explode']:[]),'-i',file,
    ...(combineDecode?['-map','0:a:0']:[]),'-af',
    'loudnorm=I=-16:TP=-1:LRA=11:print_format=json','-c:a','pcm_s16le','-f','null','-']).stderr;
  const match=/\{\s*"input_i"[\s\S]*?\}/.exec(log);
  const report=match?JSON.parse(match[0]):null;
  const numeric=(value:unknown)=>Number.isFinite(Number(value))&&value!==null?Number(value):null;
  return {probe:'PASS',fullDecode:'PASS',sampleRate:rate,channels:2,seconds:result.sampleFrames/rate,...result,
    integratedLufs:numeric(report?.input_i),truePeakDbTP:numeric(report?.input_tp),
    loudnessMethod:report?'FFmpeg loudnorm analysis (measurement only)':'NOT_RUN'};
}
function videoPackets(path:string){
  const result=JSON.parse(tool('ffprobe',['-v','error','-select_streams','v:0','-show_packets',
    '-show_entries','packet=pts_time,dts_time,duration_time,flags,data_hash','-show_data_hash','sha256','-of','json',path]).stdout);
  requireValid(Array.isArray(result.packets)&&result.packets.length>0&&
    result.packets.every((p:{data_hash?:string})=>p.data_hash?.startsWith('SHA256:')),'Video packet digests unavailable');
  return result.packets;
}
export function muxPreview(video:string,master:string,output:string,frames:number,seconds:number){
  tool('ffmpeg',['-hide_banner','-v','error','-xerror','-n','-i',video,'-i',master,'-map','0:v:0','-map','1:a:0',
    '-c:v','copy','-c:a','aac','-b:a','192k','-movie_timescale',String(rate),'-movflags','+faststart',output]);
  const before=videoPackets(video),after=videoPackets(output);
  requireValid(before.length===frames&&JSON.stringify(before)===JSON.stringify(after),'Mux video bytes or packet timing changed');
  const {stream}=audioStream(output);
  requireValid(stream.codec_name==='aac'&&Number(stream.sample_rate)===rate&&stream.channels===2&&
    Math.abs(Number(stream.duration)-seconds)<=1/rate,'Mux audio format or duration mismatch');
  tool('ffmpeg',['-hide_banner','-v','error','-xerror','-err_detect','explode','-i',output,
    '-map','0:v:0','-map','0:a:0','-c:v','rawvideo','-c:a','pcm_s16le','-f','null','-']);
  return {videoPacketIntegrity:'PASS',verifiedVideoPackets:before.length,videoPacketDigest:sha256(JSON.stringify(before)),
    fullDecode:'PASS',audioCodec:'aac',audioSeconds:Number(stream.duration)};
}
