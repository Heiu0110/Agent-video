import {closeSync,fstatSync,openSync,readFileSync,readSync,writeFileSync,writeSync} from 'node:fs';
import {join} from 'node:path';
import {canonical} from '../../orchestrator/runtime.ts';
import {requireValid,sha256} from '../s01/input.ts';
import {decodeWav} from '../s06/dsp.ts';
import {tool} from '../s06/media.ts';
import type {loadRenderRequest} from './input.ts';
import {contrast} from '../../typography/education.ts';
import {activeAt,cueBounds} from '../../typography/layout.ts';
import {evaluate as evaluateMotion} from '../s04/engine.ts';
import type {MotionProps} from '../s04/MotionPreview.tsx';
import {evaluateEdit} from '../s05/engine.ts';
import type {EditMap} from '../s05/engine.ts';

type Input=ReturnType<typeof loadRenderRequest>;
export const policy='s07-qa-v01.4';
const levelToleranceDb=1;
const pcmLsb=1/32768;
const rgbWidth=96,rgbHeight=170;

export function pictureRepeatKind(motion:MotionProps['motion'],map:EditMap,frame:number,referenceRepeated:boolean){
  requireValid(Number.isInteger(frame)&&frame>0&&frame<map.totalFrames,'Invalid repeated-frame index');
  const signature=(at:number)=>canonical(evaluateEdit(map,at).map(mapped=>{
    const shot=motion.shots.find(shot=>shot.key===mapped.shotKey);
    requireValid(shot,'Repeated-frame mapping references an unknown motion shot');
    const poses=evaluateMotion(shot,mapped.frame,[motion.canvas.width/2,motion.canvas.height/2]);
    return {clip:mapped.clipId,shot:shot.shotRef,opacity:mapped.opacity,
      effect:mapped.effect??null,tint:mapped.tint??null,
      layers:shot.layers.map(layer=>({key:layer.key,asset:layer.asset,z:layer.z,
        pose:poses.get(layer.key)!}))};
  }));
  if(signature(frame)===signature(frame-1)){
    const held=evaluateEdit(map,frame).every(mapped=>map.clips.find(clip=>clip.id===mapped.clipId)?.kind==='HOLD');
    return held?'INTENTIONAL_HOLD':'EXPECTED_STATIC_CONTENT';
  }
  return referenceRepeated?'REFERENCE_STATIC_CONTENT':'MOTION_FREEZE';
}

export function levelFidelity(master:Float32Array,decoded:Float32Array,lag:number,masterLufs:number|null,decodedLufs:number|null){
  const first=Math.max(0,-lag),last=Math.min(master.length/2,decoded.length/2-lag);
  requireValid(last>first,'No comparable audio samples');
  let referencePower=0,decodedPower=0,referencePeak=0,decodedPeak=0;
  for(let f=first;f<last;f++){
    for(let c=0;c<2;c++){
      const x=master[f*2+c],y=decoded[(f+lag)*2+c];
      referencePower+=x*x;decodedPower+=y*y;
      referencePeak=Math.max(referencePeak,Math.abs(x));decodedPeak=Math.max(decodedPeak,Math.abs(y));
    }
  }
  const samples=2*(last-first);
  const referenceRms=Math.sqrt(referencePower/samples),decodedRms=Math.sqrt(decodedPower/samples);
  const silence=referencePeak===0?'SILENT':referenceRms<=.0001?'NEAR_SILENCE':'ACTIVE';
  const factor=10**(levelToleranceDb/20);
  const rmsDeltaDb=referenceRms>0&&decodedRms>0?20*Math.log10(decodedRms/referenceRms):null;
  const loudnessDeltaLu=masterLufs!==null&&decodedLufs!==null?decodedLufs-masterLufs:null;
  const rmsPass=silence==='SILENT'?decodedPeak<=pcmLsb:silence==='NEAR_SILENCE'?
    decodedRms>=referenceRms/factor-pcmLsb&&decodedRms<=referenceRms*factor+pcmLsb&&
    decodedPeak<=referencePeak*factor+pcmLsb:rmsDeltaDb!==null&&Math.abs(rmsDeltaDb)<=levelToleranceDb;
  const measurement={silence,referenceRms,decodedRms,rmsDeltaDb,referenceLufs:masterLufs,decodedLufs,loudnessDeltaLu,
    toleranceDb:levelToleranceDb,nearSilencePcmAllowance:pcmLsb};
  requireValid(rmsPass&&(loudnessDeltaLu===null||Math.abs(loudnessDeltaLu)<=levelToleranceDb),
    'Audio level fidelity failed: '+JSON.stringify(measurement));
  return measurement;
}

