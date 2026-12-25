import {randomUUID} from 'node:crypto';
import {canonical, StepError} from '../../orchestrator/runtime.ts';
import type {Artifact, Json, Step} from '../../orchestrator/runtime.ts';
import {list, normalizeSource, object, requireValid, sha256, string} from './input.ts';
import type {readManifest, Source} from './input.ts';

type Input = ReturnType<typeof readManifest>;
type Block = ReturnType<typeof normalizeSource>[number];
const version = 's01-v2';
const schemaVersion = 2;
const idPattern = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const digestPattern = /^[a-f0-9]{64}$/;

function mergeSources(sources: Input['sources']): Block[] {
  requireValid(sources.length > 0 && new Set(sources.map((source) => source.key)).size === sources.length,
    'Missing or duplicate sources');
  const blocks = sources.flatMap(normalizeSource);
  requireValid(new Set(blocks.map((block) => block.key)).size === blocks.length, 'Duplicate segment key');
  return blocks;
}

function analyzeEvidence(input: Pick<Input, 'sources' | 'analysis' | 'requireSemanticReview'>, blocks: Block[], preview = false) {
  const byKey = new Map(blocks.map((block) => [block.key, block]));
  const evidence = (value: Json) => {
    const item = object(value, 'Evidence');
    const segmentKey = string(item.segmentKey, 'Evidence segmentKey');
    const quote = string(item.quote, 'Evidence quote');
    const block = byKey.get(segmentKey);
    requireValid(block && block.text.includes(quote), 'Evidence quote does not match segment: ' + segmentKey);
    const span=item.span===undefined?null:object(item.span,'Exact source span');
    if(span)requireValid(typeof span.start==='number'&&Number.isInteger(span.start)&&span.start>=0&&
      span.end===span.start+quote.length&&block.text.slice(span.start,Number(span.end))===quote,'Exact source span mismatch');
    return {segmentKey, quote, sourceKey: block.sourceKey, sha256: block.sourceSha256,...(span?{span}:{})};
  };
  const pins = input.sources.map(({key, sha256: checksum}) => ({key, sha256: checksum}));
  const supplied = input.analysis === null ? null : object(input.analysis, 'Analysis');
  if (supplied) {
    requireValid(supplied.sourceChecksums !== undefined && canonical(supplied.sourceChecksums) === canonical(pins),
      'Analysis source checksums are stale or missing');
  }
  const annotations = list(supplied?.annotations ?? [], 'annotations').map((value) => {
    const item = object(value, 'Annotation');
    const kind = string(item.kind, 'Annotation kind');
    requireValid(['character', 'setting', 'action', 'dialogue', 'narration'].includes(kind), 'Unknown annotation kind');
    requireValid(item.basis === 'SOURCE' || item.basis === 'INFERENCE', 'Annotation basis must be SOURCE or INFERENCE');
    const refs = list(item.evidence, 'Annotation evidence').map(evidence);
    requireValid(refs.length > 0, 'Annotation requires evidence');
    const valueText = string(item.value, 'Annotation value');
    requireValid(item.basis !== 'SOURCE' || refs.some((ref) => ref.quote.includes(valueText)),
      'SOURCE annotation must quote its value verbatim');
    const classification=item.classification;
    requireValid(classification===undefined||typeof classification==='string'&&
      ['APPROVED_SPOKEN_EXCERPT','EXPLICIT_NARRATOR_LABEL','EXPLICIT_QUOTED_SPEAKER','NON_SPOKEN_DIRECTION','UNCLASSIFIED_AS_SPEECH'].includes(classification),
      'Invalid annotation classification provenance');
    const speaker=item.speaker===undefined?null:string(item.speaker,'Speaker label');
    requireValid(!speaker||kind==='dialogue','Speaker label applies only to dialogue');
    return {kind, basis: item.basis, value: valueText, evidence: refs,
      ...(classification?{classification}:{}),...(speaker?{speaker}:{})};
  });
  const issues = list(supplied?.issues ?? [], 'issues').map((value) => {
    const item = object(value, 'Issue');
    requireValid(item.kind === 'CONFLICT' || item.kind === 'MISSING_INFORMATION', 'Unknown review issue kind');
    const refs = list(item.evidence, 'Issue evidence').map(evidence);
    requireValid(refs.length > 0 && (item.kind !== 'CONFLICT' || new Set(refs.map((ref) => ref.sourceKey)).size > 1),
      'Review issue requires evidence, and a conflict requires two sources');
    return {kind: item.kind, message: string(item.message, 'Issue message'), evidence: refs};
  });
  const rawConclusion = supplied?.conclusion;
  const conclusion = rawConclusion === undefined ? null : (() => {
    const entry = object(rawConclusion, 'Review conclusion');
    requireValid(entry.kind === 'NO_APPLICABLE_ANNOTATIONS' && annotations.length === 0,
      'NO_APPLICABLE_ANNOTATIONS requires an empty annotation list');
    return {kind: entry.kind, reason: string(entry.reason, 'Review conclusion reason').trim()};
  })();
  const productionVoice=supplied?.productionVoice;
  requireValid(productionVoice===undefined||productionVoice==='REQUIRED'||productionVoice==='SILENT'||productionVoice==='UNSPECIFIED',
    'Unknown production voice requirement');
  const spoken=annotations.filter(a=>a.basis==='SOURCE'&&(a.kind==='narration'||a.kind==='dialogue'));
  const speechByBlock=new Map<string,Set<string>>();
  for(const a of spoken)for(const ref of a.evidence){
    if(!ref.quote.includes(a.value))continue;
    const values=speechByBlock.get(ref.segmentKey)??new Set<string>();
    values.add(a.value);
    speechByBlock.set(ref.segmentKey,values);
  }
  const voiceReady=productionVoice==='REQUIRED'?speechByBlock.size>0&&[...speechByBlock.values()].every(v=>v.size===1):
    productionVoice==='SILENT'?spoken.length===0:true;
  const reviewContent = {
    version: 1, sourceChecksums: pins, segmentMapping: blocks, annotations, issues: [...issues], conclusion,
    policy: {version: 's01-review-v1', requireSemanticReview: input.requireSemanticReview, requireApprovalForHandoff: true,
      ...(productionVoice===undefined?{}:{productionVoice})},
  };
  const fingerprint = sha256(canonical(reviewContent));
  const approval = preview || supplied?.approval === undefined ? null : (() => {
    const entry = object(supplied.approval, 'Approval');
    const reviewer = string(entry.reviewer, 'Reviewer').trim();
    requireValid(entry.fingerprint === fingerprint, 'Approval fingerprint missing or does not match review content');
    requireValid(annotations.length > 0 || conclusion !== null, 'Empty annotations require an explicit review conclusion and reason');
    return {reviewer, fingerprint};
  })();
  const semantic = issues.length > 0 ? 'NEEDS_REVIEW' : approval ? 'REVIEW_RECORDED' :
    annotations.length > 0 || conclusion ? 'ANNOTATED' : 'NOT_REVIEWED';
  if (!supplied) issues.push({kind: 'MISSING_INFORMATION', message: 'Semantic analysis has not been supplied', evidence: []});
  const handoff = {
    ready: semantic === 'REVIEW_RECORDED'&&voiceReady,
    reason: !voiceReady?'PRODUCTION_VOICE_UNRESOLVED':semantic === 'REVIEW_RECORDED' ? null : semantic === 'NEEDS_REVIEW' ? 'UNRESOLVED_ISSUES' : 'REVIEW_REQUIRED',
  };
  const validation = {technical: 'PASS', semantic, reviewer: approval?.reviewer ?? null,
    reviewFingerprint: fingerprint, semanticRequired: input.requireSemanticReview, handoff};
  return {annotations, issues, validation, reviewContent};
}

