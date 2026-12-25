import {adaptScript} from './production-input.ts';
import {object, requireValid} from '../skills/s01/input.ts';
import {canonical} from './runtime.ts';
import type {Json} from './runtime.ts';

export const productionTasks = {
  s01: {skill: 'S01', kind: 'Script', file: 'script.json', deps: {}, gate: 'Semantic approval'},
  s02: {skill: 'S02', kind: 'Storyboard', file: 'storyboard.json', deps: {script: 's01'}, gate: 'Storyboard approval'},
  s03: {skill: 'S03', kind: 'AssetManifest', file: 'asset-manifest.json', deps: {storyboard: 's02'}, gate: 'Visual approval'},
  s04: {skill: 'S04', kind: 'MotionSpec', file: 'motion-spec.json', deps: {storyboard: 's02', assets: 's03'}, gate: 'Motion approval'},
  's05-draft': {skill: 'S05', kind: 'EditTimeline', file: 'edit-timeline.json', deps: {motion: 's04'}, gate: 'Editorial approval'},
  's06-provisional': {skill: 'S06', kind: 'AudioCaptionBundle', file: 'audio-caption-bundle.json',
    deps: {script: 's01', storyboard: 's02', motion: 's04', timeline: 's05-draft'}, gate: 'Provisional audio approval'},
  's05-freeze': {skill: 'S05', kind: 'EditTimeline', file: 'edit-timeline.json',
    deps: {motion: 's04', previous: 's05-draft'}, gate: 'FROZEN timeline with applicable alignment'},
  's06-final': {skill: 'S06', kind: 'AudioCaptionBundle', file: 'audio-caption-bundle.json',
    deps: {script: 's01', storyboard: 's02', motion: 's04', timeline: 's05-freeze'}, gate: 'FINAL audio approval'},
  s07: {skill: 'S07', kind: 'RenderArtifact', file: 'render-artifact.json', deps: {audio: 's06-final'}, gate: 'Human playback review'},
} as const;

export type TaskId = keyof typeof productionTasks;
export type Brief = ReturnType<typeof adaptScript>;
export const taskIds = Object.keys(productionTasks) as TaskId[];
export const dependencies = (id: TaskId): TaskId[] => id === 's05-freeze'
  ? [...Object.values(productionTasks[id].deps), 's06-provisional']
  : id === 's06-final' ? [...Object.values(productionTasks[id].deps), 's06-provisional']
  : Object.values(productionTasks[id].deps);

export function requestFor(id: TaskId, draft: Json, brief: Brief, pins: Partial<Record<TaskId, Json>>) {
  const r = {...object(draft, 'Authored task request')};
  for (const [field, dependency] of Object.entries(productionTasks[id].deps)) {
    const pin = pins[dependency as TaskId];
    requireValid(pin, 'Missing verified upstream task: ' + dependency);
    requireValid(r[field] === undefined || canonical(r[field]) === canonical(pin), 'Conflicting upstream pin: ' + field);
    r[field] = pin;
  }
  if (id === 's01') {
    const handoff=object(brief.metadata.productionHandoff??{},'Production handoff');
    const source={key:'canonical',text:brief.script,
      ...(handoff.segmentBoundaries===undefined?{}:{segmentBoundaries:handoff.segmentBoundaries})};
    requireValid(r.sources === undefined || canonical(r.sources) === canonical([source]),
      'S01 sources must match the canonical script');
    r.sources = [source];
    r.requireSemanticReview = true;
  }
  if (id === 's05-draft' || id === 's05-freeze') {
    const state = id === 's05-draft' ? 'DRAFT' : 'FROZEN';
    const edit = object(r.edit, 'Edit plan');
    requireValid(edit.state === undefined || edit.state === state, 'Wrong EditTimeline state');
    r.edit = {...edit, state};
  }
  if (id === 's06-provisional' || id === 's06-final') {
    const state = id === 's06-provisional' ? 'PROVISIONAL' : 'FINAL';
    requireValid(r.state === undefined || r.state === state, 'Wrong AudioCaptionBundle request state');
    r.state = state;
  }
  if (id === 's07') requireValid(r.humanReview === undefined, 'Coordinator stops at S07 candidate; use the native review contract');
  return r;
}

export function handoff(id: TaskId, document: Record<string, Json>) {
  if (id === 's07') {
    return document.stage === 'REVIEW_CANDIDATE' && document.productionReady === false &&
      object(document.receipt, 'S07 receipt').technical === 'PASS';
  }
  const v = object(document.validation, 'Task validation'), h = object(v.handoff, 'Task handoff');
  if (v.technical !== 'PASS') return false;
  if (id === 's05-draft') return document.state === 'DRAFT' && v.editorial === 'REVIEW_RECORDED' &&
    h.provisionalAlignmentReady === true;
  if (id === 's06-provisional') return document.state === 'PROVISIONAL' && v.audioReview === 'REVIEW_RECORDED' &&
    h.provisionalAlignmentReady === true;
  if (id === 's05-freeze' && document.state !== 'FROZEN') return false;
  if (id === 's06-final' && (document.state !== 'FINAL' || v.audioReview !== 'REVIEW_RECORDED')) return false;
  return h.ready === true;
}

export type Delegation = {
  taskId: string; role: string; objective: string; inputReferences: string[]; dependencyPins: Json[];
  context: string; allowedFileScope: string[]; expectedOutput: string; acceptanceCriteria: string[]; retryBudget: number;
};
