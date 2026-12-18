import {list,object,requireValid,sha256,string} from '../skills/s01/input.ts';
import type {Json} from '../orchestrator/runtime.ts';
import {chooseComponent,components,inferComponent} from './education.ts';
import {teachingMotion} from '../skills/s04/educational-motion.ts';
import {directionFor,layoutFor,pickIllustration} from './visual-direction.ts';
import type {Component} from './education.ts';

function suggestions(script:string) {
  return script.split(/\r?\n/u).flatMap((line,index)=>{
    const heading=line.match(/^\s*(?:#+\s+)?([^:：]{1,40})[:：]/u);
    const component=heading?chooseComponent(heading[1]):undefined;
    return component?[{line:index+1,exactText:line,component,status:'SUGGESTED'}]:[];
  });
}

// Structured SPP cues already carry timing and exact display/source text. Plain
// scripts get suggestions only because their labels cannot establish timing or authority.
export function educationalDirection(script:string, metadata:unknown, templates:Record<string,Json>):
  {templates:Record<string,Json>; suggestions:ReturnType<typeof suggestions>; mapped:number}{
  const options=metadata==null?{}:object(metadata,'Captions and on-screen text');
  if(options.education===undefined)return {templates,suggestions:suggestions(script),mapped:0};
  const education=object(options.education,'Educational component plan');
  const task=object(templates.s07??{},'S07 task');
  const typography=object(task.typography,'S07 typography template');
  requireValid(typography.approval===undefined,'Approve the compiled educational direction, not its template');
  const direction=object(typography.direction,'Typography direction template');
  const entries=list(education.entries,'Educational component entries');
  requireValid(entries.length>0,'Educational component entries are required');
  const advanced=education.visualMotion==='R10.6';
  const assets=advanced?list(education.illustrations??[],'Scene illustration candidates').map(value=>{
    const item=object(value,'Illustration candidate');
    const purposes=list(item.purposes,'Illustration purposes');
    requireValid(purposes.every(p=>typeof p==='string'&&Object.hasOwn(components,p)),'Invalid illustration purpose');
    return {id:string(item.id,'Illustration asset ref'),purposes:purposes as Component[]};
  }):[];
  let priorIllustration:string|undefined;
  const cues=entries.map(value=>{
    const entry=object(value,'Education entry');
    const roles=list(entry.lines,'Educational display lines').map(line=>object(line,'Display line').role);
    const component=entry.purpose===undefined?inferComponent(roles):chooseComponent(string(entry.purpose,'Educational purpose'));
    requireValid(component,'Unresolved educational purpose; provide an explicit purpose or structured text roles');
    const excerpt=string(entry.excerpt,'Canonical script excerpt');
    requireValid(excerpt.trim()&&script.includes(excerpt),'Educational excerpt does not occur verbatim in the script');
    const configuration=object(entry.componentOptions??{},'Component options');
    requireValid(configuration.kind===undefined,'Component options cannot override mapped purpose');
    const {purpose:_purpose,excerpt:_excerpt,componentOptions:_options,...cue}=entry;
    const anchor=entry.anchor??components[component].anchor;
    requireValid(anchor==='TOP'||anchor==='BOTTOM','Invalid educational anchor');
    const guidance=directionFor[component],illustration=advanced?pickIllustration(component,assets,priorIllustration):undefined;
    if(illustration)priorIllustration=illustration;
    const visualPlan=advanced?{hierarchy:guidance.hierarchy,illustrationBrief:guidance.illustration,
      ...(illustration?{suggestedAsset:illustration}:{})}:undefined;
    const hasCaption=roles.includes('CAPTION');
    return {...cue,preset:entry.preset??components[component].preset,anchor,
      ...(visualPlan?{visualPlan}:{}),
      ...(advanced&&!hasCaption&&cue.motion===undefined?{motion:{preset:teachingMotion[component]}}:{}),
      component:{...(advanced?{visual:guidance.mode,placement:layoutFor(component,anchor)}:{}),...configuration,kind:component},sourceExcerptSha256:sha256(excerpt)};
  });
  return {templates:{...templates,s07:{...task,typography:{...typography,direction:{...direction,
    cues:[...list(direction.cues,'Typography direction cues'),...cues]}}}},suggestions:suggestions(script),mapped:cues.length};
}
