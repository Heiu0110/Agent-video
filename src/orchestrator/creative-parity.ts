import {spawnSync} from 'node:child_process';
import {posix,resolve} from 'node:path';
import {canonical} from './runtime.ts';
import {readInput,requireValid,sha256} from '../skills/s01/input.ts';
import {resolvePreviewTool} from '../skills/s04/preview-qa.ts';
import {evaluate} from '../skills/s04/engine.ts';
import {evaluateEdit} from '../skills/s05/engine.ts';
import {cueBounds} from '../typography/layout.ts';
import type {MotionProps} from '../skills/s04/MotionPreview.tsx';
import type {EditMap} from '../skills/s05/engine.ts';
import type {Overlay,TextCue} from '../typography/layout.ts';
import type {nativeCreative} from './native-creative.ts';
import type {loadNativePreview} from './native-preview.ts';

type Package=NonNullable<ReturnType<typeof nativeCreative>>;
type Proof=ReturnType<typeof loadNativePreview>;
export type Picture=MotionProps & {timeline:EditMap;typography?:Overlay};
export type ParityStatus='PASS'|'FAIL'|'BLOCKED'|'NOT_EVALUATED';
const same=(a:unknown,b:unknown)=>canonical(a as never)===canonical(b as never);
const need=(ok:unknown,message:string)=>requireValid(ok,'Creative parity: '+message);
const geometry=(cue:TextCue,overlay:Overlay)=>{
  const {startFrame:_s,endFrame:_e,font,motion,...rest}=cue;
  const style=motion&&{preset:motion.preset,line:motion.line??null,intensity:motion.intensity,
    direction:motion.direction,easing:motion.easing,source:motion.source.split(':')[0]};
  return {...rest,font:overlay.fonts[font]?.sha256??null,style:style??null};
};
const trackStyle=(track:{frame:number;pose:unknown;easing:string}[])=>track.map(({pose,easing})=>({pose,easing}));

export function structuralParity(pkg:Package,preview:Picture,final:Picture,selected:string[]){
  const issues:string[]=[];
  const compare=(ok:unknown,message:string)=>{if(!ok)issues.push(message);};
  compare(same(preview.motion.canvas,final.motion.canvas)&&preview.motion.fpsNumerator===final.motion.fpsNumerator&&
    preview.motion.fpsDenominator===final.motion.fpsDenominator,'Canvas or cadence changed');
  for(const key of selected){
    const a=preview.motion.shots.find(s=>s.key===key),b=final.motion.shots.find(s=>s.key===key);
    if(!a||!b){issues.push('Missing shot '+key);continue;}
    compare(a.sceneRef.key===b.sceneRef.key,'Scene identity changed '+key);
    compare(same(trackStyle(a.camera),trackStyle(b.camera))&&same(a.attachments,b.attachments),'Camera or attachment changed '+key);
    for(const layer of a.layers){
      const current=b.layers.find(l=>l.key===layer.key);
      if(!current){issues.push('Missing layer '+key+'/'+layer.key);continue;}
      const style=(v:typeof layer)=>({asset:v.asset.sha256,variant:v.variant,parent:v.parent,z:v.z,
        pivot:v.pivot,motionPivot:v.motionPivot,placement:v.placement,track:trackStyle(v.track),
        reveal:v.reveal,revealBand:v.revealBand,radial:v.radialReveal??null});
      compare(same(style(layer),style(current)),'Asset, motion or visibility changed '+key+'/'+layer.key);
    }
    compare(a.layers.length===b.layers.length,'Unexpected layer inventory '+key);
  }
  for(const item of pkg.components.filter(c=>selected.includes(c.shot)&&c.owner==='s07')){
    const a=preview.typography?.cues.find(c=>c.id===item.key),b=final.typography?.cues.find(c=>c.id===item.key);
    if(!a||!b){issues.push('Missing typography cue '+item.id);continue;}
    compare(same(geometry(a,preview.typography!),geometry(b,final.typography!)),'Typography or layout changed '+item.id);
  }
  return issues;
}

