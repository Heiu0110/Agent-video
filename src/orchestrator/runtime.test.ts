import assert from 'node:assert/strict';
import {mkdtempSync, readFileSync, rmSync, unlinkSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import type {TestContext} from 'node:test';
import {fixtureSteps} from './fixtures.ts';
import {canonical, run, StepError} from './runtime.ts';
import type {Step} from './runtime.ts';

function setup(testContext: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'agent-video-r01-'));
  testContext.after(() => rmSync(root, {recursive: true}));
  const options = {root, runId: 'test', mode: 'SIMULATION' as const, policy: 'test-v1', steps: fixtureSteps()};
  return {options, root};
}

type Result = ReturnType<typeof run>;
const step = (result: Result, key: string) => result.steps.find((item) => item.key === key)!;
const artifactPath = (root: string, result: Result, key: string) =>
  join(root, 'SIMULATION', 'test', 'artifacts', step(result, key).ref!.sha256 + '.json');

function replace(steps: Step[], key: string, edit: (value: Step) => Partial<Step>): Step[] {
  return steps.map((value) => value.key === key ? {...value, ...edit(value)} : value);
}

test('pipeline verifies S01–S07, skips unused second alignment, and records only simulation evidence', (t) => {
  const {options, root} = setup(t);
  const result = run({...options, steps: [...options.steps].reverse()});
  for (const key of ['S01', 'S02', 'S03', 'S04', 'S05', 'S06', 'S07']) assert.equal(step(result, key).state, 'VERIFIED');
  assert.equal(step(result, 'S05-draft-2').state, 'SKIPPED');
  assert.equal(step(result, 'S06-align-2').state, 'SKIPPED');
  const output = JSON.parse(readFileSync(artifactPath(root, result, 'S07'), 'utf8'));
  assert.deepEqual(output.data, {productionReady: false, render: 'NOT_RUN', visualReview: 'NOT_RUN'});
  assert.equal(output.provenance.mode, 'SIMULATION');
});

test('unverified dependency blocks downstream before its executor runs', (t) => {
  const {options} = setup(t);
  const result = run({...options, steps: fixtureSteps({script: ''})});
  assert.equal(step(result, 'S01').issue?.kind, 'REVIEW');
  assert.equal(step(result, 'S02').state, 'BLOCKED');
  assert.equal(step(result, 'S02').attempts.length, 0);
});

test('unsupported skip cannot satisfy a dependency', (t) => {
  const {options} = setup(t);
  const result = run({...options, steps: replace(options.steps, 'S01', () => ({shouldSkip: () => 'optional test'}))});
  assert.equal(step(result, 'S01').state, 'SKIPPED');
  assert.equal(step(result, 'S02').state, 'BLOCKED');
});

test('wrong artifact schema fails technical validation without retry', (t) => {
  const {options} = setup(t);
  const steps = replace(options.steps, 'S01', (source) => ({
    execute: (ctx) => ({...source.execute(ctx), schemaVersion: 99}),
  }));
  const result = run({...options, steps});
  assert.equal(step(result, 'S01').issue?.kind, 'TECHNICAL');
  assert.equal(step(result, 'S01').attempts.length, 1);
  assert.equal(step(result, 'S01').ref, undefined);
});

for (const field of ['id', 'revision'] as const) {
  test('wrong dependency ' + field + ' fails technical validation', (t) => {
    const {options} = setup(t);
    const steps = replace(options.steps, 'S02', (source) => ({
      execute(ctx) {
        const output = source.execute(ctx);
        if (field === 'id') output.provenance.inputs.S01.id = 'unrelated';
        else output.provenance.inputs.S01.revision = 99;
        return output;
      },
    }));
    const result = run({...options, steps});
    assert.equal(step(result, 'S02').state, 'FAILED');
    assert.equal(step(result, 'S02').issue?.kind, 'TECHNICAL');
  });
}

test('semantic or visual review failure is independent from schema validity', (t) => {
  const {options} = setup(t);
  const steps = replace(options.steps, 'S03', (source) => ({
    validate(artifact, context) {
      source.validate(artifact, context);
      throw new StepError('REVIEW', 'Visual review required');
    },
  }));
  const result = run({...options, steps});
  assert.equal(step(result, 'S03').state, 'BLOCKED');
  assert.equal(step(result, 'S03').issue?.kind, 'REVIEW');
});

