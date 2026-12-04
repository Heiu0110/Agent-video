import assert from 'node:assert/strict';
import {mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname, join, relative} from 'node:path';
import {test} from 'node:test';
import type {TestContext} from 'node:test';
import {fixtureSteps} from '../../orchestrator/fixtures.ts';
import {run} from '../../orchestrator/runtime.ts';
import {createS01, previewReview as reviewScript, verifyArtifact} from '../s01/executor.ts';
import {readManifest, sha256} from '../s01/input.ts';
import {createS02, reviewPreview} from './executor.ts';
import {loadStoryboardRequest} from './input.ts';

function setup(t: TestContext, approved = true) {
  const root = mkdtempSync(join(tmpdir(), 'agent-video-s02-'));
  t.after(() => rmSync(root, {recursive: true, force: true}));
  const save = (file: string, value: unknown) => {
    const bytes = JSON.stringify(value);
    writeFileSync(join(root, file), bytes);
    return sha256(bytes);
  };
  const relativePath = (file: string) => relative(root, file).replaceAll('\\', '/');
  const text = '[\n\n0–2 giây\n\nMai opens the door.\n\nQuiet wind.';
  const annotation = {kind: 'character', basis: 'SOURCE', value: 'Mai', evidence: [{segmentKey: 'visual', quote: 'Mai'}]};
  const source = {key: 'story', text, segmentKeys: ['wrapper', 'time', 'visual', 'audio']};
  const s01 = {sources: [source], analysis: {sourceChecksums: [{key: source.key, sha256: sha256(text)}],
    annotations: [annotation]}};
  const s01Path = join(root, 's01.json');
  save('s01.json', s01);
  if (approved) save('s01.json', {...s01, analysis: {...s01.analysis, approval: {
    reviewer: 's02-fixture-reviewer', fingerprint: reviewScript(readManifest(s01Path)).fingerprint,
  }}});
  const locate = (result: ReturnType<typeof run>) => {
    const ref = result.steps[0].ref!;
    const bytes = readFileSync(join(dirname(result.checkpointPath), 'artifacts', ref.sha256 + '.json'));
    return verifyArtifact(bytes, ref.sha256).data;
  };
  const sourceRun = run({root, runId: 'source', mode: 'EXECUTION', policy: 'test',
    steps: [createS01(readManifest(s01Path), 'source')]});
  const original = locate(sourceRun);
  const {id, revision, sha256: artifactSha256} = sourceRun.steps[0].ref!;
  const script = {id, revision, artifactSha256, file: 'script.json', exportSha256: save('script.json', original),
    checkpoint: relativePath(sourceRun.checkpointPath)};
  const action = {basis: 'SOURCE', text: 'Mai opens the door.', sourceKeys: ['visual']};
  const shot = {key: 'opening', sceneKey: 'entry', order: 1, startMs: 0, endMs: 2000,
    sourceKeys: ['time', 'visual', 'audio'], action: [action], setting: [],
    camera: [{basis: 'DIRECTOR_DECISION', text: 'Hold the viewpoint on the doorway.', sourceKeys: ['visual']}],
    composition: 'Frame the threshold', framing: 'Medium', pacing: 'Steady',
    audio: [{basis: 'SOURCE', text: 'Quiet wind.', sourceKeys: ['audio']}], assetKeys: ['mai']};
  const plan = {title: 'Doorway', assets: [{key: 'mai', category: 'SUBJECT', sourceKeys: ['visual'],
    requirement: 'Reuse the same Mai across shots'}], constraints: [], issues: [] as object[],
  scenes: [{key: 'entry', order: 1, title: 'Entry', shots: [shot]}]};
  const request = {script, plan};
  const load = (value: unknown = request) => {
    save('s02.json', value);
    return loadStoryboardRequest(join(root, 's02.json'));
  };
  const execute = (value: unknown = request, runId = 'board') => {
    const result = run({root, runId, mode: 'EXECUTION', policy: 's02-test',
      steps: [createS02(load(value), runId)]});
    return {result, step: result.steps[0], doc: result.steps[0].ref ? locate(result) as Board : null};
  };
  return {root, request, load, execute, save, original, s01Path, s01, locate};
}