export function colorFidelity(finalPath:string,referencePath:string,frames:number,bytesPerFrame=rgbWidth*rgbHeight*3){
  const final=openSync(finalPath,'r');
  try{
    const reference=openSync(referencePath,'r');
    try{
      requireValid(fstatSync(final).size===frames*bytesPerFrame&&fstatSync(reference).size===frames*bytesPerFrame,
        'RGB sample count mismatch');
      const a=Buffer.alloc(bytesPerFrame),b=Buffer.alloc(bytesPerFrame);
      let sum=0,worst=0;
      for(let f=0;f<frames;f++){
        requireValid(readSync(final,a)===a.length&&readSync(reference,b)===b.length,'Incomplete RGB frame');
        let error=0;
        for(let i=0;i<a.length;i++)error+=Math.abs(a[i]-b[i]);
        const mean=error/a.length;
        sum+=mean;worst=Math.max(worst,mean);
      }
      const measurement={method:'All frames, area-downsampled RGB24 with signaled range conversion',
        width:rgbWidth,height:rgbHeight,meanRgbError:sum/frames,worstFrameRgbError:worst,tolerance:{mean:4,perFrame:8}};
      requireValid(measurement.meanRgbError<=measurement.tolerance.mean&&worst<=measurement.tolerance.perFrame,
        'Color fidelity failed: '+JSON.stringify(measurement));
      return measurement;
    }finally{closeSync(reference);}
  }finally{closeSync(final);}
}
export type Check={id:string;applicable:boolean;required:boolean;method:string;measurement:unknown;
  evidence:string[];status:'PASS'|'FAIL'|'NOT_RUN'|'NOT_APPLICABLE';reason:string};
export function readiness(checks:Check[],humanApprovalVerified:boolean){
  return humanApprovalVerified&&checks.length>0&&checks.every(c=>!c.required||
    (c.applicable?c.status==='PASS':c.status==='NOT_APPLICABLE'&&Boolean(c.reason.trim())));
}
export function verifyReview(approval:unknown,fingerprint:string,mp4Sha256:string,receiptPolicy:string){
  if(approval===null) return;
  const a=approval as Record<string,unknown>;
  requireValid(a&&a.fingerprint===fingerprint&&a.artifactSha256===mp4Sha256&&a.policy===receiptPolicy,
    'Final QA approval does not match exact artifact, policy and fingerprint');
  requireValid(false,'Submit a checksum-pinned humanReview record instead of an approval-only request');
}

export function validateMetadata(info:{streams:Record<string,unknown>[];format:Record<string,unknown>},
  profile:Input['profile'],seconds:number){
  const v=info.streams.find(s=>s.codec_type==='video'), a=info.streams.find(s=>s.codec_type==='audio');
  const fps=profile.fpsNumerator+'/'+profile.fpsDenominator;
  requireValid(info.streams.length===2&&String(info.format.format_name).split(',').includes('mp4')&&
    v?.codec_name==='h264'&&v.pix_fmt==='yuv420p'&&v.color_range==='tv'&&v.width===profile.width&&v.height===profile.height&&
    v.avg_frame_rate===fps&&Number(v.nb_read_frames)===profile.frames&&
    a?.codec_name==='aac'&&Number(a.sample_rate)===48000&&a.channels===2&&
    [v.duration,a.duration,info.format.duration].every(d=>Math.abs(Number(d)-seconds)<.002),
    'Final MP4 metadata or duration differs from frozen output profile');
  return {video:v,audio:a,container:info.format};
}

