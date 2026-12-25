import {createHash} from 'node:crypto';
import {readFileSync, realpathSync, statSync} from 'node:fs';
import {dirname, extname, isAbsolute, relative, resolve, sep} from 'node:path';
import {StepError} from '../../orchestrator/runtime.ts';
import type {Json} from '../../orchestrator/runtime.ts';

export type Source = {
  key: string;
  format: 'text' | 'txt' | 'md';
  locator: string;
  sha256: string;
  originalText: string;
  segmentKeys: string[] | null;
  segmentBoundaries?: number[];
};

export const sha256 = (value: string | Buffer) => createHash('sha256').update(value).digest('hex');

export function requireValid(condition: unknown, message: string): asserts condition {
  if (!condition) throw new StepError('TECHNICAL', message);
}

export function object(value: unknown, label: string): Record<string, Json> {
  requireValid(value && typeof value === 'object' && !Array.isArray(value), label + ' must be an object');
  return value as Record<string, Json>;
}

export function list(value: unknown, label: string): Json[] {
  requireValid(Array.isArray(value), label + ' must be an array');
  return value;
}

export function string(value: unknown, label: string): string {
  requireValid(typeof value === 'string' && value.trim().length > 0, label + ' must be a nonempty string');
  return value;
}

function decode(bytes: Buffer): string {
  return new TextDecoder('utf-8', {fatal: true, ignoreBOM: true}).decode(bytes);
}

function normalize(text: string): string {
  return text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
}

function childOf(root: string, path: string): boolean {
  const local = relative(root, path);
  return local !== '' && !isAbsolute(local) && local !== '..' && !local.startsWith('..' + sep);
}

export function readInput(root: string, locator: string): Buffer {
  requireValid(!isAbsolute(locator) && !/[:\\]/.test(locator) &&
    !locator.split('/').includes('..'), 'Input paths must stay inside the manifest directory');
  const path = resolve(root, locator);
  requireValid(childOf(root, path), 'Input path escapes the manifest directory');
  const real = realpathSync(path);
  requireValid(childOf(root, real) && statSync(real).isFile(), 'Input must be a file inside the manifest directory');
  return readFileSync(real);
}

export function readManifest(path: string) {
  const manifest = realpathSync(path);
  const root = dirname(manifest);
  const spec = object(JSON.parse(normalize(decode(readFileSync(manifest)))), 'Manifest');
  const seen = new Set<string>();
  const sources = list(spec.sources, 'sources').map((value): Source => {
    const entry = object(value, 'Source');
    const key = string(entry.key, 'Source key');
    requireValid(!seen.has(key), 'Duplicate source key: ' + key);
    seen.add(key);
    const segmentKeys = entry.segmentKeys === undefined ? null :
      list(entry.segmentKeys, 'segmentKeys').map((item) => string(item, 'Segment key'));
    const inline = Object.hasOwn(entry, 'text');
    requireValid(inline !== Object.hasOwn(entry, 'file'), 'Provide text or file for ' + key);
    const locator = inline ? key : string(entry.file, 'Source file');
    const extension = extname(locator).toLowerCase();
    requireValid(inline || extension === '.txt' || extension === '.md', 'Source file must be TXT or Markdown');
    const text = entry.text;
    requireValid(!inline || typeof text === 'string', 'Inline text must be a string');
    const bytes = inline ? Buffer.from(text as string, 'utf8') : readInput(root, locator);
    const originalText = inline ? text as string : decode(bytes);
    requireValid(!inline || decode(bytes) === originalText, 'Inline text must be valid Unicode');
    const checksum = sha256(bytes);
    requireValid(entry.sha256 === undefined || entry.sha256 === checksum, 'Source checksum mismatch: ' + key);
    const boundaries=entry.segmentBoundaries===undefined?undefined:list(entry.segmentBoundaries,'Source segment boundaries').map(value=>{
      requireValid(typeof value==='number','Source segment boundary must be a number');
      return value;
    });
    return {key, format: inline ? 'text' : extension === '.md' ? 'md' : 'txt', locator, sha256: checksum,
      originalText, segmentKeys,...(boundaries===undefined?{}:{segmentBoundaries:boundaries})};
  });
  requireValid(sources.length > 0, 'At least one source is required');
  const prior = spec.previous === undefined ? null : object(spec.previous, 'Previous script');
  const previous = prior && (() => {
    const bytes = readInput(root, string(prior.file, 'Previous script file'));
    const checksum = sha256(bytes);
    requireValid(prior.sha256 === checksum, 'Previous script checksum mismatch');
    return {sha256: checksum, script: object(JSON.parse(normalize(decode(bytes))), 'Previous script')};
  })();
  requireValid(spec.requireSemanticReview === undefined || typeof spec.requireSemanticReview === 'boolean',
    'requireSemanticReview must be a boolean');
  return {sources, previous, analysis: spec.analysis ?? null, lineage: list(spec.lineage ?? [], 'lineage'),
    requireSemanticReview: spec.requireSemanticReview === true};
}

export function normalizeSource(source: Source) {
  if(source.segmentBoundaries!==undefined){
    const text=normalize(source.originalText),boundaries=source.segmentBoundaries;
    let prior=0;
    requireValid(boundaries.length>0&&boundaries.length<=2000,'Invalid explicit source segmentation');
    for(const at of boundaries){
      requireValid(Number.isSafeInteger(at)&&at>prior&&at<text.length&&
        !(/[\uD800-\uDBFF]/u.test(text[at-1])&&/[\uDC00-\uDFFF]/u.test(text[at])),
        'Source segment boundaries must be ordered interior character offsets');
      prior=at;
    }
    requireValid(source.segmentKeys===null||source.segmentKeys.length===boundaries.length+1,
      'segmentKeys must match the number of explicit blocks');
    const starts=[0,...boundaries],ends=[...boundaries,text.length];
    return starts.map((start,index)=>{
      const block=text.slice(start,ends[index]);
      requireValid(block.trim().length>0,'Explicit source segment is empty');
      return {startLine:text.slice(0,start).split('\n').length,
        endLine:text.slice(0,ends[index]).trimEnd().split('\n').length,text:block.trim(),
        key:canonicalKey(source,index),sourceKey:source.key,sourceSha256:source.sha256};
    });
  }
  const lines = normalize(source.originalText).split('\n');
  const blocks: {startLine: number; endLine: number; text: string}[] = [];
  let start = 0;
  for (let index = 0; index <= lines.length; index++) {
    const line = lines[index];
    if (line !== undefined && line.trim() !== '') continue;
    if (index > start) blocks.push({startLine: start + 1, endLine: index, text: lines.slice(start, index).join('\n')});
    start = index + 1;
  }
  requireValid(blocks.length > 0, 'Empty source: ' + source.key);
  requireValid(source.segmentKeys === null || source.segmentKeys.length === blocks.length,
    'segmentKeys must match the number of blocks: ' + source.key);
  return blocks.map((block, index) => ({
    ...block,
    key: canonicalKey(source, index),
    sourceKey: source.key,
    sourceSha256: source.sha256,
  }));
}

function canonicalKey(source: Source, index: number): string {
  const explicit = source.segmentKeys?.[index];
  return explicit === undefined
    ? JSON.stringify(['source-block', source.key, source.sha256, index])
    : explicit;
}
