import {canonical} from '../../orchestrator/runtime.ts';
import type {Json} from '../../orchestrator/runtime.ts';
import {list, object, requireValid, sha256, string} from '../s01/input.ts';
import {revisionValid, uuidPattern} from '../s02/input.ts';
import {colors, keyOf, numberIn, shapes, strategies, vectorCanvas, vectorFile} from './vector.ts';

type Document = Record<string, Json>;
type Input = {board: Document; storyboardRef: Document; design: Document};
type VectorLayer = ReturnType<typeof layers>[number];

function keyed<T extends {key: string}>(values: T[], label: string): Map<string, T> {
  const index = new Map(values.map((item) => [item.key, item]));
  requireValid(index.size === values.length, 'Duplicate ' + label);
  return index;
}

function layers(input: Input, gradients: ReturnType<typeof colors>) {
  const result = list(input.design.layers, 'Layers').map((value) => {
    const data = object(value, 'Layer');
    const key = keyOf(data.key, 'layer key');
    const requirementKey = keyOf(data.requirementKey, 'layer requirement');
    const parentKey = data.parentKey === null ? null : keyOf(data.parentKey, 'parent key');
    const z = numberIn(data.z, 0, 10000, 'z-order');
    requireValid(Number.isInteger(z), 'z-order must be an integer');
    const pivot = list(data.pivot, 'Pivot');
    requireValid(pivot.length === 2, 'Pivot requires two coordinates');
    const point = pivot.map((n) => numberIn(n, 0, 1, 'pivot coordinate'));
    const lock = object(data.lock ?? {}, 'Layer lock');
    requireValid((lock.geometry === undefined || typeof lock.geometry === 'boolean') &&
      (lock.attributes === undefined || typeof lock.attributes === 'boolean'), 'Invalid vector lock flags');
    const region = lock.region == null ? null : list(lock.region, 'Locked region').map((n) => numberIn(n, 0, 1, 'region coordinate'));
    requireValid(!region || (region.length === 4 && region[2] > 0 && region[3] > 0 &&
      region[0] + region[2] <= 1 && region[1] + region[3] <= 1), 'Invalid locked region');
    const identityLock = {geometry: lock.geometry === true || region !== null,
      attributes: lock.attributes === true || region !== null, region};
    const variants = list(data.variants, 'Layer variants').map((value) => {
      const entry = object(value, 'Layer variant');
      const variantKey = keyOf(entry.key, 'variant key');
      const geometry = shapes(entry.shapes, gradients);
      requireValid(entry.structural === undefined || typeof entry.structural === 'boolean', 'Invalid structural flag');
      const structural = entry.structural === true;
      requireValid(structural ? !geometry.length : geometry.length && geometry.some(({bounds}) => bounds.length),
        structural ? 'Structural anchor must have empty geometry' : 'Visible layer has no useful painted geometry: ' + key + '/' + variantKey);
      return {key: variantKey, shapes: geometry, structural};
    });
    keyed(variants, 'variant key in ' + key);
    requireValid(variants.length, 'Layer needs a state variant');
    const base = variants[0].shapes;
    for (const variant of variants) {
      if (identityLock.geometry) requireValid(canonical(variant.shapes.map((s) => s.geometry)) ===
        canonical(base.map((s) => s.geometry)), 'Geometry lock violated in ' + key);
      if (identityLock.attributes) requireValid(canonical(variant.shapes.map((s) => s.attributes)) ===
        canonical(base.map((s) => s.attributes)), 'Attribute lock violated in ' + key);
    }
    return {key, requirementKey, parentKey, z, pivot: point, identityLock, variants};
  });
  const index = keyed(result, 'layer key');
  const zOrders = new Set<string>();
  for (const layer of result) {
    const order = (layer.parentKey ?? '') + ':' + layer.z;
    requireValid(!zOrders.has(order), 'Conflicting sibling z-order');
    zOrders.add(order);
    const seen = new Set([layer.key]);
    let parent = layer.parentKey;
    while (parent !== null) {
      const value = index.get(parent);
      requireValid(value, 'Missing parent layer: ' + parent);
      requireValid(!seen.has(parent), 'Parent layer cycle');
      seen.add(parent);
      parent = value.parentKey;
    }
  }
  return result;
}

