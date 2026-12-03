import {createHash} from 'node:crypto';
import {canonical, StepError} from './runtime.ts';
import type {Json, Step} from './runtime.ts';

export type FixtureConfig = {
  script?: string;
  assetVersion?: string;
  alignment?: 'first' | 'second' | 'never';
};
type Context = Parameters<Step['execute']>[0];
type Stage = Pick<Step, 'key' | 'skillId' | 'kind' | 'dependencies' | 'allowSkipped' | 'shouldSkip'>;

function fields(value: Json): Record<string, Json> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new StepError('TECHNICAL', 'Expected fixture object');
  }
  return value;
}

function assertFixture(condition: unknown, message: string): asserts condition {
  if (!condition) throw new StepError('TECHNICAL', message);
}

export function fixtureSteps(config: FixtureConfig = {}): Step[] {
  const script = config.script ?? 'A paper boat floats past a lantern.';
  const assetVersion = config.assetVersion ?? 'paper-v1';
  const alignment = config.alignment ?? 'first';

  function fixture(stage: Stage, input: Json, data: (context: Context) => Json,
    validateData: (data: Record<string, Json>, context: Context) => void): Step {
    return {
      ...stage, mode: 'SIMULATION', version: 'fixture-v1', schemaVersions: [1], retrySafe: true, input,
      execute(context) {
        const identity = createHash('sha256').update(canonical({input: context.input, refs: context.refs})).digest('hex');
        return {
          kind: stage.kind, id: stage.key + '-' + identity, revision: 1, schemaVersion: 1,
          provenance: {mode: context.mode, inputs: {...context.refs}},
          data: data(context),
        };
      },
      validate(artifact, context) {
        const output = fields(artifact.data);
        validateData(output, context);
      },
    };
  }

  const firstAligned = (context: Context) => fields(context.dependencies['S06-align-1'].data).aligned === true;
  const draft = (round: 1 | 2) => {
    const dependencies = ['S02', 'S03', 'S04'];
    if (round === 2) dependencies.push('S06-align-1');
    return fixture({
      skillId: 'S05', key: 'S05-draft-' + round, kind: 'DraftTimeline', dependencies,
      shouldSkip: round === 2 ? (context) => firstAligned(context) ? 'First draft aligned' : undefined : undefined,
    }, round, () => ({state: 'DRAFT', startFrame: 0, endFrame: 90 + (round - 1) * 3, fps: 30}),
    (output) => assertFixture(output.state === 'DRAFT' && output.startFrame === 0 &&
      output.endFrame === 90 + (round - 1) * 3 && output.fps === 30, 'Invalid draft frame range'));
  };
  const align = (round: 1 | 2) => {
    const draftKey = 'S05-draft-' + round;
    const isAligned = alignment === 'first' || (alignment === 'second' && round === 2);
    return fixture({
      skillId: 'S06', key: 'S06-align-' + round, kind: 'DraftAlignment',
      dependencies: [draftKey, 'S01', 'S02'], allowSkipped: round === 2 ? [draftKey] : [],
      shouldSkip: round === 2 ? (context) => context.refs[draftKey] ? undefined : 'Second draft skipped' : undefined,
    }, alignment, (context) => ({timeline: context.refs[draftKey], aligned: isAligned}),
    (output, context) => assertFixture(output.aligned === isAligned &&
      canonical(output.timeline) === canonical(context.refs[draftKey]), 'Invalid draft alignment reference'));
  };

  return [
    fixture({skillId: 'S01', key: 'S01', kind: 'Script', dependencies: []}, script,
      () => {
        if (!script.trim()) throw new StepError('REVIEW', 'Fixture script is required');
        return {segmentId: 'segment-01', text: script.trim()};
      }, (data) => assertFixture(data.segmentId === 'segment-01' && data.text === script.trim() &&
        script.trim().length > 0, 'Invalid script fixture')),
    fixture({skillId: 'S02', key: 'S02', kind: 'Storyboard', dependencies: ['S01']}, null,
      () => ({sceneId: 'scene-01', shotId: 'shot-01', segmentId: 'segment-01'}),
      (data, context) => assertFixture(data.sceneId === 'scene-01' && data.shotId === 'shot-01' &&
        data.segmentId === fields(context.dependencies.S01.data).segmentId, 'Invalid storyboard fixture')),
    fixture({skillId: 'S03', key: 'S03', kind: 'AssetManifest', dependencies: ['S02']}, assetVersion,
      () => ({assetVersion, identityLock: 'fixture-identity', layers: ['paper'], pivot: [0.5, 0.5], lockedZone: [0, 0, 1, 1]}),
      (data) => assertFixture(data.assetVersion === assetVersion && data.identityLock === 'fixture-identity' &&
        canonical(data.layers) === '["paper"]' && canonical(data.pivot) === '[0.5,0.5]' &&
        canonical(data.lockedZone) === '[0,0,1,1]', 'Invalid asset fixture')),
    fixture({skillId: 'S04', key: 'S04', kind: 'MotionSpec', dependencies: ['S02', 'S03']}, 30,
      () => ({shotId: 'shot-01', keyframes: [0, 29], fps: 30}),
      (data, context) => assertFixture(data.shotId === fields(context.dependencies.S02.data).shotId &&
        canonical(data.keyframes) === '[0,29]' && data.fps === 30, 'Invalid motion fixture')),
    draft(1), align(1), draft(2), align(2),
    fixture({
      skillId: 'S05', key: 'S05', kind: 'FrozenTimeline',
      dependencies: ['S05-draft-1', 'S06-align-1', 'S05-draft-2', 'S06-align-2'],
      allowSkipped: ['S05-draft-2', 'S06-align-2'],
    }, null, (context) => {
      const round = firstAligned(context) ? 1 : 2;
      if (fields(context.dependencies['S06-align-' + round].data).aligned !== true) {
        throw new StepError('REVIEW', 'S05/S06 did not converge within two fixture rounds');
      }
      const draftKey = 'S05-draft-' + round;
      return {state: 'FROZEN', draft: context.refs[draftKey], endFrame: fields(context.dependencies[draftKey].data).endFrame};
    }, (data, context) => {
      const round = firstAligned(context) ? 1 : 2;
      const draftKey = 'S05-draft-' + round;
      assertFixture(data.state === 'FROZEN' && canonical(data.draft) === canonical(context.refs[draftKey]) &&
        data.endFrame === fields(context.dependencies[draftKey].data).endFrame &&
        fields(context.dependencies['S06-align-' + round].data).aligned === true, 'Invalid frozen timeline fixture');
    }),
    fixture({skillId: 'S06', key: 'S06', kind: 'AudioCaptionBundle', dependencies: ['S01', 'S02', 'S05']}, null,
      (context) => ({timeline: context.refs.S05, audio: 'FIXTURE_ONLY', captions: 'FIXTURE_ONLY'}),
      (data, context) => assertFixture(canonical(data.timeline) === canonical(context.refs.S05) &&
        data.audio === 'FIXTURE_ONLY' && data.captions === 'FIXTURE_ONLY', 'Invalid frozen alignment reference')),
    fixture({skillId: 'S07', key: 'S07', kind: 'SimulationSummary', dependencies: ['S03', 'S04', 'S05', 'S06']}, null,
      () => ({render: 'NOT_RUN', visualReview: 'NOT_RUN', productionReady: false}),
      (data, context) => assertFixture(context.mode === 'SIMULATION' && data.render === 'NOT_RUN' &&
        data.visualReview === 'NOT_RUN' && data.productionReady === false &&
        !Object.hasOwn(data, 'qaReceipt'), 'Simulation cannot issue production QA evidence')),
  ];
}
