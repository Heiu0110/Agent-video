import {createHash, randomUUID} from 'node:crypto';
import {canonical} from '../../orchestrator/runtime.ts';
import type {Json, Step} from '../../orchestrator/runtime.ts';
import {list, object, requireValid, sha256, string} from '../s01/input.ts';
import {digestPattern, equal, revisionValid, uuidPattern} from '../s02/input.ts';
import {designAssets} from './design.ts';
import type {loadAssetRequest} from './input.ts';

type Input = ReturnType<typeof loadAssetRequest>;
type Document = Record<string, Json>;
type Design = ReturnType<typeof designAssets>;
const version = 's03-v1';

function identity(namespace: string, key: string): string {
  const id = createHash('sha1').update(Buffer.from(namespace.replaceAll('-', ''), 'hex')).update(key).digest().subarray(0, 16);
  id[6] = (id[6] & 0x0f) | 0x50;
  id[8] = (id[8] & 0x3f) | 0x80;
  const hex = id.toString('hex');
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-');
}

export function previousAssets(previous: Document & {id: string; revision: number}): Map<string, Document> {
  const content = object(previous.reviewContent, 'Previous review content');
  const expected = new Map<string, string>();
  for (const value of list(content.files, 'Previous reviewed files')) {
    const file = object(value, 'Previous reviewed file');
    const path = string(file.path, 'Previous reviewed path');
    const checksum = string(file.sha256, 'Previous reviewed checksum');
    requireValid(!expected.has(path) && digestPattern.test(checksum), 'Invalid or duplicate previous reviewed file');
    expected.set(path, checksum);
  }
  const registry = new Map<string, Document>();
  for (const value of list(previous.assets, 'Previous assets')) {
    const asset = object(value, 'Previous asset');
    const path = string(asset.path, 'Previous asset path');
    requireValid(!registry.has(path) && expected.has(path) && asset.sha256 === expected.get(path) &&
      asset.id === identity(previous.id, 'asset:' + path) && revisionValid(asset.revision) &&
      asset.revision <= previous.revision, 'Inconsistent previous asset registry: ' + path);
    registry.set(path, asset);
  }
  requireValid(registry.size === expected.size, 'Incomplete previous asset registry');
  const linked = new Set<string>();
  const checkRef = (value: Json) => {
    const ref = object(value, 'Previous asset ref');
    const path = string(ref.path, 'Previous asset ref path');
    const asset = registry.get(path);
    requireValid(asset && equal(ref, asset), 'Previous asset reference disagrees with registry: ' + path);
    linked.add(path);
  };
  for (const value of list(previous.layers, 'Previous layers')) {
    for (const variant of list(object(value, 'Previous layer').variants, 'Previous layer variants')) {
      checkRef(object(variant, 'Previous variant').asset);
    }
  }
  for (const value of list(previous.states, 'Previous states')) {
    const state = object(value, 'Previous state');
    checkRef(state.asset);
    for (const item of list(state.layers, 'Previous placements')) checkRef(object(item, 'Previous placement').asset);
  }
  requireValid(linked.size === registry.size, 'Unreferenced previous asset registry entry');
  return registry;
}

