import {randomUUID} from 'node:crypto';
import {lstatSync, mkdirSync, readFileSync, realpathSync, writeFileSync} from 'node:fs';
import {dirname, join, resolve} from 'node:path';
import {canonical, run, StepError} from '../../orchestrator/runtime.ts';
import {verifyArtifact} from '../s01/executor.ts';
import {list, object, readInput, requireValid, sha256, string} from '../s01/input.ts';
import {createS03, reviewAssets} from './executor.ts';
import {loadAssetRequest} from './input.ts';
import {previews} from './previews.ts';

function comparableReport(bytes: string): string {
  const report = object(JSON.parse(bytes), 'Validation report');
  for (const key of ['checkpointPath', 'outputDirectory']) {
    report[key] = string(report[key], 'Report ' + key).replaceAll('\\', '/');
  }
  return canonical(report);
}

function immutableWrite(path: string, bytes: string, compareReport = false): void {
  try {
    writeFileSync(path, bytes, {encoding: 'utf8', flag: 'wx'});
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
    requireValid(lstatSync(path).isFile(), 'Existing export is not a regular file: ' + path);
    const previous = readFileSync(path);
    requireValid(previous.equals(Buffer.from(bytes)) ||
      (compareReport && comparableReport(previous.toString('utf8')) === comparableReport(bytes)),
    'Existing export bytes differ: ' + path);
  }
}

try {
  const [manifest, option, ...extra] = process.argv.slice(2);
  if (!manifest || extra.length) throw new Error('Usage: npm run s03:run -- <request.json> [run-id|--review-preview]');
  const input = loadAssetRequest(manifest);
  if (option === '--review-preview') {
    console.log(JSON.stringify(reviewAssets(input), null, 2));
  } else {
    const runId = option ?? randomUUID();
    const result = run({root: 'output/orchestrator-runs', runId, mode: 'EXECUTION',
      policy: 's03-visual-review-v1', steps: [createS03(input, runId)]});
    const [step] = result.steps;
    const root = dirname(result.checkpointPath);
    const outputDirectory = join(root, 'exports', step.ref && step.state === 'VERIFIED' ? step.ref.sha256 : step.fingerprint);
    mkdirSync(outputDirectory, {recursive: true});
    requireValid(realpathSync(outputDirectory) === resolve(outputDirectory), 'Export directory resolves outside its expected path');
    const report = {mode: result.mode, runId, step, checkpointPath: result.checkpointPath, outputDirectory};
    const json = (name: string, value: unknown) => immutableWrite(join(outputDirectory, name),
      JSON.stringify(value, null, 2) + '\n', name === 'validation-report.json');
    if (step.state === 'VERIFIED' && step.ref) {
      const payload = object(verifyArtifact(readFileSync(join(root, 'artifacts', step.ref.sha256 + '.json')),
        step.ref.sha256).data, 'S03 artifact');
      const board = object(payload.manifest, 'Manifest');
      const files = object(payload.visualFiles, 'Vector data');
      mkdirSync(join(outputDirectory, 'vectors'), {recursive: true});
      requireValid(realpathSync(join(outputDirectory, 'vectors')) === resolve(outputDirectory, 'vectors'), 'Invalid vector directory');
      for (const value of list(board.assets, 'Assets')) {
        const info = object(value, 'Asset file');
        const path = string(info.path, 'Asset path');
        requireValid(/^vectors\/[a-z][a-z0-9-]*\.svg$/.test(path), 'Invalid vector output path');
        const svg = string(files[path], 'SVG file');
        requireValid(sha256(svg) === info.sha256, 'SVG payload checksum mismatch');
        immutableWrite(join(outputDirectory, path), svg);
        requireValid(sha256(readInput(outputDirectory, path)) === info.sha256, 'SVG disk checksum mismatch');
      }
      const preview = reviewAssets(input);
      for (const [path, svg] of Object.entries(previews(preview.content, files as Record<string, string>))) {
        immutableWrite(join(outputDirectory, path), svg);
      }
      json('asset-manifest.json', board);
      json('review-preview.json', preview);
      // Separate per-invocation cache metadata from the pinned evidence on disk.
      const {cacheHit: _cacheHit, ...pinnedStep} = step;
      json('validation-report.json', {...report, step: pinnedStep, validation: board.validation,
        svgFilesVerified: list(board.assets, 'Assets').length});
      const description = ['# S03 Asset Manifest', '', 'ID: ' + board.id, 'Revision: ' + board.revision,
        'Review fingerprint: ' + preview.fingerprint, '', '## Shot states', '',
        ...preview.content.shots.map(({label, sceneRef, shotRef, file}) =>
          '- ' + sceneRef.key + '/' + shotRef.key + ' · ' + label + ' · ' + file.path),
        '', '## Checks', '', 'Technical: PASS', 'Rig/motion and pixel lock: NOT_RUN',
        'Visual review: ' + object(board.validation, 'Validation').visualQuality].join('\n') + '\n';
      immutableWrite(join(outputDirectory, 'asset-manifest.md'), description);
    } else {
      const {cacheHit: _cacheHit, ...pinnedStep} = step;
      json('validation-report.json', {...report, step: pinnedStep});
      process.exitCode = 1;
    }
    console.log(JSON.stringify(report, null, 2));
  }
} catch (error) {
  const message = error instanceof Error ? error.message : String(error);
  if (error instanceof StepError && error.kind === 'REVIEW') console.log(JSON.stringify({state: 'BLOCKED', issue: message}));
  else console.error(message);
  process.exitCode = 1;
}