export function previewReview(input: Input) {
  const {reviewContent, validation} = analyzeEvidence(input, mergeSources(input.sources), true);
  return {fingerprint: validation.reviewFingerprint, content: reviewContent};
}

function isRevision(value: Json): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}

function isTimestamp(value: Json): boolean {
  return typeof value === 'string' && Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value;
}

function previousSource(value: Json): Source {
  const source = object(value, 'Previous source');
  const key = string(source.key, 'Previous source key');
  const locator = string(source.locator, 'Previous source locator');
  const format = source.format;
  requireValid(format === 'text' || format === 'txt' || format === 'md', 'Invalid previous source format');
  requireValid(format === 'text' ? locator === key :
    !/^(?:\/|[a-z]:)|[:\\]/i.test(locator) && !locator.split('/').includes('..') &&
      locator.toLowerCase().endsWith('.' + format), 'Invalid previous source locator');
  const originalText = string(source.originalText, 'Previous source text');
  const bytes = Buffer.from(originalText, 'utf8');
  requireValid(bytes.toString('utf8') === originalText && source.sha256 === sha256(bytes),
    'Previous source checksum or encoding mismatch');
  const segmentKeys = source.segmentKeys === null ? null :
    list(source.segmentKeys, 'Previous source segmentKeys').map((item) => string(item, 'Previous segment key'));
  const boundaries=source.segmentBoundaries===undefined?undefined:list(source.segmentBoundaries,'Previous segment boundaries').map(value=>{
    requireValid(typeof value==='number','Previous segment boundary must be a number');return value;
  });
  return {key, locator, format, sha256: source.sha256, originalText, segmentKeys,
    ...(boundaries===undefined?{}:{segmentBoundaries:boundaries})};
}

