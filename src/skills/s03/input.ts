import {readFileSync, realpathSync} from 'node:fs';
import {dirname, join} from 'node:path';
import {StepError} from '../../orchestrator/runtime.ts';
import {object, readInput, requireValid, sha256, string, list} from '../s01/input.ts';
import {loadPinnedArtifact} from '../s02/input.ts';
import {validateStoryboardHandoff} from '../s02/executor.ts';

export function loadAssetRequest(path: string) {
  const real = realpathSync(path);
  const root = dirname(real);
  const parse = (bytes: Buffer) => JSON.parse(new TextDecoder('utf-8', {fatal: true}).decode(bytes));
  const request = object(parse(readFileSync(real)), 'S03 request');
  const {document, ref, fingerprint} = (() => {
    try {
      const {document, ref} = loadPinnedArtifact(root, request.storyboard, 'S02', 'Storyboard', 1);
      const fingerprint = validateStoryboardHandoff(document);
      requireValid(object(request.storyboard, 'Storyboard pin').reviewFingerprint === fingerprint,
        'Storyboard review fingerprint pin mismatch');
      return {document, ref, fingerprint};
    } catch (error) {
      throw new StepError('REVIEW', 'S03 input blocked: ' + (error as Error).message);
    }
  })();
  const previous = request.previous === undefined ? null : (() => {
    const pin = object(request.previous, 'Previous manifest pin');
    const file = string(pin.file, 'Previous manifest file');
    const bytes = readInput(root, file);
    const checksum = sha256(bytes);
    requireValid(checksum === pin.sha256, 'Previous manifest checksum mismatch');
    const document = object(parse(bytes), 'Previous manifest');
    const content = object(document.reviewContent, 'Previous review content');
    for (const item of list(content.files, 'Previous files')) {
      const entry = object(item, 'Previous file');
      const relative = string(entry.path, 'Previous asset path');
      requireValid(/^vectors\/[a-z][a-z0-9-]*\.svg$/.test(relative), 'Invalid previous asset path');
      const data = readInput(root, join(dirname(file), relative).replaceAll('\\', '/'));
      requireValid(sha256(data) === entry.sha256, 'Previous asset file checksum mismatch: ' + relative);
    }
    return {document, sha256: checksum};
  })();
  return {board: object(document.storyboard, 'Storyboard body'), storyboardRef: {...ref, reviewFingerprint: fingerprint},
    design: object(request.design, 'Asset design'), previous, approval: request.approval ?? null};
}
