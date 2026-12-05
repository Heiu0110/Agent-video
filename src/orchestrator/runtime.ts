import {createHash, randomUUID} from 'node:crypto';
import {
  closeSync, fsyncSync, mkdirSync, openSync, readdirSync, readFileSync, renameSync, unlinkSync, writeFileSync,
} from 'node:fs';
import {join} from 'node:path';

export type Json = null | boolean | number | string | Json[] | {[key: string]: Json};
export type Mode = 'SIMULATION' | 'EXECUTION';
type State = 'PENDING' | 'RUNNING' | 'BLOCKED' | 'FAILED' | 'VERIFIED' | 'SKIPPED';
type ErrorKind = 'TRANSIENT' | 'PERMANENT' | 'TECHNICAL' | 'REVIEW' | 'INTERRUPTED' | 'DEPENDENCY';
type SkillId = 'S01' | 'S02' | 'S03' | 'S04' | 'S05' | 'S06' | 'S07';

export class StepError extends Error {
  readonly kind: ErrorKind;

  constructor(kind: ErrorKind, message: string) {
    super(message);
    this.kind = kind;
  }
}

export type Ref = {kind: string; id: string; revision: number; sha256: string};
export type Artifact = {
  kind: string;
  id: string;
  revision: number;
  schemaVersion: number;
  provenance: {mode: Mode; inputs: Record<string, Ref>};
  data: Json;
};
type Context = {
  mode: Mode;
  input: Json;
  dependencies: Readonly<Record<string, Artifact>>;
  refs: Readonly<Record<string, Ref>>;
  attempt: number;
};
export type Step = {
  key: string;
  skillId: SkillId;
  version: string;
  mode: Mode;
  schemaVersions: readonly number[];
  kind: string;
  dependencies: readonly string[];
  allowSkipped?: readonly string[];
  retrySafe: boolean;
  input: Json;
  shouldSkip?: (context: Context) => string | undefined;
  execute: (context: Context) => Artifact;
  validate: (artifact: Artifact, context: Context) => void;
  verifyRenderReceipt?: (artifact: Artifact) => void;
};

type Problem = {kind: ErrorKind; message: string};
type Attempt = {number: number; startedAt: string; endedAt?: string; error?: Problem};
type RecordEntry = {
  fingerprint: string;
  state: State;
  attempts: Attempt[];
  ref?: Ref;
  issue?: Problem;
  skipReason?: string;
};
type Checkpoint = {
  version: 1;
  runId: string;
  mode: Mode;
  history: Record<string, RecordEntry[]>;
};
type Options = {
  root: string;
  runId: string;
  mode: Mode;
  steps: readonly Step[];
  policy: string;
  sleep?: (ms: number) => void;
  beforeCheckpoint?: (step: string) => void;
};

export function canonical(value: Json): string {
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  if (value !== null && typeof value === 'object') {
    return '{' + Object.keys(value).sort().map((key) =>
      JSON.stringify(key) + ':' + canonical(value[key]),
    ).join(',') + '}';
  }
  if (typeof value === 'number' && !Number.isFinite(value)) throw new Error('Non-finite JSON number');
  if (value === undefined) throw new Error('Undefined is not JSON');
  return JSON.stringify(value);
}

function hash(bytes: string | Buffer): string {
  return createHash('sha256').update(bytes).digest('hex');
}

function check(condition: unknown, reason: string): asserts condition {
  if (!condition) throw new StepError('TECHNICAL', reason);
}

function safeName(name: string): boolean {
  return /^[a-zA-Z0-9][a-zA-Z0-9_-]*$/.test(name) &&
    !/^(con|prn|aux|nul|com[0-9]|lpt[0-9]|constructor|prototype)$/i.test(name);
}

const digestPattern = /^[0-9a-f]{64}$/;
const states = new Set(['PENDING', 'RUNNING', 'BLOCKED', 'FAILED', 'VERIFIED', 'SKIPPED']);
const attemptLimit = 3;
const retryDelay = [2_000, 8_000];
const pause = (ms: number) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