function scriptIdentity(doc: Record<string, Json> | undefined) {
  const byKey = new Map<string, string>();
  if (!doc) return {byKey, id: null, revision: 0};
  const id = string(doc.id, 'Previous script ID');
  const revision = doc.revision;
  requireValid(doc.schemaVersion === schemaVersion, 'Previous S01 schema must be v2; rerun v1 inputs to establish a v2 baseline');
  requireValid(doc.kind === 'Script' && idPattern.test(id) && isRevision(revision), 'Invalid previous S01 identity');
  const provenance = object(doc.provenance, 'Previous provenance');
  requireValid(provenance.mode === 'EXECUTION' && provenance.skillId === 'S01' && provenance.skillVersion === version &&
    typeof provenance.runId === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9_-]*$/.test(provenance.runId) &&
    isTimestamp(provenance.createdAt), 'Invalid previous provenance');
  if (revision === 1) {
    requireValid(provenance.previous === null, 'First revision cannot reference an earlier revision');
  } else {
    const parent = object(provenance.previous, 'Previous revision reference');
    requireValid(parent.id === id && parent.revision === revision - 1 &&
      typeof parent.sha256 === 'string' && digestPattern.test(parent.sha256), 'Invalid previous revision reference');
  }
  const sources = list(doc.sources, 'Previous sources').map(previousSource);
  const blocks = mergeSources(sources);
  const segments = list(doc.segments, 'Previous segments');
  requireValid(segments.length === blocks.length, 'Previous segments do not cover all source blocks');
  const ids = new Set([id]);
  const ancestors: string[] = [];
  for (const [index, value] of segments.entries()) {
    const segment = object(value, 'Previous segment');
    const segmentId = string(segment.id, 'Previous segment ID');
    const block = blocks[index];
    requireValid(segment.kind === 'ScriptSegment' && segment.key === block.key &&
      idPattern.test(segmentId) && !ids.has(segmentId) && isRevision(segment.revision) && segment.revision <= revision,
      'Invalid previous segment schema or identity');
    requireValid(segment.text === block.text && Object.hasOwn(segment, 'sourceRef') &&
      canonical(segment.sourceRef) === canonical({key: block.sourceKey, sha256: block.sourceSha256,
        startLine: block.startLine, endLine: block.endLine}), 'Previous segment text or source reference mismatch');
    const parents = list(segment.lineage, 'Previous lineage').map((value) => string(value, 'Lineage ID'));
    requireValid((revision > 1 || parents.length === 0) && new Set(parents).size === parents.length &&
      parents.every((parent) => idPattern.test(parent)), 'Invalid previous lineage');
    ancestors.push(...parents);
    ids.add(segmentId);
    byKey.set(block.key, segmentId);
  }
  requireValid(ancestors.every((ancestor) => !ids.has(ancestor)), 'Previous lineage references a current identity');
  requireValid(doc.normalizedText === blocks.map(({text}) => text).join('\n\n'), 'Invalid previous normalized text');
  const validation = object(doc.validation, 'Previous validation');
  requireValid(typeof validation.semanticRequired === 'boolean' &&
    ['reviewInput', 'annotations', 'issues'].every((field) => Object.hasOwn(doc, field)),
    'Previous script missing semantic policy or review input');
  const review = analyzeEvidence({sources, analysis: doc.reviewInput, requireSemanticReview: validation.semanticRequired}, blocks);
  requireValid((!validation.semanticRequired || review.validation.handoff.ready) &&
    canonical(validation) === canonical(review.validation) &&
    canonical(doc.annotations) === canonical(review.annotations) && canonical(doc.issues) === canonical(review.issues),
    'Previous script failed review data validation');
  return {byKey, id, revision};
}

