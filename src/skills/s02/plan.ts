import type {Json} from '../../orchestrator/runtime.ts';
import {list, object, requireValid, string} from '../s01/input.ts';
import {revisionValid, uuidPattern} from './input.ts';

type Document = Record<string, Json>;
const addUnique = (keys: Set<string>, key: string, label: string) => {
  requireValid(!keys.has(key), 'Duplicate ' + label + ': ' + key);
  keys.add(key);
};
const metadata = /^(?:\[|\]|Thời gian|Hình ảnh & chuyển động|Âm thanh|(?:\|[\s|:\-]+\|))$/iu;
const skillOwners = new Set(['S01', 'S02', 'S03', 'S04', 'S05', 'S06', 'S07']);
// R00.3 hands Storyboard output directly to S03–S06.
const storyboardConsumers = new Set(['S03', 'S04', 'S05', 'S06']);

export function sourceInterval(text: string) {
  const match = /^\s*(\d+(?:\.\d+)?)\s*[–—-]\s*(\d+(?:\.\d+)?)\s*(giây|seconds?|s|ms)\s*$/iu.exec(text);
  if (!match) return null;
  const precision = match[3].toLowerCase() === 'ms' ? 0 : 3;
  const [startMs, endMs] = match.slice(1, 3).map((n) => {
    const [whole, fraction = ''] = n.split('.');
    requireValid(!/[1-9]/.test(fraction.slice(precision)), 'Source timing finer than one millisecond');
    return Number(whole + fraction.slice(0, precision).padEnd(precision, '0'));
  });
  requireValid(Number.isSafeInteger(startMs) && Number.isSafeInteger(endMs) && endMs > startMs, 'Invalid locked source timing');
  return {startMs, endMs};
}

