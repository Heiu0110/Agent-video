import {randomUUID} from 'node:crypto';
import {mkdirSync, readFileSync, renameSync, rmSync, writeFileSync} from 'node:fs';
import {dirname, join} from 'node:path';
import {run} from '../../orchestrator/runtime.ts';
import {createS01, previewReview, verifyArtifact} from './executor.ts';
import {list, object, readManifest, string} from './input.ts';

function save(path: string, text: string): void {
  const temp = path + '.' + randomUUID() + '.tmp';
  try {
    writeFileSync(temp, text, {encoding: 'utf8', flag: 'wx'});
    renameSync(temp, path);
  } finally {
    rmSync(temp, {force: true});
  }
}

function markdown(script: ReturnType<typeof object>): string {
  const blocks = list(script.segments, 'Segments').map((value, index) => {
    const segment = object(value, 'Segment');
    const source = object(segment.sourceRef, 'Source reference');
    const text = string(segment.text, 'Segment text');
    const fence = '`'.repeat((text.match(/`+/g) ?? []).reduce((max, part) => Math.max(max, part.length), 2) + 1);
    const anchor = JSON.stringify(source.key).replace(/[`<>]/g, (char) => '\\u' + char.charCodeAt(0).toString(16).padStart(4, '0'));
    return '## Đoạn ' + (index + 1) + '\n\nNguồn `' + anchor + '`, dòng ' + source.startLine + '–' +
      source.endLine + '\n\n' + fence + 'text\n' + text + '\n' + fence;
  });
  return '# Kịch bản S01\n\nID `' + script.id + '` · Revision ' + script.revision + '\n\n' +
    blocks.join('\n\n') + '\n';
}

function main(args: string[]): void {
  const [manifest, option, ...extra] = args;
  if (!manifest || extra.length) {
    throw new Error('Usage: npm run s01:run -- <manifest.json> [run-id|--review-preview]');
  }
  const input = readManifest(manifest);
  if (option === '--review-preview') {
    console.log(JSON.stringify(previewReview(input), null, 2));
    return;
  }
  const runId = option ?? randomUUID();
  const result = run({root: 'output/orchestrator-runs', runId, mode: 'EXECUTION',
    policy: 's01-source-validation-v2', steps: [createS01(input, runId)]});
  const [step] = result.steps;
  const root = dirname(result.checkpointPath);
  const out = join(root, 'exports', step.ref && step.state === 'VERIFIED' ? step.ref.sha256 : step.fingerprint);
  mkdirSync(out, {recursive: true});
  const report = {mode: result.mode, runId, checkpointPath: result.checkpointPath, step};
  if (step.state === 'VERIFIED' && step.ref) {
    const path = join(root, 'artifacts', step.ref.sha256 + '.json');
    const artifact = verifyArtifact(readFileSync(path), step.ref.sha256);
    const script = object(artifact.data, 'Script');
    save(join(out, 'script.json'), JSON.stringify(script, null, 2) + '\n');
    save(join(out, 'script.md'), markdown(script));
    save(join(out, 'validation-report.json'), JSON.stringify({...report, validation: script.validation,
      issues: script.issues}, null, 2) + '\n');
  } else {
    save(join(out, 'validation-report.json'), JSON.stringify({...report, handoff: {
      ready: false, reason: step.issue?.message ?? step.state,
    }}, null, 2) + '\n');
    process.exitCode = 1;
  }
  console.log(JSON.stringify({...report, outputDirectory: out}, null, 2));
}

try {
  main(process.argv.slice(2));
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
