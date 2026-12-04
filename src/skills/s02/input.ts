import {readFileSync, realpathSync} from 'node:fs';
import {dirname, join} from 'node:path';
import {canonical} from '../../orchestrator/runtime.ts';
import type {Json} from '../../orchestrator/runtime.ts';
import {validateScriptHandoff, verifyArtifact} from '../s01/executor.ts';
import {object, readInput, requireValid, sha256, string} from '../s01/input.ts';

export const digestPattern = /^[a-f0-9]{64}$/;
export const uuidPattern = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
export const revisionValid = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
export const equal = (a: Json, b: Json) => canonical(a) === canonical(b);
const parse = (bytes: Buffer) => JSON.parse(new TextDecoder('utf-8', {fatal: true}).decode(bytes));

export function loadStoryboardRequest(path: string) {
  const real = realpathSync(path);
  const root = dirname(real);
  const manifest = object(parse(readFileSync(real)), 'S02 manifest');
  const pin = object(manifest.script, 'Script pin');
  const id = string(pin.id, 'Script ID');
  const revision = pin.revision;
  const exportSha256 = string(pin.exportSha256, 'Script export SHA-256');
  const artifactSha256 = string(pin.artifactSha256, 'Script artifact SHA-256');
  requireValid(uuidPattern.test(id) && revisionValid(revision) && digestPattern.test(exportSha256) &&
    digestPattern.test(artifactSha256), 'Invalid script pin');
  const scriptBytes = readInput(root, string(pin.file, 'Script export file'));
  requireValid(sha256(scriptBytes) === exportSha256, 'Script export checksum mismatch');
  const script = object(parse(scriptBytes), 'Script export');
  requireValid(script.id === id && script.revision === revision, 'Script ID or revision mismatch');
  const checkpointFile = string(pin.checkpoint, 'S01 checkpoint');
  const checkpoint = object(parse(readInput(root, checkpointFile)), 'Checkpoint envelope');
  const payload = object(checkpoint.payload, 'Checkpoint payload');
  const runId = string(payload.runId, 'S01 run ID');
  requireValid(payload.version === 1 && payload.mode === 'EXECUTION' &&
    /^[a-zA-Z0-9][a-zA-Z0-9_-]*$/.test(runId) &&
    sha256(canonical(payload)) === checkpoint.checksum, 'Invalid S01 checkpoint or checksum');
  const history = object(payload.history, 'Checkpoint history').S01;
  const ref = {kind: 'Script', id, revision, sha256: artifactSha256};
  requireValid(Array.isArray(history) && history.some((value) => {
    const entry = object(value, 'S01 checkpoint entry');
    return entry.state === 'VERIFIED' && entry.ref !== undefined && equal(entry.ref, ref);
  }), 'Script pin has no VERIFIED S01 checkpoint');
  const artifactFile = join(dirname(checkpointFile), 'artifacts', artifactSha256 + '.json').replaceAll('\\', '/');
  const artifact = verifyArtifact(readInput(root, artifactFile), artifactSha256);
  requireValid(artifact.kind === 'Script' && artifact.schemaVersion === 2 && artifact.id === id &&
    artifact.revision === revision && artifact.provenance?.mode === 'EXECUTION' &&
    equal(artifact.provenance.inputs, {}) && equal(artifact.data, script), 'Script artifact and export disagree');
  validateScriptHandoff(script);
  const previous = manifest.previous === undefined ? null : (() => {
    const pin = object(manifest.previous, 'Previous storyboard pin');
    const bytes = readInput(root, string(pin.file, 'Previous storyboard file'));
    const checksum = sha256(bytes);
    requireValid(checksum === pin.sha256, 'Previous storyboard checksum mismatch');
    return {sha256: checksum, document: object(parse(bytes), 'Previous storyboard')};
  })();
  return {script, scriptRef: {...ref, exportSha256, runId}, plan: object(manifest.plan, 'Plan'),
    approval: manifest.approval ?? null, previous};
}