type Anchor={id:string;preview:number;final:number;cue?:string};
export function parityAnchors(pkg:Package,a:Picture,b:Picture,shots:string[]){
  const anchors:Anchor[]=[];
  for(const shot of shots){
    const clips=a.timeline.clips.filter(c=>c.shotKey===shot),target=b.timeline.clips.filter(c=>c.shotKey===shot);
    need(clips.length===1&&target.length===1,'Ambiguous clip mapping '+shot);
    const [p]=clips,[f]=target;
    anchors.push({id:shot+'/entry',preview:p.timeline.startFrame,final:f.timeline.startFrame},
      {id:shot+'/exit',preview:p.timeline.endFrame-1,final:f.timeline.endFrame-1});
    const left=a.motion.shots.find(s=>s.key===shot)!,right=b.motion.shots.find(s=>s.key===shot)!;
    for(const l of left.layers){
      if(l.track.length<2)continue;
      const r=right.layers.find(v=>v.key===l.key)!;
      for(let i=1;i<l.track.length;i++){
        for(const offset of [-1,0]){
          const x=l.track[i].frame+offset,y=r.track[i].frame+offset;
          if(x<p.source.startFrame||y<f.source.startFrame||x>=p.source.endFrame||y>=f.source.endFrame)continue;
          anchors.push({id:shot+'/'+l.key+'/'+i+'/'+offset,preview:p.timeline.startFrame+x-p.source.startFrame,
            final:f.timeline.startFrame+y-f.source.startFrame});
        }
      }
    }
    const cues=new Set(pkg.components.filter(c=>c.shot===shot&&c.owner==='s07').map(c=>c.key));
    for(const id of cues){
      const x=a.typography!.cues.find(c=>c.id===id)!,y=b.typography!.cues.find(c=>c.id===id)!;
      const begin=x.motion?.startFrame??x.startFrame,end=y.motion?.startFrame??y.startFrame;
      if(begin>p.timeline.startFrame&&end>f.timeline.startFrame)anchors.push({id:id+'/before',preview:begin-1,final:end-1,cue:id});
      anchors.push({id:id+'/reveal',preview:begin,final:end,cue:id},
        {id:id+'/reading-hold',preview:x.endFrame-1,final:y.endFrame-1,cue:id});
    }
  }
  return anchors;
}

const width=96,height=170;
export function compareRegions(a:Buffer,b:Buffer,regions:{id:string;x:number;y:number;w:number;h:number}[]){
  need(a.length===width*height*3&&b.length===a.length,'Decoded frame missing or incomplete');
  return regions.map(({id,x,y,w,h})=>{
    let difference=0,count=0;
    for(let row=y;row<y+h;row++)for(let col=x;col<x+w;col++){
      const at=(row*width+col)*3;
      for(let i=0;i<3;i++){difference+=Math.abs(a[at+i]-b[at+i]);count++;}
    }
    return {id,meanRgbError:difference/count};
  });
}

export function readParityFrames(file:string,frames:readonly number[],fps:number){
  const sorted=[...new Set(frames)].sort((a,b)=>a-b);
  need(Number.isFinite(fps)&&fps>0&&sorted.every(frame=>Number.isSafeInteger(frame)&&frame>=0),'Invalid anchor timebase or frame');
  const decoded=new Map<number,Buffer>();
  if(!sorted.length)return decoded;
  const probe=spawnSync(resolvePreviewTool('ffprobe'),['-v','error','-select_streams','v:0','-show_packets','-show_streams',
    '-show_entries','packet=pts_time:stream=start_time','-of','json',file],{encoding:'utf8',windowsHide:true,timeout:20000,maxBuffer:8*1024*1024});
  let constantCadence=false;
  if(probe.status===0){
    const timing=JSON.parse(probe.stdout) as {streams?:{start_time?:string}[];packets?:{pts_time?:string}[]};
    const start=Number(timing.streams?.[0]?.start_time);
    const pts=(timing.packets??[]).map(p=>Number(p.pts_time)).sort((a,b)=>a-b);
    constantCadence=start===0&&pts.length>sorted[sorted.length-1]&&pts.every((p,i)=>Math.abs(p-i/fps)<.00001);
  }
  // Unproven cadence uses the existing one-frame timestamp seek.
  const frameBytes=width*height*3, windowFrames=constantCadence?300:1;
  for(let offset=0;offset<sorted.length;){
    const first=sorted[offset];
    let end=offset+1;
    while(end<sorted.length&&sorted[end]-first<windowFrames)end++;
    const count=sorted[end-1]-first+1;
    const result=spawnSync(resolvePreviewTool('ffmpeg'),['-v','error','-xerror','-ss',
      (Math.max(0,first-.01)/fps).toFixed(8),'-i',file,'-map','0:v:0','-frames:v',String(count),
      '-vf','scale=96:170:flags=area,format=rgb24','-fps_mode','passthrough',
      '-c:v','rawvideo','-threads','1','-f','image2pipe','-'],
    {windowsHide:true,timeout:120000,maxBuffer:windowFrames*frameBytes+1024*1024});
    need(result.status===0&&result.stdout.length===count*frameBytes,'Cannot decode anchor window starting at '+first);
    for(;offset<end;offset++){
      const frame=sorted[offset], start=(frame-first)*frameBytes;
      decoded.set(frame,Buffer.from(result.stdout.subarray(start,start+frameBytes)));
    }
  }
  return decoded;
}

