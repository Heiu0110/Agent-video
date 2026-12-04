import {randomUUID} from 'node:crypto';
import {canonical} from '../../orchestrator/runtime.ts';
import type {Json, Step} from '../../orchestrator/runtime.ts';
import {list, object, requireValid, sha256, string} from '../s01/input.ts';
import {digestPattern, equal, revisionValid, uuidPattern} from './input.ts';
import type {loadStoryboardRequest} from './input.ts';
import {normalizePlan} from './plan.ts';

type Input = ReturnType<typeof loadStoryboardRequest>;
type Document = Record<string, Json>;
const version = 's02-v1';
const policy = 's02-human-review-v1';

export function reviewPreview(input: Input) {
  const storyboard = normalizePlan(input.plan, input.script);
  const content = {policy, scriptRef: input.scriptRef, storyboard};
  return {fingerprint: sha256(canonical(content)), content};
}

function withoutIdentity(item: Document) {
  const {id: _id, revision: _revision, ...payload} = item;
  return payload;
}

function previousIdentity(old: Document | undefined, currentScript: Json) {
  const scenes = new Map<string, Document>();
  const shots = new Map<string, Document>();
  const ids = new Set<string>();
  if (!old) return {old, scenes, shots, ids};
  requireValid(old.kind === 'Storyboard' && old.schemaVersion === 1 && typeof old.id === 'string' &&
    uuidPattern.test(old.id) && revisionValid(old.revision), 'Previous storyboard schema or identity is invalid');
  ids.add(old.id);
  const scriptRef = object(old.scriptRef, 'Previous script ref');
  const current = object(currentScript, 'Current script ref');
  requireValid(scriptRef.id === current.id && revisionValid(scriptRef.revision) && revisionValid(current.revision) &&
    scriptRef.revision <= current.revision &&
    (scriptRef.revision !== current.revision || equal(scriptRef, current)),
  'Previous storyboard belongs to a different or newer Script revision');
  const provenance = object(old.provenance, 'Previous storyboard provenance');
  requireValid(provenance.mode === 'EXECUTION' && provenance.skillId === 'S02' &&
    provenance.skillVersion === version && typeof provenance.runId === 'string' &&
    typeof provenance.createdAt === 'string' && Number.isFinite(Date.parse(provenance.createdAt)),
  'Previous storyboard provenance is invalid');
  if (old.revision === 1) {
    requireValid(provenance.previous === null, 'First storyboard revision must have previous: null');
  } else {
    const parent = object(provenance.previous, 'Previous storyboard revision reference');
    requireValid(parent.id === old.id && parent.revision === old.revision - 1 &&
      typeof parent.sha256 === 'string' && digestPattern.test(parent.sha256),
    'Invalid previous storyboard revision reference');
  }
  const add = (record: Document, map: Map<string, Document>) => {
    const key = string(record.key, 'Previous key');
    const id = string(record.id, 'Previous ID');
    requireValid(uuidPattern.test(id) && !ids.has(id) && !map.has(key) && revisionValid(record.revision) &&
      record.revision <= (old.revision as number), 'Invalid or duplicate previous identity');
    ids.add(id);
    map.set(key, record);
  };
  const body = object(old.storyboard, 'Previous storyboard body');
  const priorScenes = list(body.scenes, 'Previous scenes').map((value, i) => {
    const scene = object(value, 'Previous scene');
    requireValid(scene.order === i + 1, 'Previous scene order mismatch');
    add(scene, scenes);
    const children = list(scene.shots, 'Previous shots').map((value, j) => {
      const shot = object(value, 'Previous shot');
      requireValid(shot.sceneKey === scene.key && shot.order === j + 1, 'Previous shot ownership or order mismatch');
      add(shot, shots);
      return withoutIdentity(shot);
    });
    return {...withoutIdentity(scene), shots: children};
  });
  const fingerprint = sha256(canonical({policy, scriptRef, storyboard: {...body, scenes: priorScenes}}));
  requireValid(object(old.validation, 'Previous validation').reviewFingerprint === fingerprint, 'Previous storyboard review checksum mismatch');
  return {old, scenes, shots, ids, fingerprint};
}

export function validateStoryboardHandoff(board: Document): string {
  const {fingerprint} = previousIdentity(board, board.scriptRef);
  const validation = object(board.validation, 'Storyboard validation');
  const approval = object(board.approval, 'Storyboard approval');
  string(approval.reviewer, 'Storyboard reviewer');
  requireValid(fingerprint && approval.fingerprint === fingerprint && validation.technical === 'PASS' &&
    validation.quality === 'REVIEW_RECORDED' && equal(validation.handoff, {ready: true, reason: null}) &&
    list(object(board.storyboard, 'Storyboard body').issues, 'Storyboard issues').every((issue) =>
      object(issue, 'Storyboard issue').disposition === 'DEFERRED'), 'Storyboard is not approved for handoff');
  return fingerprint;
}

