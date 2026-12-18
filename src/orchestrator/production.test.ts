import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {adaptScript, capabilityProfile} from './production-input.ts';
import {dependencies, handoff, requestFor, taskIds} from './production-plan.ts';
import {creativeAuthorization, creativePackage, delegatedDecision, selectPolicy} from './director-policy.ts';
import {sha256} from '../skills/s01/input.ts';

const text = 'The seed rolls downhill.';
const brief = adaptScript('script.md', Buffer.from(text));
const spp = {
  version: 'SPP-1.0', canonicalScript: text, productionBrief: {genre: 'story'}, sceneProductionDirection: {},
  voicePlan: {estimatedSeconds: 2.5}, audioDirection: {}, captionsAndOnScreenText: {text: 'Opening title'},
  capabilityRequirements: [], productionHandoff: {},
};
const asPackage = (data: unknown) => adaptScript('script.json', Buffer.from(JSON.stringify(data)));

test('Director uses native S01 validation after explicit consent and reuses its approved artifact', t => {
  const cwd = mkdtempSync(join(tmpdir(), 'agent-director-test-'));
  t.after(() => rmSync(cwd, {recursive: true, force: true}));
  mkdirSync(join(cwd, 'output'));
  writeFileSync(join(cwd, 'script.txt'), text);
  const digest = sha256(text);
  const requests = {s01: {analysis: {sourceChecksums: [{key: 'canonical', sha256: digest}], issues: [],
    annotations: [{kind: 'action', basis: 'SOURCE', value: text,
      evidence: [{segmentKey: JSON.stringify(['source-block', 'canonical', digest, 0]), quote: text}]}]}}};
  writeFileSync(join(cwd, 'requests.json'), JSON.stringify(requests));
  const cli = fileURLToPath(new URL('./production-cli.ts', import.meta.url));
  const run = (...more: string[]) => {
    const res = spawnSync(process.execPath, ['--disable-warning=MODULE_TYPELESS_PACKAGE_JSON', cli, 'run',
      'director', 'script.txt', 'requests.json', '--policy=DIRECTOR', ...more], {cwd, encoding: 'utf8', windowsHide: true});
    assert.equal(res.status, 0, res.stderr);
    return JSON.parse(res.stdout);
  };
  const gate = run();
  assert.equal(gate.status, 'WAITING_CREATIVE_APPROVAL');
  assert.equal(gate.completedTasks.length, 0);
  // Synthetic consent exists only inside the isolated test workspace.
  writeFileSync(join(cwd, 'consent.json'), JSON.stringify({reviewer: 'TEST FIXTURE',
    decision: 'APPROVE_AND_DELEGATE', fingerprint: gate.creativeReviewFingerprint}));
  const first = run('consent.json');
  assert.equal(first.status, 'WAITING_INPUT', JSON.stringify(first.engineeringIssues));
  assert.equal(first.completedTasks[0].id, 's01');
  assert.equal(first.qaResults[0].validation.semantic, 'REVIEW_RECORDED');
  assert.equal(first.qaResults[0].validation.reviewer, 'DIRECTOR_DELEGATE');
  const second = run('consent.json');
  assert.equal(second.completedTasks[0].reused, true);
  assert.equal(second.delegatedDecisions[0].kind, 'APPROVAL_REUSE');
  requests.s01.analysis.annotations[0].value = 'seed';
  writeFileSync(join(cwd, 'requests.json'), JSON.stringify(requests));
  assert.equal(run('consent.json').status, 'WAITING_CREATIVE_APPROVAL');
});

test('Director routing preserves Engineering defaults and rejects unknown policies', () => {
  const director = asPackage({...spp, productionHandoff: {policy: 'DIRECTOR'}});
  assert.equal(selectPolicy(brief), 'ENGINEERING');
  assert.equal(selectPolicy(director), 'DIRECTOR');
  assert.equal(selectPolicy(director, 'ENGINEERING'), 'ENGINEERING');
  assert.throws(() => selectPolicy(brief, 'PRODUCTION'), /Unsupported production policy/);
});

test('Director consent binds script, creative scope, media, and production run', () => {
  const tasks = {s04: {plan: {frames: 90}, preview: {file: 'clip.mp4', sha256: 'a'.repeat(64)}}};
  const p = creativePackage('one', brief, tasks);
  const approval = {decision: 'APPROVE_AND_DELEGATE', reviewer: 'Test fixture', fingerprint: p.fingerprint};
  assert.equal(creativeAuthorization(p, undefined), null);
  const auth = creativeAuthorization(p, approval)!;
  assert.equal(delegatedDecision('s04', auth, 'b'.repeat(64), {}).native.reviewer, 'DIRECTOR_DELEGATE');
  assert.equal(delegatedDecision('s05-freeze', auth, 'b'.repeat(64), {}, true).kind, 'APPROVAL_REUSE');
  assert.throws(() => delegatedDecision('s07', auth, 'b'.repeat(64), {}), /cannot be delegated/);
  assert.throws(() => creativeAuthorization(creativePackage('other', brief, tasks), approval), /changed/);
  assert.throws(() => creativeAuthorization(creativePackage('one',
    adaptScript('script.txt', Buffer.from('New words.')), tasks), approval), /changed/);
  assert.throws(() => creativeAuthorization(creativePackage('one', brief, {
    s04: {...tasks.s04, plan: {frames: 91}},
  }), approval), /changed/);
  assert.throws(() => creativeAuthorization(creativePackage('one', brief, {
    s04: {...tasks.s04, preview: {...tasks.s04.preview, sha256: 'c'.repeat(64)}},
  }), approval), /changed/);
  assert.throws(() => creativePackage('one', brief, {s01: {analysis: {approval}}}), /must not supply/);
  assert.throws(() => creativeAuthorization(p, {...approval, decision: 'APPROVE'}), /delegation/);
});