export function evaluate(input:Input,video:string,folder:string,renderedTypography?:string){
  const motion=(JSON.parse(input.props.toString('utf8')) as MotionProps).motion;
  const profile=input.profile, frameCount=profile.frames, frameTime=profile.fpsDenominator/profile.fpsNumerator;
  const probe=(args:string[])=>JSON.parse(tool('ffprobe',['-v','error',...args,'-of','json',video]).stdout);
  const fields='stream=codec_type,codec_name,width,height,pix_fmt,color_range,avg_frame_rate,nb_read_frames,duration,sample_rate,channels:format=format_name,duration';
  const metadata=validateMetadata(probe(['-count_frames','-show_entries',fields]),profile,input.seconds);
  const bytes=readFileSync(video);
  const boxes:string[]=[];
  for(let at=0;at+8<=bytes.length;){
    const size=bytes.readUInt32BE(at);
    requireValid(size>=8&&at+size<=bytes.length,'Invalid MP4 top-level box');
    boxes.push(bytes.toString('ascii',at+4,at+8));
    at+=size;
  }
  requireValid(boxes.includes('moov')&&boxes.includes('mdat')&&boxes.indexOf('moov')<boxes.indexOf('mdat'),'MP4 fast start missing');
  const packets=probe(['-select_streams','v:0','-show_packets','-show_entries','packet=pts_time,dts_time,duration_time']).packets as
    {pts_time:string;dts_time:string;duration_time:string}[];
  const pts=packets.map(p=>Number(p.pts_time)).sort((a,b)=>a-b);
  const cadenceError=Math.max(...pts.map((p,i)=>Math.abs(p-i*frameTime)));
  requireValid(pts.length===frameCount&&cadenceError<.00001&&packets.every((p,i)=>
    Math.abs(Number(p.duration_time)-frameTime)<.00001&&Number.isFinite(Number(p.dts_time))&&
    (!i||Number(p.dts_time)>Number(packets[i-1].dts_time))),'Invalid video presentation cadence');
  tool('ffmpeg',['-v','error','-xerror','-err_detect','explode','-i',video,'-map','0:v:0','-map','0:a:0',
    '-c:v','rawvideo','-threads:v','1','-c:a','pcm_s16le','-f','null','-']);

  const sample=(path:string,name:string,filter:string)=>{
    const target=join(folder,name);
    tool('ffmpeg',['-v','error','-xerror','-i',path,'-map','0:v:0','-vf',filter,
      '-fps_mode','passthrough','-c:v','rawvideo','-threads','1','-f','image2pipe',target]);
    return target;
  };
  const reference=(name:string,filter:string,w:number,h:number,channels:number)=>{
    const path=sample(input.picture,name,filter);
    if(!input.typography)return path;
    requireValid(renderedTypography,'Typography comparison requires the pinned Remotion intermediate');
    const overlayPath=sample(renderedTypography,'typography-'+name,filter);
    const base=openSync(path,'r+'), overlay=openSync(overlayPath,'r');
    const bytes=w*h*channels;
    const row=Buffer.alloc(w*channels);
    try{
      requireValid(fstatSync(base).size===frameCount*bytes&&fstatSync(overlay).size===frameCount*bytes,
        'Typography reference frame count mismatch');
      for(let f=0;f<frameCount;f++){
        for(const cue of input.typography.overlay.cues.filter(cue=>activeAt(cue,f))){
          const box=cueBounds(cue,profile.width as number,profile.height as number);
          const left=Math.floor(box.x*w/Number(profile.width)),right=Math.ceil((box.x+box.width)*w/Number(profile.width));
          const top=Math.floor(box.y*h/Number(profile.height)),bottom=Math.ceil((box.y+box.height)*h/Number(profile.height));
          const length=(right-left)*channels;
          for(let y=top;y<bottom;y++){
            const position=f*bytes+(y*w+left)*channels;
            if(channels===3&&cue.component?.open){
              requireValid(readSync(base,row,0,length,position)===length,'Missing open typography background pixels');
              const {foreground,accent=foreground}=cue.component.design;
              for(let i=0;i<length;i+=3){
                const background='#'+row.toString('hex',i,i+3);
                requireValid([foreground,accent].every(color=>
                  Math.max(contrast(color,background),contrast(background,color))>=4.5),
                'Open typography background fails contrast: '+cue.id+' frame '+f);
              }
            }
            requireValid(readSync(overlay,row,0,length,position)===length,'Missing typography reference pixels');
            requireValid(writeSync(base,row,0,length,position)===length,'Incomplete typography comparison reference');
          }
        }
      }
    }finally{closeSync(base);closeSync(overlay);}
    return path;
  };
  const lumaFilter='scale=48:86:flags=area,format=gray';
  const final=readFileSync(sample(video,'final.gray',lumaFilter));
  const approved=readFileSync(reference('approved.gray',lumaFilter,48,86,1)), stride=48*86;
  requireValid(final.length===frameCount*stride&&approved.length===final.length,'Picture sample count mismatch');
  const unexpectedBlack:number[]=[], unexpectedRepeat:number[]=[], approvedRepeats:number[]=[];
  const repeatClassification:{frame:number;kind:ReturnType<typeof pictureRepeatKind>}[]=[];
  const cutFrames=Array.from(new Set(input.map.clips.map(c=>c.timeline.startFrame))).filter(n=>n>0);
  const cutWindow=new Set(cutFrames.flatMap(n=>[n-2,n-1,n,n+1,n+2]).filter(n=>n>=0&&n<frameCount));
  const cutSamples:{frame:number;meanAbsoluteLumaError:number}[]=[];
  let captionFrames=0,worstCaptionLuma=0;
  let worst=0,sum=0;
  for(let f=0;f<frameCount;f++){
    const start=f*stride, end=start+stride;
    const a=final.subarray(start,end), b=approved.subarray(start,end);
    let delta=0;
    for(let i=0;i<stride;i++) delta+=Math.abs(a[i]-b[i]);
    const avg=delta/stride;
    const cues=input.typography?.overlay.cues.filter(cue=>activeAt(cue,f))??[];
    if(cues.length)captionFrames++;
    for(const cue of cues){
      const box=cueBounds(cue,Number(profile.width),Number(profile.height));
      const left=Math.ceil(box.x*48/Number(profile.width)),right=Math.floor((box.x+box.width)*48/Number(profile.width));
      const top=Math.ceil(box.y*86/Number(profile.height)),bottom=Math.floor((box.y+box.height)*86/Number(profile.height));
      let error=0,bright=0,missing=0;
      for(let y=top;y<bottom;y++)for(let x=left;x<right;x++){
        const i=y*48+x;
        error+=Math.abs(a[i]-b[i]);
        if(b[i]>=120){bright++;if(a[i]<100)missing++;}
      }
      const mean=error/((right-left)*(bottom-top));
      requireValid(bright>0&&missing/bright<=.15&&mean<=8,'Burn-in glyph samples differ from the Remotion frame: '+cue.id+' frame '+f);
      worstCaptionLuma=Math.max(worstCaptionLuma,mean);
    }
    worst=Math.max(worst,avg);sum+=avg;
    if(cutWindow.has(f)||f===0||f===Math.floor(frameCount/2)||f===frameCount-1)cutSamples.push({frame:f,meanAbsoluteLumaError:avg});
    if(a.every(x=>x<20)&&!b.every(x=>x<20)) unexpectedBlack.push(f);
    // Picture freeze detection ignores just the authorized overlay on either
    // frame. Re-encoding may quantize subpixel graphic motion to equal samples.
    const priorCues=input.typography?.overlay.cues.filter(cue=>activeAt(cue,f-1))??[];
    const excluded=[...cues,...priorCues].map(cue=>{
      const box=cueBounds(cue,Number(profile.width),Number(profile.height));
      return {left:Math.floor(box.x*48/Number(profile.width)),right:Math.ceil((box.x+box.width)*48/Number(profile.width)),
        top:Math.floor(box.y*86/Number(profile.height)),bottom:Math.ceil((box.y+box.height)*86/Number(profile.height))};
    });
    const samePicture=(current:Buffer,prior:Buffer)=>{
      if(!excluded.length)return current.equals(prior);
      for(let y=0;y<86;y++)for(let x=0;x<48;x++){
        const i=y*48+x;
        if(current[i]!==prior[i]&&!excluded.some(box=>x>=box.left&&x<box.right&&y>=box.top&&y<box.bottom))return false;
      }
      return true;
    };
    if(f&&samePicture(a,final.subarray(start-stride,start))){
      const kind=pictureRepeatKind(motion,input.map,f,samePicture(b,approved.subarray(start-stride,start)));
      repeatClassification.push({frame:f,kind});
      if(kind==='MOTION_FREEZE')unexpectedRepeat.push(f);
      else approvedRepeats.push(f);
    }
  }
  requireValid(worst<=8&&sum/frameCount<=3&&!unexpectedBlack.length&&!unexpectedRepeat.length,
    'Picture comparison failed: '+JSON.stringify({worst,mean:sum/frameCount,unexpectedBlack,unexpectedRepeat}));
  const rgbFilter='scale='+rgbWidth+':'+rgbHeight+':flags=area,format=rgb24';
  const color=colorFidelity(sample(video,'final.rgb',rgbFilter),reference('approved.rgb',rgbFilter,rgbWidth,rgbHeight,3),frameCount);
  const picture={comparedFrames:frameCount,meanLumaError:sum/frameCount,worstFrameLumaError:worst,color,
    tolerance:{mean:3,perFrame:8},unexpectedBlack,unexpectedRepeat,approvedRepeats,repeatClassification,cutSamples};
  const sheet=(name:string,frames:number[],cols:number)=>{
    const width=48*cols,height=86*Math.ceil(frames.length/cols), grid=Buffer.alloc(width*height);
    for(const [i,frame] of frames.entries()) for(let y=0;y<86;y++){
      const source=frame*stride+y*48;
      final.copy(grid,(Math.floor(i/cols)*86+y)*width+(i%cols)*48,source,source+48);
    }
    // Native grayscale BMP output from the same frames used by the evaluator.
    const header=Buffer.alloc(54), pixels=Buffer.alloc(width*height*3);
    header.write('BM');header.writeUInt32LE(54+pixels.length,2);header.writeUInt32LE(54,10);header.writeUInt32LE(40,14);
    header.writeInt32LE(width,18);header.writeInt32LE(-height,22);header.writeUInt16LE(1,26);header.writeUInt16LE(24,28);
    for(let i=0;i<grid.length;i++)pixels.fill(grid[i],i*3,i*3+3);
    writeFileSync(join(folder,name),Buffer.concat([header,pixels]),{flag:'wx'});
  };
  sheet('contact-sheet.bmp',[...new Set([0,Math.floor(frameCount/2),frameCount-1])],3);
  if(cutWindow.size) sheet('cut-boundaries.bmp',[...cutWindow],5);

  const pcm=join(folder,'decoded.wav');
  tool('ffmpeg',['-v','error','-xerror','-i',video,'-map','0:a:0','-c:a','pcm_s16le','-f','wav',pcm]);
  const decoded=decodeWav(readFileSync(pcm));
  const master=decodeWav(readFileSync(input.master)), count=master.length/2;
  const log=tool('ffmpeg',['-v','info','-xerror','-i',video,'-map','0:a:0','-af',
    'loudnorm=I=-16:TP=-1:LRA=11:print_format=json','-c:a','pcm_s16le','-f','null','-']).stderr;
  const reading=/\{\s*"input_i"[\s\S]*?\}/.exec(log);
  requireValid(reading,'Loudness measurement missing');
  const loudness=JSON.parse(reading[0]);
  const durationSamples=decoded.length/2;
  requireValid(durationSamples>=count&&durationSamples<=count+1023,'AAC decoded length is outside tail padding allowance');
  let peak=0, clipping=0, quiet=0,silenceStart=-1;
  const unexpectedSilence:number[]=[];
  for(let f=0;f<count;f++){
    const max=Math.max(Math.abs(decoded[f*2]),Math.abs(decoded[f*2+1]));
    peak=Math.max(peak,max);if(max>=32767/32768)clipping++;
    const isUnexpected=max<.001&&Math.max(Math.abs(master[f*2]),Math.abs(master[f*2+1]))>=.003;
    if(isUnexpected){if(silenceStart<0)silenceStart=f;quiet++;if(quiet===8640)unexpectedSilence.push(silenceStart);}
    else{quiet=0;silenceStart=-1;}
  }
  const correlation=(lag:number,start=1024,end=count-1024)=>{
    let xy=0,xx=0,yy=0;
    for(let i=start;i<end;i+=13){
      for(let c=0;c<2;c++){
        const x=master[i*2+c], y=decoded[(i+lag)*2+c];
        xy+=x*y;xx+=x*x;yy+=y*y;
      }
    }
    return {lag,correlation:xx&&yy?xy/Math.sqrt(xx*yy):xx===yy?1:0};
  };
  const coarse=Array.from({length:33},(_,i)=>correlation((i-16)*32)).sort((a,b)=>b.correlation-a.correlation)[0];
  const best=[correlation(0),...Array.from({length:33},(_,i)=>correlation(coarse.lag+i-16))]
    .sort((a,b)=>b.correlation-a.correlation||Math.abs(a.lag)-Math.abs(b.lag))[0];
  const truePeak=Number(loudness.input_tp), lufs=Number(loudness.input_i);
  const silent=master.every(s=>s===0);
  const level=levelFidelity(master,decoded,best.lag,input.masterLufs,Number.isFinite(lufs)?lufs:null);
  requireValid((silent||best.correlation>=.96&&Math.abs(best.lag)<=48)&&!unexpectedSilence.length&&!clipping&&
    (Number.isFinite(truePeak)?truePeak<=0:level.silence!=='ACTIVE')&&
    (Number.isFinite(lufs)||level.silence!=='ACTIVE'),'Decoded AAC differs from approved master or clips');
  requireValid(Array.isArray(input.timings),'Approved timing evidence missing');
  const eventWindows=input.timings.filter(t=>t&&typeof t==='object'&&!Array.isArray(t)&&t.onsetSample!==null).map(t=>{
    const anchor=t as Record<string,unknown>, sample=Number(anchor.scheduledSample);
    const start=Math.max(1024,sample-800), end=Math.min(count-1024,Number(anchor.endSample),sample+4800);
    requireValid(start<end,'Invalid approved event window');
    const measured=correlation(best.lag,start,end);
    requireValid(measured.correlation>=.90,'Decoded AAC differs around event anchor: '+anchor.cueId);
    return {cueId:String(anchor.cueId),scheduledSample:sample,startSample:start,endSample:end,...measured};
  });
  const audio={sampleFrames:count,decodedSampleFrames:durationSamples,tailPaddingSamples:durationSamples-count,
    method:'FFmpeg decoder applies MP4 priming edit; compare approved-duration PCM16 samples; search lag ±528 samples',
    best,zeroLagCorrelation:correlation(0).correlation,peak,clipping,integratedLufs:Number.isFinite(lufs)?lufs:null,
    truePeakDbTP:Number.isFinite(truePeak)?truePeak:null,level,unexpectedSilence,coverageSha256:sha256(canonical(input.coverage)),
    eventAnchors:input.timings,eventWindows};
  const check=(id:string,method:string,measurement:unknown,evidence:string[]):Check=>
    ({id,required:true,applicable:true,status:'PASS',method,measurement,evidence,reason:'Measured on final MP4'});
  const pending=(id:string,method:string):Check=>({id,required:true,applicable:true,status:'NOT_RUN',method,
    measurement:null,evidence:[],reason:'Requires human review of this exact final MP4'});
  const checks=[check('technical','FFprobe metadata/cadence and full FFmpeg decode',{metadata,cadenceError,fastStart:true},['final-video.mp4']),
    check('picture','All decoded frames compared at 48x86 luma and 96x170 RGB; repeats classified using approved frame mapping and evaluated motion state',picture,['contact-sheet.bmp',...(cutWindow.size?['cut-boundaries.bmp']:[])]),
    check('audio','AAC decoded against approved PCM; aligned RMS and FFmpeg integrated loudness delta; S06 event anchors',audio,['audio-measurements.json']),
    input.typography?check('captions','Pinned Remotion typography, approved text and frame ranges, and caption-aware picture comparison',
      {fingerprint:input.typography.fingerprint,cues:input.typography.overlay.cues.length,captionFrames,worstCaptionLuma,
        sidecarSha256:input.srt?sha256(input.srt):null},['typography-report.json','contact-sheet.bmp']):
    input.srt?check('captions','Approved S06 cue coverage, ranges and SRT',sha256(input.srt),['captions.srt']):
      {id:'captions',required:true,applicable:false,status:'NOT_APPLICABLE' as const,method:'Approved S06 caption applicability',
        measurement:null,evidence:[],reason:'Approved bundle contains no spoken cues or captions'},
    pending('visualReview','Human visual review'),pending('continuousPlayback','Human playback from start to finish'),
    pending('perceptualAvSync','Human listening and picture timing review')];
  return {checks,picture,audio};
}
