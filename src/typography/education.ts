import type {Anchor, Box, Preset} from './layout.ts';
import type {VisualMode} from './visual-direction.ts';
export const components = {
  DIALOGUE_BUBBLE: {preset:'EDUCATION_CONVERSATION',anchor:'BOTTOM',accent:'#a2e7f1',min:1,max:3,shape:'bubble'},
  VOCABULARY_CARD: {preset:'EDUCATION_VOCABULARY',anchor:'TOP',accent:'#9ee9dc',min:1,max:4,shape:'rule'},
  PRONUNCIATION_CARD: {preset:'EDUCATION_VOCABULARY',anchor:'TOP',accent:'#ffce99',min:1,max:3,shape:'rule'},
  TRANSLATION_CARD: {preset:'BILINGUAL_EXPLAINER',anchor:'TOP',accent:'#b6c9ff',min:2,max:4,shape:'rule'},
  GRAMMAR_FORMULA: {preset:'EDUCATION_GRAMMAR',anchor:'TOP',accent:'#ffce99',min:1,max:4,shape:'rule'},
  CORRECT_INCORRECT: {preset:'EDUCATION_GRAMMAR',anchor:'TOP',accent:'#a6ecd7',min:2,max:2,shape:'comparison'},
  KEYWORD_HIGHLIGHT: {preset:'EDUCATION_VOCABULARY',anchor:'TOP',accent:'#fed282',min:1,max:2,shape:'rule'},
  EXAMPLE_SENTENCE: {preset:'EDUCATION_CONVERSATION',anchor:'TOP',accent:'#b6c9ff',min:1,max:3,shape:'rule'},
  SUMMARY_LIST: {preset:'BILINGUAL_EXPLAINER',anchor:'TOP',accent:'#9ee9dc',min:1,max:5,shape:'list'},
  QUIZ_CARD: {preset:'EDUCATION_GRAMMAR',anchor:'TOP',accent:'#ffce99',min:2,max:5,shape:'list'},
  LESSON_PROGRESS: {preset:'GENERAL_CAPTION',anchor:'TOP',accent:'#9ee9dc',min:1,max:1,shape:'progress'},
  SECTION_TITLE: {preset:'EDUCATION_VOCABULARY',anchor:'TOP',accent:'#9ee9dc',min:1,max:3,shape:'rule'},
  OUTRO_CTA: {preset:'STORY_NARRATION',anchor:'BOTTOM',accent:'#b6c9ff',min:1,max:3,shape:'rule'},
} as const satisfies Record<string,{preset:Preset;anchor:Anchor;accent:string;min:number;max:number;shape:string}>;
export type Component = keyof typeof components;
export type Design = {background:string; foreground:string; accent?:string; scale:number; radius:number};
export const defaultDesign:Design={background:'#152438',foreground:'#ffffff',scale:1,radius:18};
export type Placement={x:number;y:number;width:number;height:number};
export type Card = {kind:Component; design:Design; placement?:Placement; open?:true; progress?:number; visual?:VisualMode; answerLine?:number};
export const educationalRoles=['HEADLINE','BODY','SPEAKER','FORMULA','CORRECT','INCORRECT','OPTION'] as const;
export function luminance(color:string) {
  const rgb=[1,3,5].map(i=>parseInt(color.slice(i,i+2),16)/255);
  const [r,g,b]=rgb.map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4);
  return .2126*r+.7152*g+.0722*b;
}
export function contrast(light:string,dark:string) {
  return (luminance(light)+.05)/(luminance(dark)+.05);
}
export function cardBounds(card:Card | undefined, fallback:Box,width:number,height:number):Box {
  const p=card?.placement;
  if(!p)return fallback;
  const x=Math.ceil(p.x*width), y=Math.ceil(p.y*height);
  return {x,y,width:Math.floor((p.x+p.width)*width)-x,height:Math.floor((p.y+p.height)*height)-y};
}
const labels:ReadonlyArray<[Component,RegExp]>=[
  ['DIALOGUE_BUBBLE',/^(dialogue|conversation|hội thoại|speaker|người nói)$/iu],
  ['VOCABULARY_CARD',/^(vocabulary|word|từ vựng|từ mới)$/iu],
  ['PRONUNCIATION_CARD',/^(pronunciation|ipa|phiên âm|phát âm)$/iu],
  ['TRANSLATION_CARD',/^(translation|dịch|bản dịch)$/iu],
  ['GRAMMAR_FORMULA',/^(grammar|formula|structure|ngữ pháp|cấu trúc)$/iu],
  ['CORRECT_INCORRECT',/^(correct|incorrect|comparison|đúng|sai|so sánh)$/iu],
  ['KEYWORD_HIGHLIGHT',/^(keyword|từ khóa)$/iu],
  ['EXAMPLE_SENTENCE',/^(example|ví dụ)$/iu],
  ['SUMMARY_LIST',/^(summary|tóm tắt|tổng kết)$/iu],
  ['QUIZ_CARD',/^(quiz|practice|luyện tập|bài tập)$/iu],
  ['LESSON_PROGRESS',/^(progress|tiến độ)$/iu],
  ['SECTION_TITLE',/^(section|title|tiêu đề)$/iu],
  ['OUTRO_CTA',/^(outro|cta|kết bài)$/iu],
];
export function chooseComponent(purpose:string):Component|undefined {
  const value=purpose.trim().normalize('NFC');
  if(Object.hasOwn(components,value))return value as Component;
  return labels.find(([,pattern])=>pattern.test(value))?.[0];
}

export function inferComponent(roles:readonly unknown[]):Component|undefined {
  if(roles.includes('CORRECT')&&roles.includes('INCORRECT'))return 'CORRECT_INCORRECT';
  if(roles.includes('OPTION'))return 'QUIZ_CARD';
  if(roles.includes('FORMULA'))return 'GRAMMAR_FORMULA';
  if(roles.includes('PRONUNCIATION'))return 'PRONUNCIATION_CARD';
  if(roles.includes('SPEAKER'))return 'DIALOGUE_BUBBLE';
  if(roles.includes('WORD'))return 'VOCABULARY_CARD';
  if(roles.includes('EXAMPLE'))return 'EXAMPLE_SENTENCE';
  if(roles.includes('MEANING')||roles.includes('EXPLANATION'))return 'TRANSLATION_CARD';
  if(roles.length===1&&roles[0]==='HEADLINE')return 'SECTION_TITLE';
  return undefined;
}
