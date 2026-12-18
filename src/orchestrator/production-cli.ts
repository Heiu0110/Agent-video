import {spawnSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {existsSync, mkdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync} from 'node:fs';
import {basename, join, posix, relative, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {loadPinnedArtifact} from '../skills/s02/input.ts';
import {mediaPath} from '../skills/s06/executor.ts';
import {object, readInput, requireValid, sha256} from '../skills/s01/input.ts';
import {capabilityProfile, adaptScript} from './production-input.ts';
import {dependencies, handoff, productionTasks, requestFor, taskIds} from './production-plan.ts';
import type {TaskId} from './production-plan.ts';
import {canonical} from './runtime.ts';
import type {Json} from './runtime.ts';
import {creativeAuthorization, creativePackage, delegatedDecision, directorVersion, selectPolicy} from './director-policy.ts';
import {educationalDirection} from '../typography/planning.ts';

type Entry = {fingerprint: string; pin: Record<string, Json>; requestFile?: string};
type Journal = Partial<Record<TaskId, Entry>>;
const encode = (value: unknown) => JSON.stringify(value, null, 2) + '\n';
const front = (name: string) => readFileSync(name, 'utf8');
const fromOutput = (path: string) => relative(resolve('output'), resolve(path)).replaceAll('\\', '/');
const reviewFingerprint = (doc: Record<string, Json>) =>
  doc.reviewFingerprint ?? object(doc.validation, 'Task validation').reviewFingerprint;

function verifyPin(id: TaskId, pin: Record<string, Json>) {
  const t = productionTasks[id];
  const artifact = loadPinnedArtifact(resolve('output'), pin, t.skill, t.kind, id === 's01' ? 2 : 1);
  requireValid(reviewFingerprint(artifact.document) === pin.reviewFingerprint, 'Export review fingerprint mismatch');
  if (id === 's07') {
    for (const [name, digest] of Object.entries(object(artifact.document.files, 'Render payloads'))) {
      requireValid(posix.basename(name) === name && !name.includes('\\') && name !== '..' && name !== '.',
        'Invalid render payload name');
      const f = posix.join(posix.dirname(String(pin.file)), name);
      requireValid(sha256(readInput(resolve('output'), f)) === digest, 'Render payload mismatch: ' + name);
    }
  }
  if (t.skill === 'S06') {
    const data = object(artifact.artifactData, 'Audio payload');
    const result = object(data.result, 'Audio media evidence');
    requireValid(Array.isArray(result.media), 'Audio media evidence is missing');
    for (const value of result.media) {
      const m = object(value, 'Audio media');
      const path = mediaPath('output/orchestrator-runs', String(data.mediaRunId), String(m.sha256), String(m.name));
      requireValid(sha256(readInput(resolve('output'), fromOutput(path))) === m.sha256, 'Audio media pin mismatch: ' + m.name);
    }
  }
  if (t.skill === 'S03') {
    const content = object(artifact.document.reviewContent, 'Asset review');
    requireValid(Array.isArray(content.files), 'Asset registry missing');
    for (const value of content.files) {
      const entry = object(value, 'Asset file');
      requireValid(typeof entry.path === 'string' && /^vectors\/[a-z][a-z0-9-]*\.svg$/.test(entry.path), 'Invalid SVG path');
      const file = posix.join(posix.dirname(String(pin.file)), entry.path);
      requireValid(sha256(readInput(resolve('output'), file)) === entry.sha256, 'Asset SVG pin mismatch: ' + entry.path);
    }
  }
  return artifact.document;
}

function checkRequestFiles(value: Json): void {
  if (!value || typeof value !== 'object') return;
  if (Array.isArray(value)) {
    value.forEach(checkRequestFiles);
    return;
  }
  const hash = value.sha256 ?? value.exportSha256;
  if (typeof value.file === 'string' && typeof hash === 'string') {
    requireValid(sha256(readInput(resolve('output'), value.file)) === hash, 'Request file pin mismatch: ' + value.file);
  }
  Object.values(value).forEach(checkRequestFiles);
}

function main() {
  const args = process.argv.slice(2);
  const policyArg = args.find(a => a.startsWith('--policy='));
  const [command, runId, source, requests, authorizationFile, ...extra] = args.filter(a => a !== policyArg);
  if (command === 'profile' && !runId) {
    console.log(encode(capabilityProfile).trimEnd());
    return;
  }
  requireValid((command === 'plan' || command === 'run') && runId && /^[a-z0-9][a-z0-9-]{0,47}$/.test(runId) &&
    source && !extra.length, 'Usage: production:run -- (plan|run) <run-id> <script.txt|.md|.json> [requests.json], or profile');
  const brief = adaptScript(basename(source), readFileSync(source));
  const submitted = requests ? object(JSON.parse(front(requests)), 'Engineering requests') : {};
  const education=educationalDirection(brief.script,brief.metadata.captionsAndOnScreenText,submitted);
  const templates=education.templates;
  requireValid(Object.keys(templates).every(key => taskIds.some(id => id === key)), 'Unknown production task request');
  const graph = taskIds.map(id => ({id, skill: productionTasks[id].skill, dependencies: dependencies(id), gate: productionTasks[id].gate}));
  const policy = selectPolicy(brief, policyArg?.slice('--policy='.length));
  requireValid(!authorizationFile || policy === 'DIRECTOR', 'Creative authorization requires DIRECTOR');
  const creative = policy === 'DIRECTOR' ? creativePackage(runId, brief, templates) : null;
  const plan = {policy, reference: brief.reference, metadata: brief.metadata,
    requirements: brief.assessments, preflight: brief.status, tasks: graph,
    educationalGraphics:{mapped:education.mapped,suggestions:education.suggestions},
    ...(creative ? {creativeReviewPackage: creative} : {})};
  if (command === 'plan') {
    console.log(encode(plan).trimEnd());
    return;
  }
  const dir = resolve('output/production', runId);
  mkdirSync(dir, {recursive: true});
  requireValid(realpathSync(dir) === dir, 'Redirected production workspace');
  const lock = join(dir, 'writer.lock');
  writeFileSync(lock, String(process.pid), {flag: 'wx'});
  try {
    const checkpoint = join(dir, 'checkpoint.json');
    const envelope = existsSync(checkpoint) ? JSON.parse(front(checkpoint)) : null;
    if (envelope) {
      requireValid(sha256(canonical(envelope.payload)) === envelope.sha256 &&
        envelope.payload.runId === runId && envelope.payload.version === 1, 'Invalid production checkpoint');
    }
    const journal: Journal = envelope?.payload.tasks ?? {};
    const save = (file: string, data: unknown) => {
      const path = join(dir, file), tmp = path + '.' + randomUUID() + '.tmp';
      try {
        writeFileSync(tmp, encode(data), {flag: 'wx'});
        renameSync(tmp, path);
      } finally {
        rmSync(tmp, {force: true});
      }
    };
    const persist = () => {
      const payload = {version: 1, runId, tasks: journal};
      save('checkpoint.json', {payload, sha256: sha256(canonical(payload))});
    };
    if (!envelope) persist();
    const pins: Partial<Record<TaskId, Json>> = {};
    const completed: {id: TaskId; pin: Record<string, Json>; reused: boolean}[] = [];
    const decisions: ReturnType<typeof delegatedDecision>[] = [];
    const qaResults: {id: TaskId; validation: Json}[] = [];
    const engineeringIssues: {task: TaskId; issue: string; gate: string; report?: Json}[] = [];
    let status: string = brief.status;
    let authority: ReturnType<typeof creativeAuthorization> = null;
    let creativeIssue: string | null = null;
    if (creative && brief.status === 'READY') {
      try {
        checkRequestFiles(templates);
        authority = creativeAuthorization(creative, authorizationFile ? JSON.parse(front(authorizationFile)) : undefined);
      } catch (error) {
        creativeIssue = (error as Error).message;
      }
      if (!authority) status = 'WAITING_CREATIVE_APPROVAL';
    }
    if (brief.status === 'READY' && (!creative || authority)) {
      for (const task of graph) {
        const id = task.id, t = productionTasks[id];
        try {
          requireValid(task.dependencies.every(dep => pins[dep] !== undefined), 'Dependency is not ready');
          if (templates[id] === undefined && id !== 's01') {
            status = 'WAITING_INPUT';
            engineeringIssues.push({task: id, issue: 'Author the executor request for this task', gate: t.gate});
            break;
          }
          const request = requestFor(id, templates[id] ?? {}, brief, pins);
          if (authority) {
            const bind = (field: string, file: string | undefined) => {
              requireValid(file, 'Missing verified Director input: ' + field);
              const expected = {file, sha256: sha256(readInput(resolve('output'), file))};
              requireValid(request[field] === undefined || canonical(request[field]) === canonical(expected),
                'Conflicting Director input: ' + field);
              request[field] = expected;
            };
            const fromTask = (task: TaskId, file: string) =>
              posix.join(posix.dirname(String(object(pins[task], 'Verified task pin').file)), file);
            if (id === 's05-draft' || id === 's05-freeze') {
              bind('approvedMotionRequest', journal.s04?.requestFile);
              bind('renderProps', fromTask('s04', 'render-props.json'));
              bind('motionQa', fromTask('s04', 'technical-qa-receipt.json'));
              const source = object(JSON.parse(front(resolve('output', journal.s04!.requestFile!))), 'Motion request');
              bind('motionPreview', String(object(source.preview, 'Motion preview').file));
            }
            if (id === 's06-provisional' || id === 's06-final') {
              const editor = id === 's06-final' ? 's05-freeze' : 's05-draft';
              bind('approvedEditRequest', journal[editor]?.requestFile);
              bind('renderProps', fromTask(editor, 'render-props.json'));
              bind('editQa', fromTask(editor, 'technical-qa-receipt.json'));
              const source = object(JSON.parse(front(resolve('output', journal[editor]!.requestFile!))), 'Editorial request');
              bind('editPreview', String(object(source.preview, 'Editorial preview').file));
              if (id === 's06-final') {
                requireValid(request.previous === undefined && request.reuseFromTimeline === undefined,
                  'Director FINAL derives its lineage from verified tasks');
                request.previous = pins['s06-provisional']!;
                request.reuseFromTimeline = pins['s05-draft']!;
                request.reuseMedia = true;
              }
            }
            if (id === 's07') {
              bind('approvedAudioRequest', journal['s06-final']?.requestFile);
              bind('audioQa', fromTask('s06-final', 'technical-qa-receipt.json'));
              if(request.typography!==undefined){
                const typography=object(request.typography,'Delegated typography');
                requireValid(typography.approval===undefined,'Director typography approval comes from Creative Review Package');
                const directions=object(typography.direction,'Delegated typography direction');
                const audio=object(pins['s06-final'],'Approved audio pin');
                const receipt=object(JSON.parse(front(resolve('output',fromTask('s06-final','technical-qa-receipt.json')))),
                  'Approved audio receipt');
                requireValid((directions.pictureSha256===undefined||directions.pictureSha256===receipt.sourceVideoSha256)&&
                  (directions.audioFingerprint===undefined||directions.audioFingerprint===audio.reviewFingerprint),
                  'Delegated typography dependency pin mismatch');
                const direction={...directions,pictureSha256:receipt.sourceVideoSha256,audioFingerprint:audio.reviewFingerprint};
                request.typography={direction,approval:{reviewer:'DIRECTOR_DELEGATE',fingerprint:sha256(canonical(direction)),
                  creativeFingerprint:authority.fingerprint}};
              }
            }
          }
          checkRequestFiles(request);
          const fingerprint = sha256(canonical({request, deps: task.dependencies.map(dep => pins[dep]!), version: 1,
            ...(authority ? {director: {policy: directorVersion, script: brief.script, direction: brief.metadata}} : {})}));
          let entry = journal[id];
          let doc: Record<string, Json>;
          const reused = entry?.fingerprint === fingerprint;
          if (reused && entry) {
            doc = verifyPin(id, entry.pin);
            if (authority && id !== 's07') {
              decisions.push(delegatedDecision(id, authority, entry.pin.reviewFingerprint, entry.pin, true));
            }
          } else {
            const cli = fileURLToPath(new URL('../skills/' + t.skill.toLowerCase() + '/cli.ts', import.meta.url));
            const snapshot = (body: Json, suffix: string) => {
              const file = resolve('output', 'r101-' + runId + '-' + id + '-' + fingerprint + suffix + '.json');
              if (!existsSync(file)) writeFileSync(file, encode(body), {flag: 'wx'});
              requireValid(realpathSync(file) === file && canonical(JSON.parse(front(file))) === canonical(body), 'Request snapshot differs');
              return file;
            };
            let native = request;
            if (id === 's01' && object(request.analysis ?? {}, 'S01 analysis').approval == null) {
              const requestPath = snapshot(request, '');
              const result = spawnSync(process.execPath, ['--disable-warning=MODULE_TYPELESS_PACKAGE_JSON', cli, requestPath,
                '--review-preview'], {encoding: 'utf8', windowsHide: true, timeout: 30_000});
              requireValid(result.status === 0 && !result.error, result.stderr || result.error?.message || 'S01 review preview failed');
              const preview = object(JSON.parse(result.stdout), 'Native semantic preview');
              save('s01-review-preview.json', preview);
              if (authority) {
                const decision = delegatedDecision(id, authority, preview.fingerprint, preview);
                decisions.push(decision);
                native = {...request, analysis: {...object(request.analysis, 'Authored semantic analysis'), approval: decision.native}};
              }
            }
            if (authority && id === 's05-freeze') {
              const draft = object(pins['s05-draft'], 'Verified DRAFT');
              const decision = delegatedDecision(id, authority, draft.reviewFingerprint, draft, true);
              decisions.push(decision);
              native = {...request, approval: decision.native};
            }
            if (authority && id === 's06-final') native = {...request, reviewCandidate: true};
            const execute = (body: Json, suffix: string) => {
              checkRequestFiles(body);
              const requestPath = snapshot(body, suffix);
              const executorRun = 'r101-' + runId + '-' + id + '-' + fingerprint.slice(0, 24) + suffix;
              const run = spawnSync(process.execPath, ['--disable-warning=MODULE_TYPELESS_PACKAGE_JSON', cli, requestPath, executorRun],
                {encoding: 'utf8', windowsHide: true, timeout: 600_000, maxBuffer: 16 * 1024 * 1024});
              const report = run.stdout.trim() ? object(JSON.parse(run.stdout), 'Executor report') : {};
              save(id + suffix + '-execution.json', {executorRun, exitCode: run.status, report, stderr: run.stderr, error: run.error?.message});
              const step = report.steps ? object((report.steps as Json[])[0], 'Runtime step') : object(report.step ?? {}, 'Runtime step');
              if (run.status !== 0 || step.state !== 'VERIFIED') {
                const issue = object(step.issue ?? {}, 'Runtime issue');
                status = issue.kind === 'REVIEW' ? 'WAITING_APPROVAL' : 'BLOCKED';
                engineeringIssues.push({task: id, gate: t.gate,
                  issue: String(issue.message ?? report.issue ?? run.error?.message ?? (run.stderr || 'Executor did not verify')), report});
                return null;
              }
              requireValid(report.mode === 'EXECUTION' && step.key === t.skill, 'Unexpected executor identity');
              const ref = object(step.ref, 'Artifact ref'), file = join(String(report.outputDirectory), t.file);
              const exportBytes = readInput(resolve('output'), fromOutput(file));
              const exportDoc = object(JSON.parse(exportBytes.toString('utf8')), 'Task export');
              const pin = {id: ref.id, revision: ref.revision, file: fromOutput(file), checkpoint: fromOutput(String(report.checkpointPath)),
                artifactSha256: ref.sha256, exportSha256: sha256(exportBytes), reviewFingerprint: reviewFingerprint(exportDoc)};
              return {pin, doc: verifyPin(id, pin), requestFile: fromOutput(requestPath)};
            };
            let result = execute(native, native === request ? '' : '-director');
            if (!result) break;
            if (authority && (id === 's02' || id === 's03' || id === 's04' || id === 's05-draft' ||
              id === 's06-provisional' || id === 's06-final')) {
              const v = object(result.doc.validation, 'Native technical validation');
              requireValid(v.technical === 'PASS' && (id !== 's04' && id !== 's05-draft' || v.previewTechnical === 'PASS'),
                'Director requires verified technical preview before delegated decision');
              const decision = delegatedDecision(id, authority, result.pin.reviewFingerprint, result.pin);
              decisions.push(decision);
              const previous = id === 's02' || id === 's03' || id === 's04'
                ? {file: result.pin.file, sha256: result.pin.exportSha256} : result.pin;
              const {reviewCandidate: _candidate, reuseFromTimeline: _from, ...body} = native;
              result = execute({...body, previous, approval: decision.native,
                ...(t.skill === 'S06' ? {reuseMedia: true} : {})}, '-approved');
              if (!result) break;
              requireValid(result.pin.reviewFingerprint === decision.fingerprint, 'Native review content changed during approval');
            }
            doc = result.doc;
            entry = {fingerprint, pin: result.pin, ...(authority ? {requestFile: result.requestFile} : {})};
          }
          requireValid(entry, 'Missing verified task entry');
          if (!handoff(id, doc)) {
            status = 'WAITING_APPROVAL';
            engineeringIssues.push({task: id, gate: t.gate, issue: 'Verified preview requires native handoff approval', report: entry.pin});
            break;
          }
          if (!reused) {
            journal[id] = entry;
            persist();
          }
          pins[id] = entry.pin;
          completed.push({id, pin: entry.pin, reused});
          qaResults.push({id, validation: doc.validation ?? doc.receipt});
          status = id === 's07' ? 'REVIEW_CANDIDATE' : 'WAITING_INPUT';
        } catch (error) {
          status = 'BLOCKED';
          engineeringIssues.push({task: id, gate: t.gate, issue: (error as Error).message});
          break;
        }
      }
    }
    const scriptIssues: Json[] = [];
    if (pins.s01) {
      const doc = verifyPin('s01', object(pins.s01, 'Script pin'));
      if (Array.isArray(doc.issues)) scriptIssues.push(...doc.issues);
    } else if (existsSync(join(dir, 's01-review-preview.json')) && engineeringIssues.some(i => i.task === 's01')) {
      const preview = JSON.parse(front(join(dir, 's01-review-preview.json')));
      if (Array.isArray(preview.content?.issues)) scriptIssues.push(...preview.content.issues);
    }
    const audioPin = pins['s06-final'] ?? pins['s06-provisional'];
    const actualNarrationTiming = audioPin ? (() => {
      const data = loadPinnedArtifact(resolve('output'), audioPin, 'S06', 'AudioCaptionBundle', 1).artifactData;
      const timing = object(object(data, 'Audio payload').result, 'Audio evidence').voiceTiming;
      return Array.isArray(timing) && timing.length ? timing : null;
    })() : null;
    const missingCapabilities = brief.assessments.filter(r => r.status !== 'VERIFIED' && r.status !== 'SUPPORTED_NOT_TESTED');
    const affectedTasks = new Set(engineeringIssues.map(i => i.task));
    for (const task of graph) if (task.dependencies.some(dep => affectedTasks.has(dep))) affectedTasks.add(task.id);
    const feedback = {version: 'PFR-1.0', script: brief.reference, capabilityProfileVersion: capabilityProfile.version,
      ...(creative ? {productionPolicy: policy, creativeApproval: authority, creativeIssue,
        creativeReviewFingerprint: creative.fingerprint, delegatedDecisions: decisions,
        humanPlayback: status === 'REVIEW_CANDIDATE' ? 'PENDING' : 'NOT_RUN'} : {}),
      status, completedTasks: completed, missingCapabilities, scriptIssues, engineeringIssues,
      affectedTasks: [...affectedTasks], actualNarrationTiming, recommendedScriptAdjustments: [],
      artifactReferences: pins, qaResults, limitations: ['Creative plans supplied by Master',
        'Review and format changes never authorize automatic creative retry']};
    save('plan.json', plan);
    save('feedback.json', feedback);
    console.log(encode(feedback).trimEnd());
  } finally {
    rmSync(lock);
  }
}

try {
  main();
} catch (error) {
  console.error((error as Error).message);
  process.exitCode = 1;
}