type Board = {
  id: string; revision: number; validation: {quality: string; handoff: {ready: boolean; reason: string}};
  provenance: {previous: {id: string; revision: number; sha256: string} | null};
  storyboard: {excludedSourceRefs: {key: string}[]; scenes: {id: string; revision: number;
    shots: {id: string; revision: number; sourceRefs: {key: string}[]}[]}[]};
};

test('approved S01 export and verified Runtime artifact produce a standalone S02 draft', (t) => {
  const {execute} = setup(t);
  const {result, step, doc} = execute();
  assert.equal(result.mode, 'EXECUTION');
  assert.deepEqual(result.steps.map(({key}) => key), ['S02']);
  assert.equal(step.state, 'VERIFIED');
  assert.deepEqual(doc?.storyboard.excludedSourceRefs.map(({key}) => key), ['wrapper']);
  assert.deepEqual(doc?.storyboard.scenes[0].shots[0].sourceRefs.map(({key}) => key), ['time', 'visual', 'audio']);
  assert.equal(doc?.validation.quality, 'PENDING_REVIEW');
  assert.equal(doc?.validation.handoff.ready, false);
});

test('verified but unapproved S01 cannot be handed off', (t) => {
  const {load} = setup(t, false);
  assert.throws(() => load(), /not ready for handoff/);
});

test('wrong export hash, artifact hash or Script revision is rejected', (t) => {
  const {load, request} = setup(t);
  assert.throws(() => load({...request, script: {...request.script, exportSha256: '0'.repeat(64)}}), /export checksum/);
  assert.throws(() => load({...request, script: {...request.script, artifactSha256: '0'.repeat(64)}}), /no VERIFIED S01/);
  assert.throws(() => load({...request, script: {...request.script, revision: 99}}), /revision mismatch/);
});

test('tampered S01 export with a recomputed byte hash still disagrees with its artifact', (t) => {
  const {load, request, original, save} = setup(t);
  assert.ok(original && typeof original === 'object' && !Array.isArray(original));
  const exportSha256 = save('script.json', {...original, normalizedText: 'tampered'});
  assert.throws(() => load({...request, script: {...request.script, exportSha256}}), /artifact and export disagree/);
});

test('unknown refs and invented verbatim claims fail technical validation', (t) => {
  const {execute, request} = setup(t);
  const edit = structuredClone(request);
  edit.plan.scenes[0].shots[0].sourceKeys.push('absent');
  assert.match(execute(edit).step.issue!.message, /Unknown or formatting-only/);
  edit.plan.scenes[0].shots[0].sourceKeys.pop();
  edit.plan.scenes[0].shots[0].action[0].text = 'A new event';
  assert.match(execute(edit).step.issue!.message, /verbatim/);
});

test('scene or shot order, duplicate keys and foreign scene ownership are rejected', (t) => {
  const {execute, request} = setup(t);
  for (const mutate of [
    (draft: typeof request) => { draft.plan.scenes[0].order = 2; },
    (draft: typeof request) => { draft.plan.scenes[0].shots[0].order = 2; },
    (draft: typeof request) => { draft.plan.scenes[0].shots[0].sceneKey = 'foreign'; },
    (draft: typeof request) => { draft.plan.scenes[0].shots.push({...draft.plan.scenes[0].shots[0], order: 2}); },
    (draft: typeof request) => { draft.plan.scenes.push({...draft.plan.scenes[0], order: 2}); },
  ]) {
    const draft = structuredClone(request);
    mutate(draft);
    assert.equal(execute(draft).step.state, 'FAILED');
  }
});