function previousManifest(input: Input, content: Design['content']) {
  const previous = input.previous?.document;
  if (!previous) return null;
  const provenance = object(previous.provenance, 'Previous asset provenance');
  requireValid(previous.kind === 'AssetManifest' && previous.schemaVersion === 1 &&
    typeof previous.id === 'string' && uuidPattern.test(previous.id) && revisionValid(previous.revision) &&
    provenance.mode === 'EXECUTION' && provenance.skillId === 'S03' && provenance.skillVersion === version,
  'Invalid previous asset manifest');
  if (previous.revision === 1) requireValid(provenance.previous === null, 'Invalid first asset revision');
  else {
    const parent = object(provenance.previous, 'Previous asset revision');
    requireValid(parent.id === previous.id && parent.revision === previous.revision - 1 &&
      typeof parent.sha256 === 'string' && digestPattern.test(parent.sha256), 'Invalid previous asset revision');
  }
  const old = object(previous.reviewContent, 'Previous review content');
  const ref = object(old.storyboardRef, 'Previous storyboard ref');
  requireValid(ref.id === input.storyboardRef.id && revisionValid(ref.revision) && ref.revision <= input.storyboardRef.revision &&
    (ref.revision < input.storyboardRef.revision || equal(ref, input.storyboardRef)), 'Previous manifest has a different storyboard lineage');
  requireValid(object(previous.validation, 'Previous validation').reviewFingerprint === sha256(canonical(old)),
    'Previous review fingerprint mismatch');
  for (const value of list(old.requirements, 'Previous requirements')) {
    const record = object(value, 'Previous requirement');
    const next = content.requirements.find(({key}) => key === record.key);
    if (next) requireValid(next.category === record.category && next.parentKey === record.parentKey, 'Entity identity lock violated');
  }
  for (const value of list(old.layers, 'Previous layers')) {
    const layer = object(value, 'Previous layer');
    const lock = object(layer.identityLock, 'Previous identity lock');
    if (!lock.geometry && !lock.attributes) continue;
    const next = content.layers.find(({key}) => key === layer.key);
    requireValid(next && equal(next.identityLock, lock) && next.parentKey === layer.parentKey &&
      next.requirementKey === layer.requirementKey && next.z === layer.z && equal(next.pivot, layer.pivot),
    'Locked layer, pivot, region or hierarchy changed: ' + layer.key);
    requireValid(equal(content.canvas, old.canvas), 'Locked vector canvas changed');
    const variants = list(layer.variants, 'Previous variants');
    requireValid(next.variants.length === variants.length, 'Locked layer variants changed');
    for (const value of variants) {
      const before = object(value, 'Previous variant');
      const after = next.variants.find(({key}) => key === before.key);
      requireValid(after && (!lock.geometry || equal(after.geometry, before.geometry)) &&
        (!lock.attributes || (equal(after.attributes, before.attributes) && after.paintDefinitions === before.paintDefinitions)),
      'Locked vector geometry or attributes changed: ' + layer.key);
    }
  }
  return previous as Document & {id: string; revision: number};
}

export function reviewAssets(input: Input) {
  const result = designAssets(input);
  const {content} = result;
  const previous = previousManifest(input, content);
  if (previous) previousAssets(previous);
  return {fingerprint: sha256(canonical(content)), content};
}