export function designAssets(input: Input) {
  const strategy = keyOf(String(input.design.strategy).toLowerCase().replaceAll('_', '-'), 'strategy');
  requireValid(input.design.strategy === 'VECTOR_FIRST', 'Strategy is not implemented: ' + strategy);
  const canvas = vectorCanvas(input.design.canvas);
  const gradients = colors(input.design.gradients);
  const requirements = list(input.board.assets, 'Storyboard asset requirements').map((value) => {
    const item = object(value, 'Asset requirement');
    return {key: keyOf(item.key, 'requirement key'), category: string(item.category, 'Requirement category'),
      parentKey: item.parentKey === null ? null : keyOf(item.parentKey, 'component parent'),
      requirement: string(item.requirement, 'Requirement')};
  });
  const requirementIndex = keyed(requirements, 'requirement key');
  const allLayers = layers(input, gradients);
  const layerIndex = keyed(allLayers, 'layer key');
  for (const layer of allLayers) {
    const requirement = requirementIndex.get(layer.requirementKey);
    requireValid(requirement, 'Unknown layer asset requirement');
    if (requirement.parentKey !== null) {
      let parent = layer.parentKey;
      while (parent !== null && layerIndex.get(parent)!.requirementKey !== requirement.parentKey) {
        parent = layerIndex.get(parent)!.parentKey;
      }
      requireValid(parent !== null, 'Component layer must descend from its entity layer');
    }
  }
  const visualFiles: Record<string, string> = Object.create(null);
  const register = (file: string, svg: string) => {
    requireValid(!Object.hasOwn(visualFiles, file), 'Duplicate SVG output path: ' + file);
    visualFiles[file] = svg;
    return {path: file, sha256: sha256(svg)};
  };
  const registry = allLayers.map(({variants, ...layer}) => ({
    ...layer, variants: variants.map(({key, shapes, structural}) => {
      const name = 'vectors/layer-' + layer.key + '--' + key + '.svg';
      const content = `<g id="layer-${layer.key}">${shapes.map((shape) => shape.xml).join('')}</g>`;
      const svg = vectorFile(canvas, gradients, content);
      return {key, ...(structural ? {structural} : {}), geometry: shapes.map((s) => s.geometry), attributes: shapes.map((s) => s.attributes),
        paintDefinitions: svg.slice(svg.indexOf('<defs>'), svg.indexOf('</defs>') + 7), file: register(name, svg)};
    }),
  }));

  const stateByShot = new Map<string, Document>();
  for (const value of list(input.design.states, 'Shot states')) {
    const state = object(value, 'Shot state');
    const key = keyOf(state.shotKey, 'state shot key');
    requireValid(!stateByShot.has(key), 'Duplicate state shot key');
    stateByShot.set(key, state);
  }
  const used = new Set<string>();
  const usedVariants = new Set<string>();
  const shots = list(input.board.scenes, 'Storyboard scenes').flatMap((value) => {
    const scene = object(value, 'Storyboard scene');
    const sceneId = string(scene.id, 'Scene ID');
    requireValid(uuidPattern.test(sceneId) && revisionValid(scene.revision), 'Invalid scene ref');
    const sceneRef = {id: sceneId, revision: scene.revision, key: keyOf(scene.key, 'scene key')};
    return list(scene.shots, 'Storyboard shots').map((value) => {
      const shot = object(value, 'Storyboard shot');
      const key = keyOf(shot.key, 'shot key');
      const id = string(shot.id, 'Shot ID');
      requireValid(uuidPattern.test(id) && revisionValid(shot.revision), 'Invalid shot ref');
      const shotRef = {key, id, revision: shot.revision, startMs: shot.startMs, endMs: shot.endMs};
      const state = stateByShot.get(key);
      requireValid(state, 'Missing visual state for shot: ' + key);
      stateByShot.delete(key);
      const uses = new Map<string, {layer: VectorLayer; variant: VectorLayer['variants'][number]; transform: number[];
        offscreenReason?: string}>();
      for (const value of list(state.uses, 'Layer placements')) {
        const use = object(value, 'Layer placement');
        const layerKey = keyOf(use.layer, 'placement layer');
        const layer = layerIndex.get(layerKey);
        const variant = layer?.variants.find(({key}) => key === use.variant);
        requireValid(layer && variant && !uses.has(layerKey), 'Invalid or duplicate layer variant reference');
        const values = list(use.transform ?? [0, 0, 1], 'Placement transform');
        requireValid(values.length === 3, 'Placement transform must contain x, y, scale');
        const transform = values.map((n, i) => i === 2 ? numberIn(n, 0.01, 10, 'placement scale') :
          numberIn(n, -16000, 16000, 'placement offset'));
        const offscreenReason = use.offscreenReason === undefined ? undefined : string(use.offscreenReason, 'Offscreen review reason').trim();
        uses.set(layerKey, {layer, variant, transform, ...(offscreenReason ? {offscreenReason} : {})});
        used.add(layer.requirementKey);
        usedVariants.add(layerKey + ':' + variant.key);
      }
      for (const {layer} of uses.values()) requireValid(layer.parentKey === null || uses.has(layer.parentKey), 'Missing placed parent layer');
      const coverage = new Set<string>();
      const entity = (layer: VectorLayer) => requirementIndex.get(layer.requirementKey)!.parentKey ?? layer.requirementKey;
      const coordinates = (key: string): number[] => {
        const {layer, transform} = uses.get(key)!;
        if (!layer.parentKey) return transform;
        const [x,y,s] = coordinates(layer.parentKey);
        return [x+s*transform[0],y+s*transform[1],s*transform[2]];
      };
      let hasVisible = false;
      for (const {layer,variant,offscreenReason} of uses.values()) {
        if (variant.structural) {
          requireValid(!offscreenReason, 'Structural anchor cannot carry offscreen approval');
          continue;
        }
        const [x,y,s] = coordinates(layer.key);
        const visible = variant.shapes.some(({bounds}) => bounds.some(([left,top,right,bottom]) =>
          x+s*right > 0 && x+s*left < canvas.width && y+s*bottom > 0 && y+s*top < canvas.height));
        requireValid(visible ? !offscreenReason : offscreenReason,
          visible ? 'Offscreen reason supplied for an on-canvas layer: ' + layer.key :
            'Layer is outside the canvas and needs an offscreen review reason: ' + layer.key);
        hasVisible ||= visible;
        coverage.add(layer.requirementKey);
        let parent = layer.parentKey;
        while (parent !== null) {
          const anchor = uses.get(parent)!;
          if (anchor.variant.structural && entity(anchor.layer) === entity(layer)) coverage.add(anchor.layer.requirementKey);
          parent = anchor.layer.parentKey;
        }
      }
      requireValid(list(shot.assetKeys, 'Shot requirements').every((req) => typeof req === 'string' && coverage.has(req)),
        'Missing required asset in shot: ' + key);
      const render = (parent: string | null): string => [...uses.values()].filter(({layer}) => layer.parentKey === parent)
        .sort((a, b) => a.layer.z - b.layer.z).map(({layer, variant, transform: [x, y, scale]}) =>
          `<g id="layer-${layer.key}" transform="translate(${x} ${y}) scale(${scale})">${variant.shapes.map((s) => s.xml).join('')}${render(layer.key)}</g>`).join('');
      const content = render(null);
      requireValid(hasVisible, 'Shot has no visible vector geometry');
      return {sceneRef, shotRef, state: keyOf(state.key, 'state key'), label: string(state.label, 'State label'),
        uses: [...uses.values()].map(({layer, variant, transform, offscreenReason}) =>
          ({layerKey: layer.key, variantKey: variant.key, transform, ...(offscreenReason ? {offscreenReason} : {})})),
        file: register('vectors/shot-' + key + '.svg', vectorFile(canvas, gradients, content))};
    });
  });
  requireValid(shots.length > 0 && stateByShot.size === 0, 'Unexpected shot state');
  requireValid(new Set(shots.map(({state}) => state)).size === shots.length, 'Duplicate state key');
  requireValid(requirements.every(({key}) => used.has(key)), 'Storyboard asset requirement is missing');
  const files = Object.entries(visualFiles).map(([path, svg]) => ({path, sha256: sha256(svg)}));
  const style = string(input.design.style, 'Visual style');
  return {content: {policy: 's03-visual-review-v1', storyboardRef: input.storyboardRef,
    strategy: 'VECTOR_FIRST', strategySupport: strategies, canvas, style, requirements, layers: registry, shots, files,
    reuse: {placementCount: shots.reduce((count, shot) => count + shot.uses.length, 0), uniquePlacedVariants: usedVariants.size}},
  visualFiles};
}