function publish(path: string, bytes: string): void {
  const temporary = path + '.' + randomUUID() + '.tmp';
  const fd = openSync(temporary, 'wx');
  try {
    try {
      writeFileSync(fd, bytes);
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
    renameSync(temporary, path);
  } catch (error) {
    unlinkSync(temporary);
    throw error;
  }
}

function loadCheckpoint(path: string, artifactDirectory: string, runId: string, mode: Mode): Checkpoint {
  let bytes: string;
  try {
    bytes = readFileSync(path, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      check(readdirSync(artifactDirectory).length === 0, 'Checkpoint missing for existing artifacts');
      return {version: 1, runId, mode, history: {}};
    }
    throw error;
  }
  try {
    const {payload, checksum} = JSON.parse(bytes);
    check(hash(canonical(payload)) === checksum, 'Checkpoint checksum mismatch');
    const checkpoint = payload as Checkpoint;
    check(checkpoint.version === 1 && checkpoint.runId === runId && checkpoint.mode === mode &&
      checkpoint.history && typeof checkpoint.history === 'object' && !Array.isArray(checkpoint.history),
    'Checkpoint schema, run ID or mode mismatch');
    for (const [key, entries] of Object.entries(checkpoint.history)) {
      check(safeName(key) && Array.isArray(entries), 'Invalid checkpoint history');
      const fingerprints = new Set<string>();
      for (const entry of entries) {
        check(digestPattern.test(entry.fingerprint) && !fingerprints.has(entry.fingerprint) &&
          states.has(entry.state) && Array.isArray(entry.attempts) && entry.attempts.length <= attemptLimit,
        'Invalid checkpoint step');
        fingerprints.add(entry.fingerprint);
        check(entry.attempts.every((attempt, index) => attempt.number === index + 1 &&
          typeof attempt.startedAt === 'string' &&
          (typeof attempt.endedAt === 'string' || (entry.state === 'RUNNING' && index === entry.attempts.length - 1))),
        'Invalid attempt history');
        if (entry.state === 'RUNNING') {
          check(entry.attempts.length > 0 && !entry.attempts.at(-1)?.endedAt, 'Invalid RUNNING attempt');
        }
        if (entry.state === 'VERIFIED') check(entry.ref && digestPattern.test(entry.ref.sha256), 'Missing artifact ref');
        if (entry.state === 'SKIPPED') check(entry.skipReason, 'Missing skip reason');
      }
    }
    return checkpoint;
  } catch (error) {
    throw new StepError('TECHNICAL', 'Invalid checkpoint: ' + (error as Error).message);
  }
}

function problem(error: unknown): Problem {
  return {
    kind: error instanceof StepError ? error.kind : 'PERMANENT',
    message: error instanceof Error ? error.message : String(error),
  };
}

function refFor(artifact: Artifact, sha256: string): Ref {
  return {kind: artifact.kind, id: artifact.id, revision: artifact.revision, sha256};
}

function validateSimulationData(data: Json): void {
  if (data === null || typeof data !== 'object') return;
  if (!Array.isArray(data)) {
    check(data.kind !== 'QAReceipt' && !Object.hasOwn(data, 'qaReceipt') &&
      data.productionReady !== true && data.render !== 'PASS' && data.visualReview !== 'PASS',
    'Simulation cannot issue production QA evidence');
  }
  for (const child of Object.values(data)) validateSimulationData(child);
}

function validate(step: Step, artifact: Artifact, context: Context): void {
  check(artifact && artifact.kind === step.kind && typeof artifact.id === 'string' &&
    safeName(artifact.id) && Number.isSafeInteger(artifact.revision) && artifact.revision > 0 &&
    step.schemaVersions.includes(artifact.schemaVersion), 'Invalid artifact kind, ID, revision or schema');
  check(artifact.provenance?.mode === context.mode &&
    canonical(artifact.provenance.inputs) === canonical({...context.refs}), 'Invalid mode or dependency refs');
  check(Object.hasOwn(artifact, 'data'), 'Missing artifact data');
  if (context.mode === 'SIMULATION') {
    check(artifact.kind !== 'QAReceipt', 'Simulation cannot issue production QA evidence');
    validateSimulationData(artifact.data);
  }
  if (context.mode === 'SIMULATION' && step.skillId === 'S07') {
    const summary = {productionReady: false, render: 'NOT_RUN', visualReview: 'NOT_RUN'};
    check(artifact.kind === 'SimulationSummary' && canonical(artifact.data) === canonical(summary),
    'Simulation cannot issue production QA evidence');
  }
  step.validate(structuredClone(artifact), structuredClone(context));
  if (step.skillId === 'S07' && context.mode === 'EXECUTION') {
    step.verifyRenderReceipt!(structuredClone(artifact));
  }
}

function order(steps: readonly Step[]): Step[] {
  const remaining = new Map<string, Step>();
  for (const step of steps) {
    check(safeName(step.key) && !remaining.has(step.key) && step.version && step.schemaVersions.length > 0,
      'Invalid or duplicate registry step');
    check(step.allowSkipped?.every((key) => step.dependencies.includes(key)) ?? true, 'Invalid skip exception');
    remaining.set(step.key, step);
  }
  const sorted: Step[] = [];
  const ready = new Set<string>();
  while (remaining.size) {
    const next = [...remaining.values()].find((step) => step.dependencies.every((key) => ready.has(key)));
    check(next, 'Registry contains a dependency cycle or unknown dependency');
    sorted.push(next);
    ready.add(next.key);
    remaining.delete(next.key);
  }
  return sorted;
}

export function run(options: Options) {
  check(safeName(options.runId) && ['SIMULATION', 'EXECUTION'].includes(options.mode), 'Invalid run ID or mode');
  const steps = order(options.steps);
  const directory = join(options.root, options.mode, options.runId);
  const artifactDirectory = join(directory, 'artifacts');
  const checkpointPath = join(directory, 'checkpoint.json');
  const lockPath = join(directory, 'writer.lock');
  mkdirSync(artifactDirectory, {recursive: true});
  const lock = openSync(lockPath, 'wx');
  try {
    writeFileSync(lock, String(process.pid));
    const checkpoint = loadCheckpoint(checkpointPath, artifactDirectory, options.runId, options.mode);
    const save = () => {
      const payload = canonical(checkpoint);
      publish(checkpointPath, canonical({payload: checkpoint, checksum: hash(payload)}));
    };
    const results = new Map<string, {entry: RecordEntry; artifact?: Artifact; cacheHit: boolean}>();
    for (const entries of Object.values(checkpoint.history)) {
      for (const entry of entries) {
        if (entry.state !== 'RUNNING') continue;
        entry.state = 'FAILED';
        entry.issue = {kind: 'INTERRUPTED', message: 'Previous attempt stopped before checkpoint publication'};
        Object.assign(entry.attempts.at(-1)!, {endedAt: new Date().toISOString(), error: entry.issue});
        save();
      }
    }

    for (const step of steps) {
      const dependencies: Record<string, Artifact> = Object.create(null);
      const refs: Record<string, Ref> = Object.create(null);
      const skips: Record<string, string> = Object.create(null);
      const blocked = step.dependencies.filter((key) => {
        const upstream = results.get(key)!;
        if (upstream.entry.state === 'VERIFIED' && upstream.entry.ref && upstream.artifact) {
          dependencies[key] = structuredClone(upstream.artifact);
          refs[key] = {...upstream.entry.ref};
          return false;
        }
        if (upstream.entry.state === 'SKIPPED' && step.allowSkipped?.includes(key) && upstream.entry.skipReason) {
          skips[key] = upstream.entry.skipReason;
          return false;
        }
        return true;
      });
      const executorUnavailable = step.mode !== options.mode;
      const qaUnavailable = step.skillId === 'S07' && options.mode === 'EXECUTION' &&
        (step.kind !== 'RenderArtifact' || !step.verifyRenderReceipt);
      const fingerprint = hash(canonical({
        runtime: 1, key: step.key, skillId: step.skillId, version: step.version, kind: step.kind,
        schemas: [...step.schemaVersions], mode: options.mode, policy: options.policy, input: step.input,
        // Matching executor mode is already encoded by mode. Preserve existing compatible fingerprints.
        ...(executorUnavailable ? {executorMode: step.mode} : {}),
        ...(qaUnavailable ? {productionQa: 'UNAVAILABLE'} : {}),
        dependencies: step.dependencies.map((key) => ({key, fingerprint: results.get(key)!.entry.fingerprint})),
        refs, skips, blocked,
      }));
      const entries = Object.hasOwn(checkpoint.history, step.key)
        ? checkpoint.history[step.key]
        : (checkpoint.history[step.key] = []);
      let entry = entries.find((candidate) => candidate.fingerprint === fingerprint);
      if (!entry) {
        entry = {fingerprint, state: 'PENDING', attempts: []};
        entries.push(entry);
      }
      results.set(step.key, {entry, cacheHit: false});
      const context: Context = {mode: options.mode, input: step.input, dependencies, refs, attempt: 0};

      if (blocked.length || executorUnavailable || qaUnavailable) {
        entry.state = 'BLOCKED';
        if (blocked.length) {
          entry.issue = {kind: 'DEPENDENCY', message: 'Upstream unavailable: ' + blocked.join(', ')};
        } else if (executorUnavailable) {
          entry.issue = {kind: 'DEPENDENCY', message: 'Executor unavailable for ' + options.mode};
        } else {
          entry.issue = {kind: 'REVIEW', message: 'S07 EXECUTION requires a QA receipt and artifact checksum verifier'};
        }
        save();
        continue;
      }

      if (entry.state === 'VERIFIED') {
        try {
          const ref = entry.ref!;
          const bytes = readFileSync(join(artifactDirectory, ref.sha256 + '.json'));
          check(hash(bytes) === ref.sha256, 'Artifact checksum mismatch');
          const artifact: Artifact = JSON.parse(bytes.toString('utf8'));
          validate(step, artifact, context);
          check(canonical(refFor(artifact, ref.sha256)) === canonical(ref), 'Artifact ref mismatch');
          results.set(step.key, {entry, artifact, cacheHit: true});
        } catch (error) {
          entry.state = 'FAILED';
          entry.issue = {kind: 'TECHNICAL', message: 'Invalid saved artifact: ' + problem(error).message};
          save();
        }
        continue;
      }

      const skipReason = step.shouldSkip?.(context);
      if (skipReason) {
        entry.state = 'SKIPPED';
        entry.skipReason = skipReason;
        save();
        continue;
      }

      while (entry.attempts.length < attemptLimit) {
        if (entry.attempts.length) {
          const prior = entry.issue?.kind;
          if (!step.retrySafe || (prior !== 'TRANSIENT' && prior !== 'INTERRUPTED')) break;
          if (prior === 'TRANSIENT') (options.sleep ?? pause)(retryDelay[entry.attempts.length - 1]);
        }
        const attempt = {number: entry.attempts.length + 1, startedAt: new Date().toISOString()} as Attempt;
        entry.attempts.push(attempt);
        entry.state = 'RUNNING';
        delete entry.issue;
        save();
        const attemptContext = {...context, attempt: attempt.number};
        let artifact: Artifact;
        let bytes: string;
        try {
          artifact = step.execute(structuredClone(attemptContext));
          try {
            validate(step, artifact, attemptContext);
            bytes = canonical(artifact);
          } catch (error) {
            if (error instanceof StepError) throw error;
            throw new StepError('TECHNICAL', problem(error).message);
          }
        } catch (error) {
          entry.issue = problem(error);
          entry.state = entry.issue.kind === 'REVIEW' ? 'BLOCKED' : 'FAILED';
          attempt.error = entry.issue;
          attempt.endedAt = new Date().toISOString();
          save();
          continue;
        }
        const ref = refFor(artifact, hash(bytes));
        publish(join(artifactDirectory, ref.sha256 + '.json'), bytes);
        options.beforeCheckpoint?.(step.key);
        attempt.endedAt = new Date().toISOString();
        entry.ref = ref;
        entry.state = 'VERIFIED';
        save();
        results.set(step.key, {entry, artifact, cacheHit: false});
        break;
      }
    }
    return {
      mode: options.mode,
      checkpointPath,
      steps: [...results].map(([key, {entry, cacheHit}]) => ({key, ...entry, cacheHit})),
    };
  } finally {
    closeSync(lock);
    unlinkSync(lockPath);
  }
}