function build(input: Input, runId: string, createdAt: string, allocate: () => string) {
  const {content, visualFiles} = designAssets(input);
  const previous = previousManifest(input, content);
  const id = previous?.id ?? allocate();
  requireValid(uuidPattern.test(id), 'Invalid manifest ID');
  const fingerprint = sha256(canonical(content));
  const approval = input.approval === null ? null : (() => {
    const data = object(input.approval, 'Visual approval');
    requireValid(data.fingerprint === fingerprint, 'Visual approval fingerprint mismatch');
    return {reviewer: string(data.reviewer, 'Visual reviewer'), fingerprint};
  })();
  const idFor = (kind: string, key: string) => identity(id, kind + ':' + key);
  const entities = content.requirements.filter(({parentKey}) => parentKey === null).map((requirement) => ({
    ...requirement, id: idFor('entity', requirement.key), identityLock: 'STABLE_REQUIREMENT_ROLE',
  }));
  const components = content.requirements.flatMap((requirement) => requirement.parentKey === null ? [] : [{
    ...requirement, id: idFor('component', requirement.key), entityId: idFor('entity', requirement.parentKey),
  }]);
  const owner = (key: string) => {
    const component = components.find((item) => item.key === key);
    return {entityId: component?.entityId ?? idFor('entity', key), componentId: component?.id ?? null};
  };
  const priorAssets = previous ? previousAssets(previous) : new Map<string, Document>();
  const assets = content.files.map((file) => {
    const old = priorAssets.get(file.path);
    const revision = old ? (old.revision as number) + Number(old.sha256 !== file.sha256) : 1;
    requireValid(revisionValid(revision), 'Asset revision overflow');
    return {...file, id: idFor('asset', file.path), revision};
  });
  const assetRef = (path: string) => assets.find((asset) => asset.path === path)!;
  const layers = content.layers.map((layer) => ({
    key: layer.key, id: idFor('layer', layer.key), ...owner(layer.requirementKey),
    parentId: layer.parentKey ? idFor('layer', layer.parentKey) : null,
    z: layer.z, pivot: layer.pivot, identityLock: layer.identityLock,
    variants: layer.variants.map((variant) => ({key: variant.key, asset: assetRef(variant.file.path)})),
  }));
  const states = content.shots.map(({sceneRef, shotRef, state, label, file, uses}) => ({
    id: idFor('state', state), key: state, label, sceneRef, shotRef, asset: assetRef(file.path),
    layers: uses.map((use) => {
      const layer = layers.find(({key}) => key === use.layerKey)!;
      return {layerId: layer.id, entityId: layer.entityId, componentId: layer.componentId, variant: use.variantKey,
        asset: layer.variants.find(({key}) => key === use.variantKey)!.asset, transform: use.transform,
        ...('offscreenReason' in use ? {offscreenReason: use.offscreenReason!} : {})};
    }),
  }));
  const validation = {technical: 'PASS', visualQuality: approval ? 'REVIEW_RECORDED' : 'PENDING_REVIEW',
    reviewFingerprint: fingerprint, handoff: {ready: !!approval, structural: 'PASS', rigMotion: 'NOT_RUN',
      reason: approval ? null : 'VISUAL_REVIEW_REQUIRED'}, pixelLock: 'NOT_RUN'};
  const body = {reviewContent: content, entities, components, assets, layers, states, approval, validation};
  if (previous && Object.entries(body).every(([key, value]) => previous[key] !== undefined && equal(previous[key], value))) {
    return {manifest: previous, visualFiles};
  }
  const revision = (previous?.revision ?? 0) + 1;
  requireValid(revisionValid(revision), 'Asset manifest revision overflow');
  return {manifest: {kind: 'AssetManifest', schemaVersion: 1, id, revision,
    provenance: {mode: 'EXECUTION', skillId: 'S03', skillVersion: version, runId, createdAt,
      previous: previous ? {id, revision: previous.revision, sha256: input.previous!.sha256} : null}, ...body}, visualFiles};
}

export function createS03(input: Input, runId: string): Step {
  const snapshot = structuredClone(input);
  return {key: 'S03', skillId: 'S03', mode: 'EXECUTION', version: 's03-v1.1', kind: 'AssetManifest', schemaVersions: [1],
    dependencies: [], retrySafe: true, input: {...snapshot, runId},
    execute() {
      const data = build(snapshot, runId, new Date().toISOString(), randomUUID);
      return {kind: 'AssetManifest', schemaVersion: 1, id: data.manifest.id, revision: data.manifest.revision,
        provenance: {mode: 'EXECUTION', inputs: {}}, data};
    },
    validate(artifact) {
      const data = object(artifact.data, 'S03 artifact');
      const manifest = object(data.manifest, 'Asset manifest');
      const at = string(object(manifest.provenance, 'Asset provenance').createdAt, 'Asset timestamp');
      requireValid(Number.isFinite(Date.parse(at)) && new Date(at).toISOString() === at, 'Invalid asset timestamp');
      const expected = build(snapshot, runId, at, () => artifact.id);
      requireValid(equal(data, expected) && manifest.id === artifact.id && manifest.revision === artifact.revision,
        'Invalid asset manifest or vector checksum');
    },
  };
}