export function normalizePlan(raw: Document, script: Document) {
  const segments = new Map(list(script.segments, 'Source segments').map((entry) => {
    const segment = object(entry, 'Source segment');
    const key = string(segment.key, 'Source key');
    const id = string(segment.id, 'Source ID');
    const text = string(segment.text, 'Source text');
    const revision = segment.revision;
    requireValid(uuidPattern.test(id) && revisionValid(revision), 'Invalid segment identity');
    return [key, {key, id, revision, text}];
  }));
  const covered = new Set<string>();
  const getRefs = (value: Json) => {
    const keys = list(value, 'Source refs').map((key) => string(key, 'Source segment key'));
    requireValid(keys.length > 0 && new Set(keys).size === keys.length, 'Missing or duplicate source refs');
    return keys.map((key) => {
      const segment = segments.get(key);
      requireValid(segment && !metadata.test(segment.text.trim()), 'Unknown or formatting-only source ref: ' + key);
      return segment;
    });
  };
  const claims = (value: Json, refs: ReturnType<typeof getRefs>) => list(value, 'Claims').map((entry) => {
    const claim = object(entry, 'Claim');
    const text = string(claim.text, 'Claim text');
    const basis = claim.basis;
    requireValid(basis === 'SOURCE' || basis === 'INFERENCE' || basis === 'DIRECTOR_DECISION', 'Invalid claim basis');
    const evidence = getRefs(claim.sourceKeys);
    requireValid(evidence.every(({key}) => refs.some((ref) => ref.key === key)), 'Claim refers outside its scope');
    requireValid(basis !== 'SOURCE' || evidence.some((ref) => ref.text.includes(text)), 'SOURCE claim must occur verbatim');
    evidence.forEach(({key}) => covered.add(key));
    return {basis, text, sourceRefs: evidence};
  });
  const assetKeys = new Set<string>();
  const assets = list(raw.assets, 'Asset requirements').map((entry) => {
    const asset = object(entry, 'Asset requirement');
    const key = string(asset.key, 'Asset key');
    addUnique(assetKeys, key, 'asset key');
    const category = string(asset.category, 'Asset category');
    requireValid(['SUBJECT', 'SUBJECT_PART', 'ENVIRONMENT', 'ENVIRONMENT_OBJECT', 'LIGHT'].includes(category), 'Invalid asset category');
    const basis = asset.basis ?? 'DIRECTOR_DECISION';
    requireValid(basis === 'INFERENCE' || basis === 'DIRECTOR_DECISION', 'Invalid asset requirement basis');
    const parentKey = asset.parentKey === undefined ? null : string(asset.parentKey, 'Subject parent key');
    requireValid((category === 'SUBJECT_PART') === (parentKey !== null), 'Subject part requires a subject parent');
    const refs = getRefs(asset.sourceKeys);
    return {key, category, basis, parentKey, requirement: string(asset.requirement, 'Asset requirement'), sourceRefs: refs};
  });
  const usedAssets = new Set<string>();
  const sceneKeys = new Set<string>();
  const shotKeys = new Set<string>();
  const timing = new Map<string, {startMs: number; endMs: number; cursor: number}>([...segments.values()].flatMap(({key, text}) => {
    const range = sourceInterval(text);
    return range ? [[key, {...range, cursor: range.startMs}] as const] : [];
  }));
  let cursor = 0;
  const scenes = list(raw.scenes, 'Scenes').map((entry, index) => {
    const scene = object(entry, 'Scene');
    const key = string(scene.key, 'Scene key');
    addUnique(sceneKeys, key, 'scene key');
    requireValid(scene.order === index + 1, 'Scene order must be sequential');
    const startMs = cursor;
    const shots = list(scene.shots, 'Shots').map((value, shotIndex) => {
      const shot = object(value, 'Shot');
      const shotKey = string(shot.key, 'Shot key');
      addUnique(shotKeys, shotKey, 'shot key');
      requireValid(shot.sceneKey === key && shot.order === shotIndex + 1, 'Shot scene or order mismatch');
      const startMs = shot.startMs;
      const endMs = shot.endMs;
      requireValid(startMs === cursor && typeof endMs === 'number' && Number.isSafeInteger(endMs) && endMs > startMs,
        'Shot timing must be contiguous, ordered and positive');
      const refs = getRefs(shot.sourceKeys);
      const locks = refs.map(({key}) => timing.get(key)).filter((range) => range !== undefined);
      requireValid(!timing.size || locks.length === 1, 'Each timed shot must cite exactly one source interval');
      for (const lock of locks) {
        requireValid(startMs === lock.cursor && endMs <= lock.endMs, 'Shot timing disagrees with source timing');
        lock.cursor = endMs;
      }
      for (const ref of refs) if (timing.has(ref.key)) covered.add(ref.key);
      cursor = endMs;
      const assetRefs = list(shot.assetKeys, 'Shot assets').map((key) => string(key, 'Shot asset key'));
      requireValid(new Set(assetRefs).size === assetRefs.length && assetRefs.every((key) => assetKeys.has(key)), 'Unknown or duplicate shot asset');
      assetRefs.forEach((key) => usedAssets.add(key));
      const action = claims(shot.action, refs);
      const setting = claims(shot.setting, refs);
      const camera = claims(shot.camera, refs);
      const audio = claims(shot.audio, refs);
      requireValid(action.length && action.every(({basis}) => basis !== 'DIRECTOR_DECISION') &&
        camera.length && audio.every(({basis}) => basis === 'SOURCE'), 'Shot needs grounded action, camera intent and source-only audio');
      return {key: shotKey, sceneKey: key, order: shotIndex + 1, startMs, endMs, durationMs: endMs - startMs,
        sourceRefs: refs, action, setting, camera, audio, assetKeys: assetRefs,
        direction: {basis: 'DIRECTOR_DECISION' as const, composition: string(shot.composition, 'Composition'),
          framing: string(shot.framing, 'Framing'), pacing: string(shot.pacing, 'Pacing')}};
    });
    requireValid(shots.length > 0, 'Scene must contain a shot');
    return {key, order: index + 1, title: string(scene.title, 'Scene title'), startMs, endMs: cursor, shots};
  });
  requireValid(scenes.length > 0 && [...timing.values()].every((lock) => lock.cursor === lock.endMs), 'Incomplete source timing coverage');
  requireValid(assets.every((asset) => usedAssets.has(asset.key) &&
    (!asset.parentKey || assets.some((parent) => parent.key === asset.parentKey && parent.category === 'SUBJECT'))),
  'Unused asset or invalid subject parent');
  const allRefs = [...segments.values()].filter(({text}) => !metadata.test(text.trim()));
  const constraints = claims(raw.constraints, allRefs);
  requireValid(constraints.every(({basis}) => basis === 'SOURCE'), 'Global constraints must be source-backed');
  requireValid(allRefs.every(({key}) => covered.has(key)), 'Uncovered source segment: ' +
    allRefs.filter(({key}) => !covered.has(key)).map(({key}) => key).join(', '));
  const issues = list(raw.issues, 'Issues').map((entry) => {
    const issue = object(entry, 'Issue');
    requireValid(issue.disposition === 'BLOCKING' || issue.disposition === 'DEFERRED', 'Invalid issue disposition');
    const owner = string(issue.owner, 'Issue owner');
    requireValid(skillOwners.has(owner), 'Unknown issue owner: ' + owner);
    requireValid(issue.disposition !== 'DEFERRED' || storyboardConsumers.has(owner),
      'Deferred issue must target a direct downstream Storyboard consumer (S03–S06)');
    return {disposition: issue.disposition, owner,
      text: string(issue.text, 'Issue text'), sourceRefs: getRefs(issue.sourceKeys)};
  });
  return {title: string(raw.title, 'Storyboard title'), durationMs: cursor, scenes, assets, constraints, issues,
    excludedSourceRefs: [...segments.values()].filter(({text}) => metadata.test(text.trim()))
      .map((ref) => ({...ref, reason: 'MARKDOWN_FORMATTING' as const}))};
}