export function readParityPreview(proof:Proof):Picture{
  const bytes=readInput(resolve('output'),posix.join(posix.dirname(proof.file),'render-props.json'));
  need(sha256(bytes)===proof.receipt.propsSha256,'Preview props digest changed');
  return JSON.parse(bytes.toString('utf8')) as Picture;
}
export function renderedParity(pkg:Package,proof:Proof,preview:Picture,final:Picture,artifactLocator:string,finalSha256:string){
  const selection=proof.receipt.selection as {shots:string[];startFrame:number;endFrame:number};
  const missed=pkg.components.filter(c=>!selection.shots.includes(c.shot)).map(c=>c.id);
  const root=resolve('output'),media=posix.join(posix.dirname(artifactLocator),'final-video.mp4');
  need(sha256(readInput(root,media))===finalSha256,'Production MP4 digest changed');
  const source=posix.join(posix.dirname(proof.file),'preview.mp4');
  need(sha256(readInput(root,source))===proof.receipt.mp4Sha256,'Preview MP4 digest changed');
  const pairs=parityAnchors(pkg,preview,final,selection.shots);
  const fps=preview.motion.fpsNumerator/preview.motion.fpsDenominator;
  const readA=readParityFrames(resolve(root,source),pairs.map(anchor=>anchor.preview-selection.startFrame),fps);
  const readB=readParityFrames(resolve(root,media),pairs.map(anchor=>anchor.final),fps);
  const grid=Array.from({length:16},(_,i)=>({id:'tile-'+i,x:i%4*24,y:Math.floor(i/4)*42,w:24,h:i>=12?44:42}));
  const anchors=pairs.map(anchor=>{
    const region=[...grid];
    const cue=preview.typography?.cues.find(c=>c.id===anchor.cue);
    if(cue){
      const {width:w,height:h}=preview.motion.canvas;
      const box=cueBounds(cue,w,h),x=Math.floor(box.x*width/w),y=Math.floor(box.y*height/h);
      region.push({id:'cue:'+cue.id,x,y,w:Math.ceil((box.x+box.width)*width/w)-x,h:Math.ceil((box.y+box.height)*height/h)-y});
    }
    const state=(picture:Picture,frame:number)=>evaluateEdit(picture.timeline,frame).map(item=>{
      const shot=picture.motion.shots.find(s=>s.key===item.shotKey)!;
      const pose=evaluate(shot,item.frame,[picture.motion.canvas.width/2,picture.motion.canvas.height/2]);
      return {shot:shot.key,opacity:item.opacity,layers:[...pose].map(([key,v])=>({key,visible:v.opacity>.01&&v.reveal>0,
        opacity:Math.round(v.opacity*1000),reveal:Math.round(v.reveal*1000),placement:v.screen.map(n=>Math.round(n*1000))}))};
    });
    const visibleStateMatch=same(state(preview,anchor.preview),state(final,anchor.final));
    const regions=compareRegions(readA.get(anchor.preview-selection.startFrame)!,readB.get(anchor.final)!,region);
    return {...anchor,visibleStateMatch,status:visibleStateMatch&&regions.every(r=>r.meanRgbError<=8)?'PASS':'FAIL',regions};
  });
  const status:ParityStatus=anchors.some(a=>a.status==='FAIL')?'FAIL':missed.length?'NOT_EVALUATED':'PASS';
  return {version:'CREATIVE-PARITY-1.0',status,structural:'PASS',previewReceiptSha256:proof.sha256,finalSha256,
    packageChecksum:pkg.checksum,anchors,missed,regionTolerance:8,
    limitations:{independentPixelVisibility:'NOT_EVALUATED',occlusion:'NOT_EVALUATED',betweenAnchorContinuity:'NOT_EVALUATED',artisticQuality:'NOT_EVALUATED'}};
}