function buildScript(input: Input, newId: () => string, runId: string, createdAt: string) {
  const blocks = mergeSources(input.sources);
  const analysis = analyzeEvidence(input, blocks);
  if (input.requireSemanticReview && !analysis.validation.handoff.ready) {
    throw new StepError('REVIEW', analysis.validation.handoff.reason==='PRODUCTION_VOICE_UNRESOLVED'?
      'Production voice requirement needs unambiguous source narration or explicit silence':
      'Required semantic review is missing or has unresolved issues');
  }
  const prior = scriptIdentity(input.previous?.script);
  const id = prior.id ?? newId();
  const priorSegments = new Map(list(input.previous?.script.segments ?? [], 'Previous segments').map((value) => {
    const segment = object(value, 'Previous segment');
    return [segment.key, segment];
  }));
  const currentKeys = new Set(blocks.map((block) => block.key));
  const lineage = new Map<string, string[]>();
  for (const entry of input.lineage) {
    const item = object(entry, 'Lineage entry');
    const key = string(item.segmentKey, 'Lineage target');
    const parents = list(item.parentKeys, 'Lineage parents').map((value) => string(value, 'Lineage parent'));
    requireValid(currentKeys.has(key) && !prior.byKey.has(key) && !lineage.has(key) && parents.length > 0 &&
      new Set(parents).size === parents.length &&
      parents.every((parent) => prior.byKey.has(parent) && !currentKeys.has(parent)),
    'Split/merge lineage must use a new key and retired previous keys');
    lineage.set(key, parents.map((parent) => prior.byKey.get(parent)!));
  }
  const usedIds = new Set([id]);
  const priorIds = new Set(prior.byKey.values());
  const segments = blocks.map(({key, sourceKey, sourceSha256, startLine, endLine, text}) => {
    const old = priorSegments.get(key);
    const segmentId = prior.byKey.get(key) ?? newId();
    requireValid(idPattern.test(segmentId) && !usedIds.has(segmentId) && (old || !priorIds.has(segmentId)),
      'Invalid or duplicate segment ID');
    usedIds.add(segmentId);
    const sourceRef = {key: sourceKey, sha256: sourceSha256, startLine, endLine};
    const parents = lineage.get(key) ?? (old ? list(old.lineage, 'Previous lineage') : []);
    const oldRevision = old ? old.revision : 0;
    requireValid(typeof oldRevision === 'number' && Number.isSafeInteger(oldRevision) && oldRevision >= (old ? 1 : 0),
      'Invalid previous segment revision');
    const changed = !old || old.text !== text || canonical(old.sourceRef) !== canonical(sourceRef);
    const revision = oldRevision + Number(changed);
    requireValid(Number.isSafeInteger(revision), 'Segment revision overflow');
    return {kind: 'ScriptSegment', id: segmentId, key, revision, sourceRef, text, lineage: parents};
  });
  const data = {
    sources: input.sources,
    segments,
    normalizedText: segments.map((segment) => segment.text).join('\n\n'),
    annotations: analysis.annotations,
    issues: analysis.issues,
    reviewInput: input.analysis,
    validation: analysis.validation,
  };
  const previous = input.previous;
  if (previous && Object.entries(data).every(([key, value]) =>
    Object.hasOwn(previous.script, key) && canonical(previous.script[key]) === canonical(value)) &&
    object(previous.script.provenance, 'Previous provenance').skillVersion === version) {
    return previous.script;
  }
  const revision = prior.revision + 1;
  requireValid(Number.isSafeInteger(revision) && idPattern.test(id), 'Invalid script identity or revision overflow');
  return {
    kind: 'Script', schemaVersion, id, revision,
    provenance: {mode: 'EXECUTION', skillId: 'S01', skillVersion: version, runId, createdAt,
      previous: previous ? {id, revision: prior.revision, sha256: previous.sha256} : null},
    ...data,
  };
}