test('source duration and source-backed content coverage are enforced', (t) => {
  const {execute, request} = setup(t);
  const shortened = structuredClone(request);
  shortened.plan.scenes[0].shots[0].endMs = 1900;
  assert.match(execute(shortened).step.issue!.message, /timing coverage/);
  const missingAudio = structuredClone(request);
  missingAudio.plan.scenes[0].shots[0].audio = [];
  assert.match(execute(missingAudio).step.issue!.message, /Uncovered source segment: audio/);
});

test('continuation preserves Storyboard, Scene and Shot IDs while incrementing changed revisions', (t) => {
  const {execute, request, save} = setup(t);
  const before = execute().doc!;
  const previous = {file: 'previous.json', sha256: save('previous.json', before)};
  assert.deepEqual(execute({...request, previous}, 'unchanged').doc, before);
  const changed = structuredClone(request);
  changed.plan.scenes[0].shots[0].framing = 'Close';
  const after = execute({...changed, previous}).doc!;
  assert.equal(after.id, before.id);
  assert.equal(after.revision, before.revision + 1);
  const [sceneA, sceneB] = [before.storyboard.scenes[0], after.storyboard.scenes[0]];
  assert.equal(sceneB.id, sceneA.id);
  assert.equal(sceneB.revision, sceneA.revision + 1);
  assert.equal(sceneB.shots[0].id, sceneA.shots[0].id);
  assert.equal(sceneB.shots[0].revision, sceneA.shots[0].revision + 1);
});

test('continuation rejects inconsistent revision provenance even when the file checksum matches', (t) => {
  const {execute, request, save} = setup(t);
  const first = execute().doc!;
  const firstPin = {file: 'previous.json', sha256: save('previous.json', first)};
  const changed = structuredClone(request);
  changed.plan.scenes[0].shots[0].framing = 'Close';
  const second = execute({...changed, previous: firstPin}).doc!;
  assert.equal(second.revision, 2);
  const validParent = {id: first.id, revision: 1, sha256: firstPin.sha256};
  const cases = [
    [first, undefined],
    [first, validParent],
    [second, undefined],
    [second, null],
    [second, {...validParent, id: 'incorrect-id'}],
    [second, {...validParent, revision: 2}],
    [second, {...validParent, sha256: 'bad-checksum'}],
  ] as const;
  for (const [board, parent] of cases) {
    const invalid = {...board, provenance: {...board.provenance, previous: parent}};
    const previous = {file: 'previous.json', sha256: save('previous.json', invalid)};
    const result = execute({...changed, previous});
    assert.equal(result.step.state, 'FAILED');
    assert.match(result.step.issue!.message, /First storyboard revision|[Pp]revious storyboard revision reference/);
    assert.equal(result.step.ref, undefined);
  }
  const previous = {file: 'previous.json', sha256: save('previous.json', second)};
  assert.deepEqual(execute({...changed, previous}, 'valid-continuation').doc, second);
});

test('a new approved Script revision invalidates cache and a matching run reuses it', (t) => {
  const {execute, request, save, root, original, s01, s01Path, locate} = setup(t);
  const first = execute();
  assert.equal(execute().step.cacheHit, true);
  const text = s01.sources[0].text.replace('Quiet wind.', 'Strong wind.');
  const sources = [{...s01.sources[0], text}];
  const analysis = {...s01.analysis, sourceChecksums: [{key: 'story', sha256: sha256(text)}]};
  const previous = {file: 'prior-script.json', sha256: save('prior-script.json', original)};
  save('s01.json', {sources, analysis, previous});
  save('s01.json', {sources, previous, analysis: {...analysis, approval: {
    reviewer: 'tester', fingerprint: reviewScript(readManifest(s01Path)).fingerprint,
  }}});
  const updated = run({root, runId: 'source2', mode: 'EXECUTION', policy: 'test',
    steps: [createS01(readManifest(s01Path), 'source2')]});
  const ref = updated.steps[0].ref!;
  const changed = structuredClone(request);
  changed.script = {...changed.script, revision: ref.revision, artifactSha256: ref.sha256,
    checkpoint: 'EXECUTION/source2/checkpoint.json', exportSha256: save('script.json', locate(updated))};
  changed.plan.scenes[0].shots[0].audio[0].text = 'Strong wind.';
  const result = execute(changed);
  assert.equal(result.step.state, 'VERIFIED');
  assert.equal(result.step.cacheHit, false);
  assert.notEqual(result.step.fingerprint, first.step.fingerprint);
});