test('raw TXT and Markdown enter S01 with semantic review enabled', () => {
  for (const name of ['script.txt', 'script.md']) {
    const input = adaptScript(name, Buffer.from(text));
    assert.deepEqual(requestFor('s01', {}, input, {}), {sources: [{key: 'canonical', text}], requireSemanticReview: true});
  }
  assert.throws(() => requestFor('s01', {sources: [{key: 'other', text}]}, brief, {}), /canonical script/);
});

test('SPP separates canonical text, metadata and estimated timing', () => {
  const parsed = asPackage(spp);
  assert.deepEqual(parsed.metadata.voicePlan, {estimatedSeconds: 2.5});
  assert.equal(JSON.stringify(requestFor('s01', {}, parsed, {})).includes('Opening title'), false);
  assert.throws(() => asPackage({...spp, approval: {}}), /Unexpected SPP field/);
  assert.throws(() => asPackage({...spp, audioDirection: 'not an object'}), /Audio|audioDirection/);
  assert.equal(capabilityProfile.version, 'ACP-1.0');
});

test('required capabilities gate production; unknown optional capabilities are exposed', () => {
  assert.equal(asPackage({...spp, capabilityRequirements: [{id: 'burn-in-captions', priority: 'REQUIRED'}]}).status, 'CONDITIONAL_READY');
  assert.equal(asPackage({...spp, capabilityRequirements: [{id: 'unsupported-typography-capability', priority: 'REQUIRED'}]}).status, 'BLOCKED');
  assert.equal(asPackage({...spp, capabilityRequirements: [{id: 'bilingual-captions', priority: 'REQUIRED'}]}).status, 'CONDITIONAL_READY');
  const optional = asPackage({...spp, capabilityRequirements: [{id: 'future-provider', priority: 'OPTIONAL'}]});
  assert.equal(optional.status, 'READY');
  assert.equal(optional.assessments[0].status, 'UNKNOWN');
});

test('dependency order is topological and upstream pins cannot be overridden', () => {
  for (const [index, id] of taskIds.entries()) {
    assert.ok(dependencies(id).every(dep => taskIds.indexOf(dep) < index));
  }
  assert.ok(dependencies('s05-freeze').includes('s06-provisional'));
  assert.throws(() => requestFor('s02', {}, brief, {}), /Missing verified upstream/);
  const fixturePin = {id: 'test-ref', revision: 1};
  assert.deepEqual(requestFor('s02', {}, brief, {s01: fixturePin}), {script: fixturePin});
  assert.throws(() => requestFor('s02', {script: {id: 'different'}}, brief, {s01: fixturePin}), /Conflicting upstream pin/);
});

test('technical PASS is insufficient for provisional and final audio handoff', () => {
  const validation = {technical: 'PASS', audioReview: 'PENDING_REVIEW',
    handoff: {ready: true, provisionalAlignmentReady: true}};
  assert.equal(handoff('s06-provisional', {state: 'PROVISIONAL', validation}), false);
  assert.equal(handoff('s06-final', {state: 'FINAL_CANDIDATE', validation}), false);
  assert.equal(handoff('s06-final', {state: 'FINAL', validation: {...validation, audioReview: 'REVIEW_RECORDED'}}), true);
  assert.equal(handoff('s07', {stage: 'PRODUCTION_READY', productionReady: true, receipt: {technical: 'PASS'}}), false);
});

test('real S01 executor blocks unapproved input and coordinator exports feedback and fails closed on corruption', t => {
  const cwd = mkdtempSync(join(tmpdir(), 'agent-production-test-'));
  t.after(() => rmSync(cwd, {recursive: true, force: true}));
  mkdirSync(join(cwd, 'output'));
  writeFileSync(join(cwd, 'script.txt'), text);
  const cli = fileURLToPath(new URL('./production-cli.ts', import.meta.url));
  const run = () => spawnSync(process.execPath, ['--disable-warning=MODULE_TYPELESS_PACKAGE_JSON', cli, 'run', 'test', 'script.txt'],
    {cwd, encoding: 'utf8', windowsHide: true});
  const first = run();
  assert.equal(first.status, 0, first.stderr);
  const feedback = JSON.parse(first.stdout);
  const dir = join(cwd, 'output', 'production', 'test');
  assert.deepEqual(JSON.parse(readFileSync(join(dir, 'feedback.json'), 'utf8')), feedback);
  assert.equal(feedback.status, 'WAITING_APPROVAL');
  assert.equal(feedback.engineeringIssues[0].report.mode, 'EXECUTION');
  assert.equal(feedback.engineeringIssues[0].report.step.state, 'BLOCKED');
  assert.deepEqual(feedback.completedTasks, []);
  assert.equal(feedback.actualNarrationTiming, null);
  const second = run();
  assert.equal(second.status, 0, second.stderr);
  assert.equal(JSON.parse(second.stdout).engineeringIssues[0].report.step.attempts.length, 1);
  const checkpoint = join(dir, 'checkpoint.json');
  const document = JSON.parse(readFileSync(checkpoint, 'utf8'));
  writeFileSync(checkpoint, JSON.stringify({...document, sha256: 'corrupt'}));
  const corrupt = run();
  assert.equal(corrupt.status, 1);
  assert.match(corrupt.stderr, /Invalid production checkpoint/);
});