export function createS01(input: Input, runId: string): Step {
  const snapshot = structuredClone(input);
  return {
    key: 'S01', skillId: 'S01', version, mode: 'EXECUTION', schemaVersions: [schemaVersion], kind: 'Script',
    dependencies: [], retrySafe: true, input: {...snapshot, runId},
    execute: () => {
      const data = buildScript(snapshot, randomUUID, runId, new Date().toISOString());
      return {kind: 'Script', schemaVersion, id: data.id as string, revision: data.revision as number,
        provenance: {mode: 'EXECUTION', inputs: {}}, data};
    },
    validate: (artifact: Artifact) => {
      const data = object(artifact.data, 'Script');
      const prior = scriptIdentity(snapshot.previous?.script);
      const newIds = list(data.segments, 'Segments').map((value) => object(value, 'Segment'))
        .filter((segment) => !prior.byKey.has(string(segment.key, 'Segment key')))
        .map((segment) => string(segment.id, 'Segment ID'));
      if (!prior.id) newIds.unshift(artifact.id);
      const createdAt = string(object(data.provenance, 'Provenance').createdAt, 'Provenance timestamp');
      requireValid(isTimestamp(createdAt), 'Invalid provenance timestamp');
      const expected = buildScript(snapshot, () => string(newIds.shift(), 'Allocated ID'), runId, createdAt);
      requireValid(newIds.length === 0 && canonical(data) === canonical(expected) &&
        artifact.id === data.id && artifact.revision === data.revision, 'S01 output does not match source and identity contract');
    },
  };
}

export function validateScriptHandoff(script: Record<string, Json>): void {
  scriptIdentity(script);
  const validation = object(script.validation, 'Script validation');
  requireValid(validation.technical === 'PASS' && validation.semantic === 'REVIEW_RECORDED' &&
    object(validation.handoff, 'Script handoff').ready === true &&
    list(script.issues, 'Script issues').length === 0, 'S01 script is not ready for handoff');
}

export function verifyArtifact(bytes: Buffer, expected: string): Artifact {
  requireValid(sha256(bytes) === expected, 'S01 artifact checksum mismatch');
  return JSON.parse(bytes.toString('utf8')) as Artifact;
}