test('approval is fingerprint-bound, and blocking issues prevent handoff despite a matching approval', (t) => {
  const {execute, request, load} = setup(t);
  const approval = {reviewer: 'test-reviewer', fingerprint: reviewPreview(load()).fingerprint};
  assert.equal(execute({...request, approval}).doc?.validation.handoff.ready, true);
  const changed = structuredClone(request);
  changed.plan.scenes[0].shots[0].composition = 'Updated framing';
  assert.match(execute({...changed, approval}).step.issue!.message, /approval fingerprint mismatch/);
  changed.plan.issues.push({text: 'Confirm coverage', owner: 'S02', disposition: 'BLOCKING', sourceKeys: ['visual']});
  const updated = {reviewer: 'test-reviewer', fingerprint: reviewPreview(load(changed)).fingerprint};
  const result = execute({...changed, approval: updated});
  assert.equal(result.step.state, 'VERIFIED');
  assert.deepEqual(result.doc?.validation.handoff, {ready: false, reason: 'BLOCKING_ISSUES'});
});

test('issues require known Skill owners and deferred issues require direct downstream owners', (t) => {
  const {execute, request} = setup(t);
  for (const disposition of ['BLOCKING', 'DEFERRED'] as const) {
    for (const owner of ['S99', 'unknown']) {
      const plan = {...request.plan, issues: [{disposition, owner, text: 'Follow-up', sourceKeys: ['visual']}]};
      assert.match(execute({...request, plan}).step.issue!.message, /Unknown issue owner/);
    }
  }
  for (const owner of ['S01', 'S02', 'S07']) {
    const plan = {...request.plan, issues: [{disposition: 'DEFERRED', owner, text: 'Follow-up', sourceKeys: ['visual']}]};
    assert.match(execute({...request, plan}).step.issue!.message, /direct downstream/);
  }
  for (const [owner, text] of [['S03', 'Asset requirements'], ['S04', 'Motion details'],
    ['S05', 'Final edit'], ['S06', 'Audio alignment']]) {
    const plan = {...request.plan, issues: [{disposition: 'DEFERRED', owner, text, sourceKeys: ['visual']}]};
    assert.equal(execute({...request, plan}).step.state, 'VERIFIED');
  }
});

test('real S02 is mode-isolated, existing simulation works, and S07 EXECUTION stays fail-closed', (t) => {
  const {root, load} = setup(t);
  const real = run({root, runId: 'wrong-mode', mode: 'SIMULATION', policy: 'test', steps: [createS02(load(), 'wrong-mode')]});
  assert.equal(real.steps[0].state, 'BLOCKED');
  const simulation = run({root, runId: 'fixture', mode: 'SIMULATION', policy: 'test', steps: fixtureSteps()});
  assert.equal(simulation.steps.find(({key}) => key === 'S07')?.state, 'VERIFIED');
  const s07 = fixtureSteps().find(({key}) => key === 'S07')!;
  const production = run({root, runId: 's07', mode: 'EXECUTION', policy: 'test', steps: [{
    ...s07, mode: 'EXECUTION', dependencies: [], execute() { assert.fail('S07 must be blocked'); },
  }]});
  assert.equal(production.steps[0].state, 'BLOCKED');
  assert.equal(production.steps[0].attempts.length, 0);
});
