import type {Component,Placement} from './education.ts';

export const visualModes={
  EDITORIAL:{background:'#13232c',foreground:'#ffffff',accent:'#a9e8fa',radius:12,scale:1.04,treatment:'RAIL'},
  HERO:{background:'#16352e',foreground:'#ffffff',accent:'#b5f4d5',radius:28,scale:1.15,treatment:'PLATE'},
  SPLIT:{background:'#242747',foreground:'#ffffff',accent:'#cdd7ff',radius:16,scale:1,treatment:'DIVIDER'},
  FOCUS:{background:'#32261b',foreground:'#ffffff',accent:'#ffe0a6',radius:24,scale:1.095,treatment:'QUESTION'},
} as const;
export type VisualMode=keyof typeof visualModes;
export const directionFor:Record<Component,{mode:VisualMode;illustration:string;hierarchy:string}> = {
  DIALOGUE_BUBBLE:{mode:'EDITORIAL',illustration:'speaker silhouettes',hierarchy:'speaker then speech'},
  VOCABULARY_CARD:{mode:'HERO',illustration:'concrete referent',hierarchy:'word then pronunciation then meaning'},
  PRONUNCIATION_CARD:{mode:'HERO',illustration:'articulation or stress diagram',hierarchy:'IPA before examples'},
  TRANSLATION_CARD:{mode:'SPLIT',illustration:'shared semantic referent',hierarchy:'source and target paired'},
  GRAMMAR_FORMULA:{mode:'EDITORIAL',illustration:'syntax diagram',hierarchy:'formula above example'},
  CORRECT_INCORRECT:{mode:'SPLIT',illustration:'paired states of one subject',hierarchy:'contrast before explanation'},
  KEYWORD_HIGHLIGHT:{mode:'HERO',illustration:'contextual referent',hierarchy:'keyword first'},
  EXAMPLE_SENTENCE:{mode:'EDITORIAL',illustration:'depicted action',hierarchy:'example before notes'},
  SUMMARY_LIST:{mode:'EDITORIAL',illustration:'selective recap',hierarchy:'main result then supporting points'},
  QUIZ_CARD:{mode:'FOCUS',illustration:'question-specific clue',hierarchy:'question before options'},
  LESSON_PROGRESS:{mode:'EDITORIAL',illustration:'progress cue',hierarchy:'stage with progress indicator'},
  SECTION_TITLE:{mode:'HERO',illustration:'scene-specific establishing subject',hierarchy:'single title and one focal point'},
  OUTRO_CTA:{mode:'FOCUS',illustration:'payoff subject',hierarchy:'action first'},
};

export function layoutFor(kind:Component,anchor:'TOP'|'BOTTOM'):Placement {
  const mode=directionFor[kind].mode;
  const height=mode==='FOCUS'?.24:mode==='HERO'?.21:mode==='SPLIT'?.205:.178;
  const width=mode==='EDITORIAL'?.76:.86;
  return {x:mode==='EDITORIAL'?.07:(1-width)/2,y:anchor==='TOP'?.07:.93-height,width,height};
}

export function pickIllustration(kind:Component,candidates:readonly {id:string;purposes:readonly Component[]}[],prior?:string){
  const relevant=candidates.filter(candidate=>candidate.purposes.includes(kind));
  return relevant.find(candidate=>candidate.id!==prior)?.id??relevant[0]?.id;
}
