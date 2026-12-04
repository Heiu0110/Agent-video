import {randomUUID} from 'node:crypto';
import {mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {dirname, join} from 'node:path';
import {run} from '../../orchestrator/runtime.ts';
import {verifyArtifact} from '../s01/executor.ts';
import {object} from '../s01/input.ts';
import {createS02, reviewPreview} from './executor.ts';
import {loadStoryboardRequest} from './input.ts';

type Preview = ReturnType<typeof reviewPreview>;
const escape = (text: string) => text.replace(/[&<>]/g, (char) => ({'&': '&amp;', '<': '&lt;', '>': '&gt;'}[char]!))
  .replace(/[\\`*_{}\[\]()#+!|]/g, '\\$&').replace(/\r?\n/g, ' ');

function markdown(preview: Preview, quality: string): string {
  const board = preview.content.storyboard;
  const lines = ['# ' + escape(board.title), '', 'Quality: ' + quality, '', 'Review fingerprint: `' + preview.fingerprint + '`'];
  const time = (ms: number) => String(ms / 1000);
  for (const scene of board.scenes) {
    lines.push('', '## Scene ' + scene.order + ' — ' + escape(scene.title));
    for (const shot of scene.shots) {
      lines.push('', '### Shot ' + shot.order + ' · ' + time(shot.startMs) + '–' + time(shot.endMs) + ' giây', '',
        '- Bố cục: ' + escape(shot.direction.composition), '- Khung hình: ' + escape(shot.direction.framing),
        '- Nhịp: ' + escape(shot.direction.pacing));
      for (const [label, details] of [['Hành động', shot.action], ['Bối cảnh', shot.setting],
        ['Camera', shot.camera], ['Âm thanh', shot.audio]] as const) {
        for (const item of details) lines.push('- ' + label + ' [' + item.basis + ']: ' + escape(item.text));
      }
      lines.push('- Asset: ' + shot.assetKeys.map(escape).join(', '),
        '- Nguồn: ' + shot.sourceRefs.map(({key}) => escape(key)).join(', '));
    }
  }
  lines.push('', '## Asset requirements', '');
  for (const asset of board.assets) lines.push('- ' + escape(asset.key + ' [' + asset.category + ' / ' + asset.basis + '] ' + asset.requirement));
  lines.push('', '## Chỉ dẫn nguồn và vấn đề review', '');
  for (const item of board.constraints) lines.push('- ' + escape(item.text));
  for (const issue of board.issues) lines.push('- ' + escape(issue.disposition + ' · ' + issue.owner + ' · ' + issue.text));
  return lines.join('\n') + '\n';
}

try {
  const [manifest, option, ...extra] = process.argv.slice(2);
  if (!manifest || extra.length) throw new Error('Usage: npm run s02:run -- <manifest.json> [run-id|--review-preview]');
  const input = loadStoryboardRequest(manifest);
  if (option === '--review-preview') {
    console.log(JSON.stringify(reviewPreview(input), null, 2));
  } else {
    const runId = option ?? randomUUID();
    const result = run({root: 'output/orchestrator-runs', runId, mode: 'EXECUTION',
      policy: 's02-human-review-v1', steps: [createS02(input, runId)]});
    const [step] = result.steps;
    const root = dirname(result.checkpointPath);
    const outputDirectory = join(root, 'exports', step.ref && step.state === 'VERIFIED' ? step.ref.sha256 : step.fingerprint);
    mkdirSync(outputDirectory, {recursive: true});
    const report = {mode: result.mode, runId, checkpointPath: result.checkpointPath, step, outputDirectory};
    const save = (file: string, value: unknown) =>
      writeFileSync(join(outputDirectory, file), JSON.stringify(value, null, 2) + '\n', 'utf8');
    if (step.state === 'VERIFIED' && step.ref) {
      const artifact = verifyArtifact(readFileSync(join(root, 'artifacts', step.ref.sha256 + '.json')), step.ref.sha256);
      const board = object(artifact.data, 'Storyboard');
      const validation = object(board.validation, 'Validation');
      const preview = reviewPreview(input);
      save('storyboard.json', board);
      save('review-preview.json', preview);
      writeFileSync(join(outputDirectory, 'storyboard.md'), markdown(preview, String(validation.quality)), 'utf8');
      save('validation-report.json', {...report, validation});
    } else {
      save('validation-report.json', {...report, handoff: {ready: false, reason: step.issue?.message ?? step.state}});
      process.exitCode = 1;
    }
    console.log(JSON.stringify(report, null, 2));
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