test('transient retries twice with expected backoff and publishes attempt three', (t) => {
  const {options} = setup(t);
  const waits: number[] = [];
  const steps = replace(options.steps, 'S01', (source) => ({
    execute(ctx) {
      if (ctx.attempt < 3) throw new StepError('TRANSIENT', 'Temporary fixture fault');
      return source.execute(ctx);
    },
  }));
  const result = run({...options, steps, sleep: (ms) => waits.push(ms)});
  assert.deepEqual(waits, [2000, 8000]);
  assert.equal(step(result, 'S01').state, 'VERIFIED');
  assert.deepEqual(step(result, 'S01').attempts.map((attempt) => attempt.error?.kind), ['TRANSIENT', 'TRANSIENT', undefined]);
});

test('exhausted retry budget survives resume', (t) => {
  const {options} = setup(t);
  const steps = replace(options.steps, 'S01', () => ({execute() { throw new StepError('TRANSIENT', 'Offline fixture'); }}));
  const overrides = {...options, steps, sleep: () => {}};
  assert.equal(step(run(overrides), 'S01').attempts.length, 3);
  const resumed = step(run(overrides), 'S01');
  assert.equal(resumed.state, 'FAILED');
  assert.equal(resumed.attempts.length, 3);
});

test('permanent and retry-unsafe transient attempts are not repeated', (t) => {
  const {options} = setup(t);
  for (const kind of ['PERMANENT', 'TRANSIENT'] as const) {
    const steps = replace(options.steps, 'S01', () => ({
      retrySafe: kind === 'PERMANENT',
      execute() { throw new StepError(kind, 'Fixture fault'); },
    }));
    const overrides = {...options, steps, runId: kind, sleep: () => assert.fail('Unexpected retry')};
    assert.equal(step(run(overrides), 'S01').attempts.length, 1);
    assert.equal(step(run(overrides), 'S01').attempts.length, 1);
  }
});

test('valid checkpoint resumes with cached verified outputs and no new attempts', (t) => {
  const {options} = setup(t);
  run(options);
  const result = run(options);
  assert.equal(result.steps.filter((item) => item.cacheHit).length, 9);
  assert.equal(step(result, 'S07').attempts.length, 1);
});

for (const damage of ['missing', 'checksum'] as const) {
  test('resume detects ' + damage + ' artifact and blocks dependents', (t) => {
    const {options, root} = setup(t);
    const successful = run(options);
    const path = artifactPath(root, successful, 'S03');
    if (damage === 'missing') unlinkSync(path);
    else writeFileSync(path, '{}');
    const result = run(options);
    assert.equal(step(result, 'S03').state, 'FAILED');
    assert.match(step(result, 'S03').issue!.message, damage === 'missing' ? /ENOENT/ : /checksum mismatch/);
    assert.equal(step(result, 'S04').state, 'BLOCKED');
  });
}

test('corrupt checkpoint and missing checkpoint both stop recovery', (t) => {
  const {options} = setup(t);
  const {checkpointPath} = run(options);
  const envelope = JSON.parse(readFileSync(checkpointPath, 'utf8'));
  envelope.checksum = '0'.repeat(64);
  writeFileSync(checkpointPath, JSON.stringify(envelope));
  assert.throws(() => run(options), /Checkpoint checksum mismatch/);
  writeFileSync(checkpointPath, '{');
  assert.throws(() => run(options), /Invalid checkpoint/);
  unlinkSync(checkpointPath);
  assert.throws(() => run(options), /Checkpoint missing/);
});

test('canonical object keys are stable and arrays retain order', () => {
  assert.equal(canonical({b: 1, a: [2, 1]}), canonical({a: [2, 1], b: 1}));
  assert.notEqual(canonical({a: [2, 1]}), canonical({a: [1, 2]}));
  assert.throws(() => canonical(Number.NaN), /Non-finite/);
});

test('asset change invalidates dependents but preserves unaffected script and storyboard cache', (t) => {
  const {options} = setup(t);
  const original = run(options);
  const revised = run({...options, steps: fixtureSteps({assetVersion: 'paper-v2'})});
  for (const key of ['S01', 'S02']) assert.equal(step(revised, key).cacheHit, true);
  for (const key of ['S03', 'S04', 'S05', 'S06', 'S07']) {
    assert.equal(step(revised, key).cacheHit, false);
    assert.notEqual(step(revised, key).fingerprint, step(original, key).fingerprint);
  }
  assert.equal(step(run(options), 'S07').cacheHit, true);
});

