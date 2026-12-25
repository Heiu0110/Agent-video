import {canonical} from '../orchestrator/runtime.ts';
import {list, object, requireValid, sha256, string} from '../skills/s01/input.ts';
import {resolveMotion} from './motion-input.ts';
import type {MotionContext} from './motion-input.ts';
import {visualModes} from './visual-direction.ts';
import type {VisualMode} from './visual-direction.ts';
import {pin} from '../skills/s06/input.ts';
import {glyphCoverage} from './font.ts';
import {cueBounds, intersects, overlaps, presets} from './layout.ts';
import type {Anchor, Overlay, Preset, Range, TextCue, TextLine} from './layout.ts';
import {components,contrast,defaultDesign,educationalRoles} from './education.ts';
import type {Card,Component,Placement} from './education.ts';

type Context = MotionContext & {root: string; frames: number; width: number; height: number;
  pictureSha256: string; audioFingerprint: unknown};

export function resolveTypography(request: unknown, ctx: Context) {
  if (request === undefined) return undefined;
  const entry=object(request,'Typography request'), direction=object(entry.direction,'Typography direction');
  const approval=object(entry.approval,'Typography approval');
  const captionDelivery=direction.captionDelivery??'BURN_IN';
  requireValid(captionDelivery==='BURN_IN'||captionDelivery==='SIDECAR','Unsupported caption delivery');
  const fingerprint=sha256(canonical(direction));
  requireValid(direction.version==='TYPOGRAPHY-1.0' && approval.fingerprint===fingerprint &&
    string(approval.reviewer,'Typography reviewer').trim() && direction.pictureSha256===ctx.pictureSha256 &&
    direction.audioFingerprint===ctx.audioFingerprint,'Typography approval or dependency pin mismatch');
  const fontInputs=list(direction.fonts,'Pinned typography fonts');
  const designSystem=object(direction.designSystem??{},'Educational design system');
  const theme=(value:unknown,visual?:VisualMode)=>{
    const v=object(value??{},'Component design');
    const merged={...defaultDesign,...(visual?visualModes[visual]:{}),...designSystem,...v};
    const {background,foreground,accent,scale,radius}=merged as Record<string,unknown>;
    requireValid(typeof background==='string' && typeof foreground==='string' &&
      /^#[a-f\d]{6}$/iu.test(background) && /^#[a-f\d]{6}$/iu.test(foreground) &&
      (accent===undefined || typeof accent==='string' && /^#[a-f\d]{6}$/iu.test(accent)) &&
      typeof scale==='number' && scale>=.85 && scale<=1.2 && typeof radius==='number' && radius>=0 && radius<=40,
    'Invalid typography design tokens');
    const ratio=(color:string)=>Math.max(contrast(color,background),contrast(background,color));
    requireValid(ratio(foreground)>=4.5 && (accent===undefined||ratio(accent)>=4.5),'Component palette fails contrast policy');
    return {background,foreground,scale,radius,...(accent===undefined?{}:{accent})};
  };
  const card=(value:unknown,lines:TextLine[]):Card|undefined=>{
    if(value===undefined)return undefined;
    const component=object(value,'Educational component');
    const kind=string(component.kind,'Component kind') as Component;
    requireValid(Object.hasOwn(components,kind),'Unknown educational component');
    const config=components[kind];
    requireValid(component.open===undefined||typeof component.open==='boolean','Invalid typography panel mode');
    const visual=component.visual;
    requireValid(visual===undefined||typeof visual==='string'&&Object.hasOwn(visualModes,visual),'Unknown visual direction');
    requireValid(lines.length>=config.min&&lines.length<=config.max,'Wrong line count for '+kind);
    if(kind==='PRONUNCIATION_CARD')requireValid(lines.some(l=>l.role==='PRONUNCIATION'),'Pronunciation card needs a supplied IPA line');
    if(kind==='CORRECT_INCORRECT')requireValid(lines[0].role==='CORRECT'&&lines[1].role==='INCORRECT','Comparison needs ordered correct and incorrect examples');
    if(kind==='QUIZ_CARD')requireValid(lines.slice(1).every(l=>l.role==='OPTION'),'Quiz needs supplied answer options');
    const answerLine=component.answerLine;
    requireValid(answerLine===undefined||kind==='QUIZ_CARD'&&typeof answerLine==='number'&&Number.isInteger(answerLine)&&
      answerLine>0&&answerLine<lines.length,'Quiz reveal must target an exact authored option');
    const progress=component.progress;
    requireValid(kind==='LESSON_PROGRESS'?typeof progress==='number'&&progress>=0&&progress<=1:progress===undefined,'Invalid lesson progress configuration');
    let placement:Placement|undefined;
    if(component.placement!==undefined){
      const {x,y,width,height}=object(component.placement,'Normalized placement');
      requireValid(typeof x==='number'&&typeof y==='number'&&typeof width==='number'&&typeof height==='number'&&
        x>=0&&y>=0&&width>0&&height>0&&x+width<=1&&y+height<=1,'Invalid normalized placement');
      placement={x,y,width,height};
    }
    return {kind,design:theme(component.design,visual as VisualMode|undefined),...(component.open===true?{open:true as const}:{}),...(visual?{visual:visual as VisualMode}:{}),
      ...(placement?{placement}:{}),...(typeof progress==='number'?{progress}:{}),...(typeof answerLine==='number'?{answerLine}:{})};
  };
  requireValid(fontInputs.length>0 && fontInputs.length<=4,'Specify one to four pinned TrueType fonts');
  const fonts=fontInputs.map(value => {
    const asset=object(value,'Font entry');
    const license=string(asset.license,'Font license or local-use entitlement');
    requireValid(license.trim() && string(asset.source,'Font source').trim(),'Font provenance required');
    const {bytes,sha256}=pin(ctx.root,asset,'Typography font');
    requireValid(bytes.length<=4*1024*1024,'Typography font exceeds 4 MiB');
    return {sha256,data:bytes.toString('base64'),covers:glyphCoverage(bytes)};
  });
  const range = (startFrame: unknown,endFrame: unknown): Range => {
    requireValid(typeof startFrame==='number' && typeof endFrame==='number' && Number.isInteger(startFrame) &&
      Number.isInteger(endFrame) && startFrame>=0 && startFrame<endFrame && endFrame<=ctx.frames,'Invalid typography cue range');
    return {startFrame,endFrame};
  };
  const protectedZones=list(direction.protectedZones,'Reviewed key-visual bounds').map(value => {
    const r=object(value,'Protected zone');
    const {x,y,width,height}=r;
    requireValid(typeof x==='number' && typeof y==='number' && typeof width==='number' && typeof height==='number' &&
      x>=0 && y>=0 && width>0 && height>0 && x+width<=ctx.width && y+height<=ctx.height,'Invalid protected visual bounds');
    return {...range(r.startFrame,r.endFrame),x,y,width,height};
  });
  const line=(value:unknown):TextLine => {
    const row=object(value,'Typography line'), text=string(row.text,'Exact text');
    const language=row.language, role=row.role;
    requireValid(text.trim()===text && text.length>0 && text.length<=400 && !/[\u0000-\u0009\u000b-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/u.test(text) &&
      !/\n(?: *\n| )| \n| {2}/u.test(text),'Invalid visible text');
    requireValid(language==='en'||language==='en-US'||language==='en-GB'||language==='vi-VN','Unsupported text language');
    requireValid(role==='CAPTION'||role==='WORD'||role==='PRONUNCIATION'||role==='MEANING'||role==='EXAMPLE'||role==='EXPLANATION'||
      educationalRoles.some(r=>r===role),'Invalid role');
    return {text:text.normalize('NFC'),language,role:role as TextLine['role']};
  };
  const ids=new Set<string>(), spoken=new Set<string>();
  const cues=list(direction.cues,'Typography cues').map((value):TextCue => {
    const row=object(value,'Text cue'), id=string(row.id,'Cue ID');
    requireValid(!ids.has(id),'Duplicate typography cue ID: '+id);
    ids.add(id);
    const preset=row.preset, anchor=row.anchor;
    requireValid(typeof preset==='string' && Object.hasOwn(presets,preset) && (anchor==='TOP'||anchor==='BOTTOM'),'Invalid preset or anchor');
    const lines=list(row.lines,'Typography lines').map(line);
    const component=card(row.component,lines);
    requireValid(lines.length>0 && lines.length<=(component?5:4),'Invalid typography line count');
    const bounds=range(row.startFrame,row.endFrame), caption=lines.find(item=>item.role==='CAPTION');
    if(caption){
      const found=ctx.captions.find(c=>c.segmentId===row.segmentId && c.segmentRevision===row.segmentRevision);
      requireValid(found && !spoken.has(found.segmentId) && lines.filter(item=>item.role==='CAPTION').length===1 &&
        found.startFrame===bounds.startFrame && found.endFrame===bounds.endFrame &&
        found.text.normalize('NFC')===caption.text,'Cue does not match exact approved S06 caption, revision and range');
      spoken.add(found.segmentId);
      requireValid(row.timing==='SEGMENT_ALIGNED','Spoken caption requires segment alignment');
    }else{
      requireValid(row.timing==='ESTIMATED'||row.timing==='UNVERIFIED','Educational text needs authored timing');
    }
    const source=string(row.source,'Text source provenance');
    requireValid(source.trim() && (!lines.some(l=>l.role==='PRONUNCIATION') ||
      (typeof row.pronunciationSource==='string' && row.pronunciationSource.trim().length>0 &&
       lines.some(l=>l.language==='en-US'||l.language==='en-GB'))),'Document pronunciation provenance and approved accent');
    requireValid(row.wordAlignment===undefined,'Verified word-level highlighting is not implemented');
    const highlight=row.highlight===undefined?undefined:Number(row.highlight);
    requireValid(highlight===undefined || (typeof row.highlight==='number' && Number.isInteger(highlight) &&
      highlight>=0 && highlight<lines.length),'Invalid static line highlight');
    const font=fonts.findIndex(f=>lines.every(l=>f.covers(l.text)));
    requireValid(font>=0,'Missing glyphs in every approved font for cue '+id);
    const sourceExcerptSha256=row.sourceExcerptSha256;
    requireValid(sourceExcerptSha256===undefined||typeof sourceExcerptSha256==='string'&&/^[a-f0-9]{64}$/u.test(sourceExcerptSha256),
      'Invalid educational excerpt pin');
    const motion=resolveMotion(row.motion,bounds,lines,ctx,direction);
    requireValid(component?.answerLine===undefined||motion&&motion.line===component.answerLine&&
      (motion.preset==='KEYWORD'||motion.preset==='FEEDBACK')&&
      (motion.source.startsWith('EDUCATIONAL_REVEAL:')||motion.source.startsWith('VOICE_END:')),
      'Quiz answer highlight needs an explicit approved reveal event');
    return {...bounds,...(motion?{motion}:{}),id,lines,anchor:anchor as Anchor,preset:preset as Preset,font,source,timing:row.timing as TextCue['timing'],
      ...(component?{component}:{}),...(sourceExcerptSha256?{sourceExcerptSha256}:{}),
      ...(highlight===undefined?{}:{highlight:{line:highlight,start:0,end:lines[highlight].text.length}})};
  });
  requireValid(cues.length>0 && spoken.size===(captionDelivery==='BURN_IN'?ctx.captions.length:0),
    'Burn-in must cover every approved caption; SIDECAR keeps captions out of the overlay');
  const rects=cues.map(cue=>cueBounds(cue,ctx.width,ctx.height));
  const inset=Math.ceil(Math.min(ctx.width,ctx.height)*.06);
  for (const [index,cue] of cues.entries()) {
    const rect=rects[index];
    requireValid(rect.x>=inset&&rect.y>=inset&&rect.x+rect.width<=ctx.width-inset&&rect.y+rect.height<=ctx.height-inset&&
      rect.width>0&&rect.height>0,'Component outside typography safe area: '+cue.id);
    requireValid(!protectedZones.some(other=>overlaps(cue,other)&&intersects(rect,other)),'Typography covers a protected visual: '+cue.id);
    requireValid(!cues.slice(index+1).some((other,i)=>overlaps(cue,other)&&intersects(rect,rects[index+1+i])),
      'Typography cue collision: '+cue.id);
  }
  const overlay:Overlay={cues,fonts:fonts.map(({sha256,data})=>({sha256,data}))};
  return {overlay,fingerprint,reviewer:approval.reviewer,protectedZones,captionDelivery,
    fontPins:fontInputs.map((f,index)=>({...object(f,'Font provenance'),sha256:fonts[index].sha256}))};
}
