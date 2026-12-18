export const presets = {
  EDUCATION_VOCABULARY: {size: .068, lines: 4, weight: 700, spacing: .012, align: 'left'},
  EDUCATION_GRAMMAR: {size: .049, lines: 4, weight: 600, spacing: 0, align: 'left'},
  EDUCATION_CONVERSATION: {size: .052, lines: 3, weight: 600, spacing: 0, align: 'left'},
  BILINGUAL_EXPLAINER: {size: .048, lines: 4, weight: 600, spacing: 0, align: 'left'},
  STORY_NARRATION: {size: .054, lines: 3, weight: 500, spacing: 0, align: 'center'},
  NEWS_LOWER_THIRD: {size: .047, lines: 3, weight: 700, spacing: .01, align: 'left'},
  GENERAL_CAPTION: {size: .055, lines: 3, weight: 600, spacing: 0, align: 'center'},
} as const;

export type Preset = keyof typeof presets;
export type Anchor = 'TOP' | 'BOTTOM';
export type Range = {startFrame: number; endFrame: number};
export type Box = {x: number; y: number; width: number; height: number};
export type TextLine = {text: string; language: 'en' | 'en-US' | 'en-GB' | 'vi-VN';
  role: 'CAPTION' | 'WORD' | 'PRONUNCIATION' | 'MEANING' | 'EXAMPLE' | 'EXPLANATION' | typeof educationalRoles[number]};
export type TextCue = Range & {id: string; lines: TextLine[]; anchor: Anchor; preset: Preset;
  font: number; source: string; timing: 'SEGMENT_ALIGNED' | 'ESTIMATED' | 'UNVERIFIED';
  highlight?: {line: number; start: number; end: number}; component?:Card; sourceExcerptSha256?:string; motion?:Motion};
export type Overlay = {cues: TextCue[]; fonts: {sha256: string; data: string}[]};

export const activeAt = (range: Range, frame: number) => frame >= range.startFrame && frame < range.endFrame;
export const intersects = (a: Box, b: Box) => a.x < b.x+b.width && b.x < a.x+a.width &&
  a.y < b.y+b.height && b.y < a.y+a.height;
export const overlaps = (a: Range, b: Range) => a.startFrame < b.endFrame && b.startFrame < a.endFrame;

export function lane(anchor: Anchor, width: number, height: number): Box {
  const inset = Math.ceil(Math.min(width,height)*.06);
  const h = Math.floor(height*.26);
  return {x: inset, y: anchor === 'TOP' ? inset : height-inset-h, width: width-2*inset, height: h};
}

export function cueBounds(cue:Pick<TextCue,'anchor'|'component'>,width:number,height:number){
  return cardBounds(cue.component,lane(cue.anchor,width,height),width,height);
}

export function typographyMetrics(preset: Preset, width: number, height: number) {
  const style = presets[preset];
  const base = Math.min(width,height);
  const size = Math.round(base*style.size);
  return {...style, size, spacing: style.spacing*size, lineHeight: Math.ceil(size*1.23), padding: Math.ceil(base*.025)};
}

export function wrapText(text: string, maxWidth: number, measure: (text: string) => number) {
  return text.split('\n').flatMap(paragraph => {
    const lines: string[] = [];
    let current = '';
    for (const word of paragraph.split(/ +/u)) {
      if (measure(word)>maxWidth) throw new Error('Typography overflow: word exceeds measured line width');
      const candidate = current ? current+' '+word : word;
      if (measure(candidate)>maxWidth) {
        lines.push(current);
        current = word;
      } else current = candidate;
    }
    return [...lines,current];
  });
}
import {cardBounds} from './education.ts';
import type {Card,educationalRoles} from './education.ts';
import type {Motion} from '../skills/s04/educational-motion.ts';