test('input, schema support, and validation policy changes reject stale cache hits', (t) => {
  const {options} = setup(t);
  const original = run(options);
  const script = run({...options, steps: fixtureSteps({script: 'Another script'})});
  assert.notEqual(step(script, 'S01').fingerprint, step(original, 'S01').fingerprint);
  assert.equal(step(script, 'S07').cacheHit, false);
  const schema = run({...options, steps: replace(options.steps, 'S01', () => ({schemaVersions: [2]}))});
  assert.equal(step(schema, 'S01').issue?.kind, 'TECHNICAL');
  const policy = run({...options, policy: 'test-v2'});
  assert.equal(policy.steps.some((item) => item.cacheHit), false);
});

test('upstream executor version invalidates consumers even when the output bytes are identical', (t) => {
  const {options} = setup(t);
  const original = run(options);
  const revised = run({...options, steps: replace(options.steps, 'S01', () => ({version: 'fixture-v2'}))});
  assert.equal(step(revised, 'S01').ref?.sha256, step(original, 'S01').ref?.sha256);
  assert.equal(step(revised, 'S02').cacheHit, false);
  assert.equal(step(revised, 'S07').cacheHit, false);
});

test('execution namespace cannot consume a simulation cache or use fixture executors', (t) => {
  const {options} = setup(t);
  const simulation = run(options);
  const execution = run({...options, mode: 'EXECUTION'});
  assert.notEqual(simulation.checkpointPath, execution.checkpointPath);
  assert.equal(execution.steps.every((item) => item.state === 'BLOCKED' && item.attempts.length === 0), true);
});

test('second alignment can converge, but two mismatches block freeze and QA', (t) => {
  const {options} = setup(t);
  const second = run({...options, steps: fixtureSteps({alignment: 'second'})});
  assert.equal(step(second, 'S06-align-2').state, 'VERIFIED');
  assert.equal(step(second, 'S07').state, 'VERIFIED');
  const never = run({...options, steps: fixtureSteps({alignment: 'never'})});
  assert.equal(step(never, 'S05').state, 'BLOCKED');
  assert.match(step(never, 'S05').issue!.message, /two fixture rounds/);
  assert.equal(step(never, 'S07').attempts.length, 0);
});

test('QA gate rejects production-ready claims in otherwise valid simulation output', (t) => {
  const {options} = setup(t);
  const steps = replace(options.steps, 'S07', (source) => ({
    execute: (ctx) => ({...source.execute(ctx), data: {productionReady: true, render: 'NOT_RUN', visualReview: 'NOT_RUN'}}),
  }));
  const qa = step(run({...options, steps}), 'S07');
  assert.equal(qa.state, 'FAILED');
  assert.match(qa.issue!.message, /production QA/);
  assert.equal(qa.ref, undefined);
});

test('fault after artifact publication preserves RUNNING and resumes with a new attempt', (t) => {
  const {options, root} = setup(t);
  assert.throws(() => run({...options, beforeCheckpoint(key) {
    if (key === 'S02') throw new Error('Controlled interruption');
  }}), /Controlled interruption/);
  const checkpoint = JSON.parse(readFileSync(join(root, 'SIMULATION', 'test', 'checkpoint.json'), 'utf8')).payload;
  assert.equal(checkpoint.history.S02[0].state, 'RUNNING');
  assert.equal(checkpoint.history.S02[0].ref, undefined);
  const resumed = run(options);
  assert.equal(step(resumed, 'S01').cacheHit, true);
  assert.equal(step(resumed, 'S02').cacheHit, false);
  assert.equal(step(resumed, 'S02').attempts[0].error?.kind, 'INTERRUPTED');
  assert.equal(step(resumed, 'S02').attempts.length, 2);
  assert.equal(step(resumed, 'S07').state, 'VERIFIED');
});