function build(input: Input, runId: string, createdAt: string, allocate: () => string) {
  const preview = reviewPreview(input);
  const {scriptRef, storyboard} = preview.content;
  const approval = input.approval === null ? null : (() => {
    const data = object(input.approval, 'Storyboard approval');
    requireValid(data.fingerprint === preview.fingerprint, 'Storyboard approval fingerprint mismatch');
    return {reviewer: string(data.reviewer, 'Reviewer'), fingerprint: preview.fingerprint};
  })();
  const blocking = storyboard.issues.some((issue) => issue.disposition === 'BLOCKING');
  const validation = {technical: 'PASS', quality: blocking ? 'NEEDS_REVIEW' : approval ? 'REVIEW_RECORDED' : 'PENDING_REVIEW',
    reviewFingerprint: preview.fingerprint, handoff: {ready: !!approval && !blocking,
      reason: blocking ? 'BLOCKING_ISSUES' : approval ? null : 'REVIEW_REQUIRED'}};
  const prior = previousIdentity(input.previous?.document, input.scriptRef);
  const fresh = () => {
    const id = allocate();
    requireValid(uuidPattern.test(id) && !prior.ids.has(id), 'Invalid or duplicate Storyboard ID');
    prior.ids.add(id);
    return id;
  };
  const id = prior.old ? prior.old.id as string : fresh();
  const identify = (body: Document, old: Document | undefined) => {
    const revision = old ? (old.revision as number) + Number(!equal(withoutIdentity(old), body)) : 1;
    requireValid(revisionValid(revision), 'Scene or shot revision overflow');
    return {...body, id: old ? old.id : fresh(), revision};
  };
  const scenes = storyboard.scenes.map((scene) => {
    const shots = scene.shots.map((shot) => identify(shot, prior.shots.get(shot.key)));
    return identify({...scene, shots}, prior.scenes.get(scene.key));
  });
  const data = {scriptRef, storyboard: {...storyboard, scenes}, approval, validation};
  if (prior.old && Object.entries(data).every(([key, value]) => prior.old?.[key] !== undefined &&
    equal(prior.old[key], value))) return prior.old;
  const revision = prior.old ? (prior.old.revision as number) + 1 : 1;
  requireValid(revisionValid(revision), 'Storyboard revision overflow');
  return {kind: 'Storyboard', schemaVersion: 1, id, revision,
    provenance: {mode: 'EXECUTION', skillId: 'S02', skillVersion: version, runId, createdAt,
      previous: prior.old ? {id, revision: prior.old.revision, sha256: input.previous!.sha256} : null}, ...data};
}

export function createS02(input: Input, runId: string): Step {
  const snapshot = structuredClone(input);
  return {key: 'S02', skillId: 'S02', kind: 'Storyboard', version, mode: 'EXECUTION',
    schemaVersions: [1], dependencies: [], retrySafe: true, input: {...snapshot, runId},
    execute() {
      const data = build(snapshot, runId, new Date().toISOString(), randomUUID);
      return {kind: 'Storyboard', schemaVersion: 1, id: data.id as string, revision: data.revision as number,
        provenance: {mode: 'EXECUTION', inputs: {}}, data};
    },
    validate(artifact) {
      const data = object(artifact.data, 'Storyboard');
      const prior = previousIdentity(snapshot.previous?.document, snapshot.scriptRef);
      const ids: string[] = prior.old ? [] : [artifact.id];
      for (const value of list(object(data.storyboard, 'Storyboard body').scenes, 'Scenes')) {
        const scene = object(value, 'Scene');
        for (const value of list(scene.shots, 'Shots')) {
          const shot = object(value, 'Shot');
          if (!prior.shots.has(string(shot.key, 'Shot key'))) ids.push(string(shot.id, 'Shot ID'));
        }
        if (!prior.scenes.has(string(scene.key, 'Scene key'))) ids.push(string(scene.id, 'Scene ID'));
      }
      const timestamp = string(object(data.provenance, 'Provenance').createdAt, 'Timestamp');
      requireValid(Number.isFinite(Date.parse(timestamp)) && new Date(timestamp).toISOString() === timestamp, 'Invalid timestamp');
      const expected = build(snapshot, runId, timestamp, () => string(ids.shift(), 'Allocated ID'));
      requireValid(ids.length === 0 && equal(expected, data) && artifact.id === data.id &&
        artifact.revision === data.revision && artifact.schemaVersion === data.schemaVersion &&
        digestPattern.test(object(data.validation, 'Validation').reviewFingerprint as string), 'Invalid Storyboard output');
    },
  };
}