test('writer lock blocks overlapping runs sharing the same path', (t) => {
  const {options} = setup(t);
  let seen = false;
  run({...options, beforeCheckpoint(key) {
    if (key !== 'S01') return;
    assert.throws(() => run(options), /EEXIST/);
    seen = true;
  }});
  assert.equal(seen, true);
});

test('temporary executor mode mismatch preserves verified checkpoint and dependent cache', (t) => {
  const {options} = setup(t);
  const initial = run(options);
  const wrongMode = replace(options.steps, 'S03', () => ({
    mode: 'EXECUTION',
    execute: () => assert.fail('Incompatible executor ran'),
  }));
  const blocked = run({...options, steps: wrongMode});
  assert.equal(step(blocked, 'S03').state, 'BLOCKED');
  assert.equal(step(blocked, 'S03').attempts.length, 0);
  assert.notEqual(step(blocked, 'S03').fingerprint, step(initial, 'S03').fingerprint);
  assert.equal(step(blocked, 'S04').state, 'BLOCKED');
  const restored = run(options);
  assert.deepEqual(step(restored, 'S03').ref, step(initial, 'S03').ref);
  assert.equal(step(restored, 'S03').attempts.length, 1);
  assert.equal(step(restored, 'S03').cacheHit, true);
  assert.equal(step(restored, 'S07').cacheHit, true);
});

for (const key of ['toString', 'valueOf', 'hasOwnProperty']) {
  test('checkpoint history and dependency refs support own key ' + key, (t) => {
    const {options} = setup(t);
    const producer = {...options.steps[0], key};
    const consumer: Step = {
      ...options.steps[1], dependencies: [key],
      execute(context) {
        assert.equal(Object.hasOwn(context.refs, key), true);
        assert.equal(Object.hasOwn(context.dependencies, key), true);
        return options.steps[1].execute(context);
      },
      validate: () => {},
    };
    const plan = {...options, steps: [producer, consumer]};
    const initial = run(plan);
    assert.equal(step(initial, key).state, 'VERIFIED');
    assert.equal(step(initial, 'S02').state, 'VERIFIED');
    const resumed = run(plan);
    assert.equal(step(resumed, key).cacheHit, true);
    assert.equal(step(resumed, 'S02').cacheHit, true);
  });
}

for (const field of ['render', 'visualReview'] as const) {
  test('runtime rejects simulated ' + field + ' PASS with a permissive S07 validator', (t) => {
    const {options} = setup(t);
    const steps = replace(options.steps, 'S07', (source) => ({
      execute: (context) => ({
        ...source.execute(context),
        data: {render: 'NOT_RUN', visualReview: 'NOT_RUN', productionReady: false, [field]: 'PASS'},
      }),
      validate: () => {},
    }));
    const result = step(run({...options, steps}), 'S07');
    assert.equal(result.state, 'FAILED');
    assert.equal(result.issue?.kind, 'TECHNICAL');
    assert.equal(result.ref, undefined);
  });
}

test('runtime rejects a nested simulated QA claim outside S07', (t) => {
  const {options} = setup(t);
  const steps = replace(options.steps, 'S01', (source) => ({
    execute: (context) => ({
      ...source.execute(context),
      data: {metadata: [{kind: 'QAReceipt', render: 'PASS'}]},
    }),
    validate: () => {},
  }));
  const result = run({...options, steps});
  assert.equal(step(result, 'S01').state, 'FAILED');
  assert.equal(step(result, 'S02').state, 'BLOCKED');
});

test('S07 EXECUTION fails closed before executor or permissive validator runs', (t) => {
  const {options} = setup(t);
  const [source] = options.steps.filter((candidate) => candidate.key === 'S07');
  let calls = 0;
  const candidate: Step = {
    ...source, mode: 'EXECUTION', dependencies: [],
    execute(context) {
      calls++;
      return {...source.execute(context), data: {productionReady: true, render: 'PASS', visualReview: 'PASS'}};
    },
    validate() {
      calls++;
    },
  };
  const result = step(run({...options, mode: 'EXECUTION', steps: [candidate]}), 'S07');
  assert.equal(calls, 0);
  assert.equal(result.state, 'BLOCKED');
  assert.equal(result.issue?.kind, 'REVIEW');
  assert.match(result.issue!.message, /QA receipt and artifact checksum verifier/);
  assert.equal(result.attempts.length, 0);
  assert.equal(result.ref, undefined);
});
