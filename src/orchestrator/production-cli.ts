import {spawnSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {existsSync, mkdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync} from 'node:fs';
import {basename, join, posix, relative, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {loadPinnedArtifact} from '../skills/s02/input.ts';
import {mediaPath} from '../skills/s06/executor.ts';
import {list, object, readInput, requireValid, sha256, string} from '../skills/s01/input.ts';
import {capabilityProfile, adaptScript} from './production-input.ts';
import {dependencies, handoff, productionTasks, requestFor, taskIds} from './production-plan.ts';
import type {TaskId} from './production-plan.ts';
import {canonical} from './runtime.ts';
import type {Json} from './runtime.ts';
import {creativeAuthorization, creativePackage, delegatedDecision, scopedTemplates,selectPolicy} from './director-policy.ts';
import {bindFreezeAlignment,durationPreflight,failureDisposition,scriptProposal,taskFingerprint} from './production-routing.ts';
import {educationalDirection} from '../typography/planning.ts';
import {resolveBindings} from './runtime-bindings.ts';
import type {BindingProof} from './runtime-bindings.ts';
import {materializePreview} from './technical-preview.ts';
import {loadAudioRequest} from '../skills/s06/input.ts';
import {compileAudio} from '../skills/s06/planner.ts';
import {soundDesignPreview} from '../skills/s06/sound-design.ts';
import {requiredCoverage} from '../skills/s06/coverage.ts';
import {productionProfilePlan} from './production-profiles.ts';
import {measureEarlyVoice} from './early-voice.ts';
import {checkCreativeHandoff,checkCreativeRender,nativeCreative} from './native-creative.ts';
import {compileNativePreview,creativeEventOrder} from './native-preview-input.ts';
import {checkNativePreviewAssets,checkNativePreviewOrder,loadNativePreview,renderNativePreview} from './native-preview.ts';
import {loadRenderRequest} from '../skills/s07/input.ts';
import {readParityPreview,renderedParity,structuralParity} from './creative-parity.ts';
import type {Picture} from './creative-parity.ts';
import {assertAutonomousAudioRights,autonomousAuthorization,autonomousIntake,autonomousReceipt,deliverAutonomous,localAudioResources} from './autonomous-policy.ts';
import type {AutonomousAuthority} from './director-policy.ts';

type Entry = {fingerprint: string; pin: Record<string, Json>; requestFile?: string; requestSha256?:string};
type Journal = Partial<Record<TaskId, Entry>>;
type Checkpoint = {sha256:string;payload:{version:number;runId:string;tasks:Journal}};
const encode = (value: unknown) => JSON.stringify(value, null, 2) + '\n';
const front = (name: string) => readFileSync(name, 'utf8');
const fromOutput = (path: string) => relative(resolve('output'), resolve(path)).replaceAll('\\', '/');
const reviewFingerprint = (doc: Record<string, Json>) =>
  doc.reviewFingerprint ?? object(doc.validation, 'Task validation').reviewFingerprint;
const listVoice=(value:Json|undefined)=>Array.isArray(value)&&value.length>0;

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

function parseCheckpoint(bytes:string,runId:string):Checkpoint{
  const envelope=JSON.parse(bytes) as Checkpoint;
  requireValid(envelope?.payload&&sha256(canonical(envelope.payload))===envelope.sha256&&
    envelope.payload.runId===runId&&envelope.payload.version===1,'Invalid production checkpoint');
  return envelope;
}

function taskContext(runId:string,id:TaskId){
  const root=resolve('output');
  const checkpoint='production/'+runId+'/checkpoint.json';
  // Read through the output path guard before trusting any pinned locator.
  const envelope=parseCheckpoint(readInput(root,checkpoint).toString('utf8'),runId);
  const task=productionTasks[id];
  const upstream=dependencies(id).map(key=>{
    const entry=envelope.payload.tasks[key];
    if(!entry)return {task:key,status:'MISSING'};
    const doc=verifyPin(key,entry.pin);
    requireValid(handoff(key,doc),'Invalid upstream handoff: '+key);
    return {task:key,status:'VERIFIED',pin:entry.pin};
  });
  return {version:'TASK-CONTEXT-1.0',runId,task:id,role:task.skill,artifact:task.kind,gate:task.gate,
    checkpoint:{file:checkpoint,sha256:envelope.sha256},upstream,ready:upstream.every(p=>p.status==='VERIFIED'),
    executionAuthority:'MASTER_ONLY',scratch:'output/production-scratch/'+runId+'/'+id+'/',
    acceptance:'Use exact upstream pins and report QA evidence; return proposed outputs to Master.'};
}

function main() {
  const started=performance.now();
  const args = process.argv.slice(2);
  if(args[0]==='resources'){
    const [,catalog,usage,profile,mood]=args;
    requireValid(args.length===5&&catalog&&usage&&profile&&mood,'Usage: resources <catalog.json> <usage> <profile> <mood>');
    console.log(encode(localAudioResources(resolve('output'),JSON.parse(front(catalog)),usage,profile,mood)).trimEnd());
    return;
  }
  const policyArg = args.find(a => a.startsWith('--policy='));
  const preferenceArg=args.find(a=>a.startsWith('--preferences='));
  const scopeArg=args.find(a=>a.startsWith('--scope='));
  const receiptArg=args.find(a=>a.startsWith('--preview-receipt='));
  const shotsArg=args.find(a=>a.startsWith('--preview-shots='));
  const intakeArg=args.find(a=>a.startsWith('--intake='));
  const selfReviewArg=args.find(a=>a.startsWith('--self-review='));
  const taskArg=args.find(a=>a.startsWith('--task='));
  const compact=args.includes('--compact');
  const [command, runId, source, requests, authorizationFile, ...extra] =
    args.filter(a=>![policyArg,preferenceArg,scopeArg,receiptArg,shotsArg,intakeArg,selfReviewArg,taskArg,'--compact'].includes(a));
  const validRun=!!runId&&/^[a-z0-9][a-z0-9-]{0,47}$/.test(runId);
  if(command==='context'){
    const id=taskArg?.slice('--task='.length) as TaskId|undefined;
    requireValid(validRun&&!source&&id&&Object.hasOwn(productionTasks,id),'Usage: context <run-id> --task=<task-id>');
    console.log(encode(taskContext(runId,id)).trimEnd());
    return;
  }
  if (command === 'profile' && !runId) {
    console.log(encode(capabilityProfile).trimEnd());
    return;
  }
  requireValid(!taskArg&&(command === 'plan' || command === 'run'||command==='preview'||command==='authorize') && validRun &&
    source && !extra.length, 'Usage: production:run -- (plan|run|preview) <run-id> <script.txt|.md|.json> [requests.json], or profile');
  const brief = adaptScript(basename(source), readFileSync(source));
  const submitted = requests ? object(JSON.parse(front(requests)), 'Engineering requests') : {};
  const scope=scopeArg?JSON.parse(front(scopeArg.slice('--scope='.length))) as Json:undefined;
  const education=scope===undefined?educationalDirection(brief.script,brief.metadata.captionsAndOnScreenText,submitted):
    {templates:scopedTemplates(brief,scope,submitted),mapped:0,suggestions:[]};
  const templates=education.templates;
  requireValid(Object.keys(templates).every(key => taskIds.some(id => id === key)), 'Unknown production task request');
  const graph = taskIds.map(id => ({id, skill: productionTasks[id].skill, dependencies: dependencies(id), gate: productionTasks[id].gate}));
  const policy = selectPolicy(brief, policyArg?.slice('--policy='.length));
  const autonomous=policy==='AUTONOMOUS_PRODUCTION';
  requireValid(!authorizationFile || policy !== 'ENGINEERING', 'Creative authorization requires bounded production');
  requireValid(scope===undefined||policy!=='ENGINEERING','Scoped delegation requires bounded production');
  requireValid(!intakeArg||autonomous,'Autonomous intake requires AUTONOMOUS_PRODUCTION');
  const preferences=preferenceArg ? JSON.parse(front(preferenceArg.slice('--preferences='.length))) as Json : {};
  const proposal={...scriptProposal(brief,templates,preferences),productionProfiles:productionProfilePlan(brief.script,brief.metadata)};
  const nativePackage=nativeCreative(brief,scope,policy);
  const intake=intakeArg?autonomousIntake(runId,brief,scope!,JSON.parse(front(intakeArg.slice('--intake='.length)))):undefined;
  if(autonomous&&command!=='plan')requireValid(nativePackage&&intake,'Autonomous production requires bounded native recipes and intake');
  requireValid(!receiptArg||nativePackage&&command!=='preview','Preview receipt requires a native package plan or run');
  requireValid(!shotsArg||command==='preview','Preview shots are only accepted by the preview command');
  if(command==='preview'){
    requireValid(nativePackage&&scope&&shotsArg&&!authorizationFile&&brief.status==='READY','Native preview requires a ready bounded package and shot selection');
    checkRequestFiles(templates);
    const compiled=compileNativePreview(brief,scope,templates,nativePackage,shotsArg.slice('--preview-shots='.length).split(','));
    const preview=renderNativePreview(runId,nativePackage,compiled);
    const {file,sha256:checksum,receipt}=preview;
    const review=creativePackage(runId,brief,templates,preferences,scope,{file,sha256:checksum,receipt});
    console.log(encode({nativePreview:{file,sha256:checksum,cacheHit:preview.cacheHit},
      creativeReviewPackage:compact?{fingerprint:review.fingerprint}:review,
      productionReady:false}).trimEnd());
    return;
  }
  const nativePreview=receiptArg&&nativePackage?loadNativePreview(runId,nativePackage,receiptArg.slice('--preview-receipt='.length)):undefined;
  const creative = policy !== 'ENGINEERING' ? creativePackage(runId, brief, templates, preferences,scope,nativePreview) : null;
  const selfReview=selfReviewArg?JSON.parse(front(selfReviewArg.slice('--self-review='.length))) as Json:undefined;
  if(command==='authorize'){
    requireValid(autonomous&&intake&&creative&&selfReview&&brief.status==='READY'&&!authorizationFile,'Autonomous authorization requires ready intake and native preview review');
    checkRequestFiles(templates);
    checkRequestFiles(scope!);
    console.log(encode(autonomousReceipt(creative,intake,selfReview)).trimEnd());
    return;
  }
  const autoAuthority=autonomous&&command==='run'?(()=>{
    requireValid(creative&&intake&&selfReview&&authorizationFile&&brief.status==='READY','Autonomous production requires a verified authorization receipt and native self-review');
    checkRequestFiles(scope!);
    return autonomousAuthorization(autonomousReceipt(creative,intake,selfReview),JSON.parse(front(authorizationFile)));
  })():null;
  const plan = {policy, reference: brief.reference, metadata: brief.metadata,durationPreflight:durationPreflight(brief,scope),
    requirements: brief.assessments, preflight: brief.status, tasks: graph,
    proposal,
    educationalGraphics:{mapped:education.mapped,suggestions:education.suggestions},
    ...(nativePackage?{nativePreviewStatus:nativePreview?'RENDERED':'REQUIRED_BEFORE_AUTHORIZATION'}:{}),
    ...(creative ? {creativeReviewPackage: creative} : {})};
  if (command === 'plan') {
    console.log(encode(compact?{policy,preflight:brief.status,reference:brief.reference,tasks:graph,requirements:brief.assessments,durationPreflight:plan.durationPreflight,
      nativePreviewStatus:plan.nativePreviewStatus,creativeReviewPackage:creative?{fingerprint:creative.fingerprint}:undefined}:plan).trimEnd());
    return;
  }
  const dir = resolve('output/production', runId);
  mkdirSync(dir, {recursive: true});
  requireValid(realpathSync(dir) === dir, 'Redirected production workspace');
  const lock = join(dir, 'writer.lock');
  writeFileSync(lock, String(process.pid), {flag: 'wx'});
  try {
    const checkpoint = join(dir, 'checkpoint.json');
    const envelope = existsSync(checkpoint) ? parseCheckpoint(front(checkpoint),runId) : null;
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
    const engineeringIssues: {task: TaskId; issue: string; gate: string; report?: Json; disposition?:ReturnType<typeof failureDisposition>}[] = [];
    const nativeRuns:{task:TaskId;runId:string;seconds:number;attempts:number|null;runtimeCacheHit:boolean}[]=[];
    let coordinatorChildCalls=0,childOutputBytes=0,renderedParitySeconds:number|null=null;
    const executeChild=(args:string[],timeout:number)=>{
      const child=spawnSync(process.execPath,args,{encoding:'utf8',windowsHide:true,timeout,maxBuffer:16*1024*1024});
      coordinatorChildCalls++;
      childOutputBytes+=Buffer.byteLength(child.stdout??'')+Buffer.byteLength(child.stderr??'');
      return child;
    };
    const runtimeBindings:Partial<Record<TaskId,BindingProof[]>>={};
    let earlyVoice:ReturnType<typeof measureEarlyVoice>|undefined;
    let status: string = brief.status;
    let authority: ReturnType<typeof creativeAuthorization> | AutonomousAuthority = autoAuthority;
    let localDelivery: ReturnType<typeof deliverAutonomous> | null = null;
    let creativeIssue: string | null = null;
    let creativeParity:Record<string,Json>|undefined=nativePackage?{status:'NOT_EVALUATED'}:undefined;
    if (creative && brief.status === 'READY' && !autonomous) {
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
          const savedRequest=(task:TaskId)=>{
            const file=journal[task]?.requestFile;
            requireValid(file,'Missing verified Director request for '+task);
            const bytes=readInput(resolve('output'),file);
            requireValid(journal[task]?.requestSha256===sha256(bytes),'Stored Director request integrity mismatch');
            return object(JSON.parse(bytes.toString('utf8')),'Verified Director request');
          };
          let template=templates[id];
          if(template===undefined&&authority&&id==='s05-freeze'){
            const {previous:_p,approval:_a,edit,...draft}=savedRequest('s05-draft');
            template={...draft,edit:{...object(edit,'Draft edit'),state:'FROZEN'}};
          }
          if(template===undefined&&authority&&id==='s06-final'){
            const plan=object(savedRequest('s06-provisional').plan,'Verified provisional plan');
            if(scope!==undefined&&plan.soundDesign!==undefined){
              const {approval:_approval,...soundDesign}=object(plan.soundDesign,'Verified provisional sound design');
              template={plan:{...plan,soundDesign}};
            }else template={plan};
          }
          if (template === undefined && id !== 's01') {
            status = 'WAITING_INPUT';
            engineeringIssues.push({task: id, issue: 'Author the executor request for this task', gate: t.gate});
            break;
          }
          if(scope!==undefined&&authority&&id==='s02'&&object(scope,'Approved scope').earlyVoice!==undefined){
            const pin=object(pins.s01,'Verified S01 pin');
            earlyVoice=measureEarlyVoice(brief,scope,verifyPin('s01',pin),pin);
            save('early-voice.json',earlyVoice);
          }
          if(scope!==undefined&&authority){
            const resolved=resolveBindings(id,template??{},producer=>{
              if(producer==='early-voice'){
                requireValid(earlyVoice,'Measured early voice is required before materializing this recipe');
                return earlyVoice;
              }
              const pin=object(pins[producer],'Verified binding source');
              return {pin,document:verifyPin(producer,pin)};
            },(file,digest)=>requireValid(sha256(readInput(resolve('output'),file))===digest,'Bound file checksum mismatch'));
            template=resolved.request;
            runtimeBindings[id]=resolved.trace;
          }
          const request = requestFor(id, template ?? {}, brief, pins);
          if(scope!==undefined&&authority&&id==='s01'&&journal.s01){
            const prior=journal.s01.pin;
            const document=verifyPin('s01',prior);
            const priorSource=Array.isArray(document.sources)&&document.sources.length===1?
              object(document.sources[0],'Previous canonical source'):null;
            requireValid(priorSource?.key==='canonical'&&priorSource.sha256===sha256(brief.script)&&
              priorSource.originalText===brief.script,'Scoped semantic recovery requires the same canonical script');
            const currentAnalysis=object(request.analysis,'Proposed semantic classification');
            const priorAnalysis=object(document.reviewInput,'Prior semantic classification');
            const {approval:_old,...priorEvidence}=priorAnalysis;
            if(canonical(priorEvidence)!==canonical(currentAnalysis))
              request.previous={file:prior.file,sha256:prior.exportSha256};
            else{
              const saved=savedRequest('s01');
              if(saved.previous!==undefined)request.previous=saved.previous;
            }
          }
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
              const source=savedRequest('s04');
              bind('approvedMotionRequest', journal.s04?.requestFile);
              bind('renderProps', fromTask('s04', 'render-props.json'));
              bind('motionQa', fromTask('s04', 'technical-qa-receipt.json'));
              bind('motionPreview', String(object(source.preview, 'Motion preview').file));
              if(id==='s05-freeze'){
                const draftPin=object(pins['s05-draft'],'Verified DRAFT pin');
                const draftDoc=verifyPin('s05-draft',draftPin);
                const edit=object(request.edit,'Freeze edit');
                const reviewed=object(object(draftDoc.reviewContent,'DRAFT review').edit,'Reviewed edit');
                if(reviewed.audioIntent==='VOICE_REQUIRED'||listVoice(reviewed.voice)){
                  const file=fromTask('s06-provisional','alignment-feedback.json');
                  bind('alignmentEvidence',file);
                  const evidence=object(request.alignmentEvidence,'Pinned alignment');
                  const resolved=bindFreezeAlignment(JSON.parse(front(resolve('output',file))),String(evidence.sha256),draftPin);
                  requireValid(edit.alignment===undefined||canonical(edit.alignment)===canonical(resolved),'Conflicting freeze alignment');
                  request.edit={...edit,alignment:resolved};
                }
              }
            }
            if (id === 's06-provisional' || id === 's06-final') {
              const editor = id === 's06-final' ? 's05-freeze' : 's05-draft';
              const source=savedRequest(editor);
              bind('approvedEditRequest', journal[editor]?.requestFile);
              bind('renderProps', fromTask(editor, 'render-props.json'));
              bind('editQa', fromTask(editor, 'technical-qa-receipt.json'));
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
              savedRequest('s06-final');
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
                request.typography={direction,approval:{reviewer:autonomous?'AUTONOMOUS_SYSTEM':'DIRECTOR_DELEGATE',fingerprint:sha256(canonical(direction)),
                  creativeFingerprint:authority.fingerprint}};
              }
            }
          }
          checkRequestFiles(request);
          if(nativePackage&&id==='s07')checkCreativeRender(nativePackage,request,
            verifyPin('s05-freeze',object(pins['s05-freeze'],'Frozen timeline pin')));
          const fingerprint = taskFingerprint(id,request,pins,policy);
          const snapshot = (body: Json, suffix: string) => {
            const identity=scope===undefined?fingerprint:sha256(canonical({fingerprint,body}));
            const file = resolve('output', 'r101-' + runId + '-' + id + '-' + identity + suffix + '.json');
            if (!existsSync(file)) writeFileSync(file, encode(body), {flag: 'wx'});
            requireValid(realpathSync(file) === file && canonical(JSON.parse(front(file))) === canonical(body), 'Request snapshot differs');
            return file;
          };
          if(intake&&(id==='s06-provisional'||id==='s06-final')){
            const audioPlan=object(request.plan,'Autonomous audio plan');
            const measuredWavs=new Set(earlyVoice?.document.segments.map(s=>canonical(s.wav))??[]);
            for(const value of list(audioPlan.assets??[],'Autonomous audio assets')){
              const asset=object(value,'Autonomous audio asset');
              requireValid(asset.provider==='IMPORTED','Autonomous audio requires pinned imported assets');
              const hash=string(asset.sha256,'Autonomous audio SHA-256');
              if(!measuredWavs.has(canonical(asset)))assertAutonomousAudioRights(intake,{sha256:hash,
                source:string(asset.source,'Audio source'),license:string(asset.license,'Audio license')});
            }
          }
          let parityInput:{preview:Picture;final:Picture}|undefined;
          if(id==='s07'&&nativePackage&&nativePreview){
            const input=loadRenderRequest(snapshot(request,''));
            const props=JSON.parse(input.props.toString('utf8')) as Picture;
            checkNativePreviewOrder(nativePreview.receipt,creativeEventOrder(nativePackage,input.typography?.overlay.cues??[],
              props.motion.shots,input.map.clips));
            const preview=readParityPreview(nativePreview);
            const final={...props,timeline:input.map,typography:input.typography?.overlay};
            const selected=list(object(nativePreview.receipt.selection,'Preview selection').shots,'Preview shot keys').map(key=>string(key,'Shot key'));
            const issues=structuralParity(nativePackage,preview,final,selected);
            if(issues.length){
              creativeParity={status:'FAIL',structural:'FAIL',issues};
              requireValid(false,issues.join('; '));
            }
            parityInput={preview,final};
          }
          const checkHandoff=(doc:Record<string,Json>)=>{
            checkCreativeHandoff(nativePackage,id,doc,request);
            if(id==='s03'&&nativePreview)checkNativePreviewAssets(nativePreview.receipt,doc);
          };
          let entry = journal[id];
          let doc: Record<string, Json>;
          const reused = entry?.fingerprint === fingerprint;
          if (reused && entry) {
            doc = verifyPin(id, entry.pin);
            checkHandoff(doc);
            if (authority && id !== 's07') {
              decisions.push(delegatedDecision(id, authority, entry.pin.reviewFingerprint, entry.pin, true));
            }
          } else {
            const cli = fileURLToPath(new URL('../skills/' + t.skill.toLowerCase() + '/cli.ts', import.meta.url));
            let native = request;
            if (id === 's01' && object(request.analysis ?? {}, 'S01 analysis').approval == null) {
              const requestPath = snapshot(request, '');
              const result = executeChild(['--disable-warning=MODULE_TYPELESS_PACKAGE_JSON', cli, requestPath,'--review-preview'],30_000);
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
              const identity=scope===undefined?fingerprint:sha256(canonical({fingerprint,body}));
              const executorRun = 'r101-' + runId + '-' + id + '-' + identity.slice(0, 24) + suffix;
              const nativeStart=performance.now();
              const run = executeChild(['--disable-warning=MODULE_TYPELESS_PACKAGE_JSON', cli, requestPath, executorRun],600_000);
              let report:Record<string,Json>={};
              try{if(run.stdout?.trim())report=object(JSON.parse(run.stdout),'Executor report');}
              catch{report={issue:'Native executor returned incomplete or invalid JSON'};}
              save(id + suffix + '-execution.json', {executorRun, exitCode: run.status, report, stderr: run.stderr, error: run.error?.message});
              const step = report.steps ? object((report.steps as Json[])[0], 'Runtime step') : object(report.step ?? {}, 'Runtime step');
              nativeRuns.push({task:id,runId:executorRun,seconds:(performance.now()-nativeStart)/1000,
                attempts:Array.isArray(step.attempts)?step.attempts.length:null,runtimeCacheHit:step.cacheHit===true});
              if (run.status !== 0 || step.state !== 'VERIFIED') {
                const issue = object(step.issue ?? {}, 'Runtime issue');
                const disposition=failureDisposition(issue.kind,(run.error as NodeJS.ErrnoException|undefined)?.code==='ETIMEDOUT');
                status = disposition.status;
                engineeringIssues.push({task: id, gate: t.gate,
                  issue: String(issue.message ?? report.issue ?? run.error?.message ?? (run.stderr || 'Executor did not verify')), report,disposition});
                return null;
              }
              requireValid(report.mode === 'EXECUTION' && step.key === t.skill, 'Unexpected executor identity');
              const ref = object(step.ref, 'Artifact ref'), file = join(String(report.outputDirectory), t.file);
              const exportBytes = readInput(resolve('output'), fromOutput(file));
              const exportDoc = object(JSON.parse(exportBytes.toString('utf8')), 'Task export');
              const pin = {id: ref.id, revision: ref.revision, file: fromOutput(file), checkpoint: fromOutput(String(report.checkpointPath)),
                artifactSha256: ref.sha256, exportSha256: sha256(exportBytes), reviewFingerprint: reviewFingerprint(exportDoc)};
              return {pin, doc: verifyPin(id, pin), requestFile: fromOutput(requestPath),requestSha256:sha256(readFileSync(requestPath))};
            };
            if (scope!==undefined && authority && (id==='s06-provisional'||id==='s06-final')) {
              const plan=object(native.plan,'Native audio plan');
              if (plan.soundDesign!==undefined) {
                const design=object(plan.soundDesign,'Bounded sound design');
                requireValid(design.approval===undefined,'Bounded sound design cannot supply its own approval');
                const input=loadAudioRequest(snapshot(native,'-sound-design-preview'));
                const compiled=compileAudio(input);
                for(const cue of compiled.cues.filter(cue=>cue.role!=='VOICE')){
                  const asset=compiled.assets.find(asset=>asset.id===cue.assetId);
                  requireValid(asset?.provider==='IMPORTED','Delegated supplemental audio requires a pinned imported asset');
                }
                const preview=soundDesignPreview(input,compiled);
                requireValid(preview,'Native sound design is missing');
                requiredCoverage(input,compiled,new Set(preview.content.events.map(event=>event.cueId)));
                const decision=delegatedDecision(id,authority,preview.fingerprint,preview);
                decisions.push(decision);
                native={...native,plan:{...plan,soundDesign:{...design,approval:decision.native}}};
              }
            }
            let result = execute(native, native === request ? '' : '-director');
            if (!result) break;
            if(scope!==undefined&&authority&&(id==='s04'||id==='s05-draft')&&native.preview===undefined){
              requireValid(object(result.doc.validation,'Draft technical validation').technical==='PASS','Technical draft required before render');
              const evidence=materializePreview(id,result.doc,result.pin);
              save(id+'-technical-preview.json',evidence);
              const previous=id==='s04'?{file:result.pin.file,sha256:result.pin.exportSha256}:result.pin;
              native={...native,previous,preview:evidence.binding};
              result=execute(native,'-preview');
              if(!result)break;
            }
            if (authority && (id === 's02' || id === 's03' || id === 's04' || id === 's05-draft' ||
              id === 's06-provisional' || id === 's06-final')) {
              const v = object(result.doc.validation, 'Native technical validation');
              requireValid(v.technical === 'PASS' && (id !== 's04' && id !== 's05-draft' || v.previewTechnical === 'PASS'),
                'Director requires verified technical preview before delegated decision');
              checkHandoff(result.doc);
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
            checkHandoff(doc);
            entry = {fingerprint, pin: result.pin, ...(authority ? {requestFile: result.requestFile,requestSha256:result.requestSha256} : {})};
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
          if(id==='s07'&&nativePackage&&nativePreview&&parityInput){
            const parityStart=performance.now();
            creativeParity=renderedParity(nativePackage,nativePreview,parityInput.preview,parityInput.final,
              string(entry.pin.file,'Final artifact'),string(doc.artifactSha256,'Final MP4 checksum'));
            renderedParitySeconds=(performance.now()-parityStart)/1000;
            save('creative-parity.json',creativeParity);
            requireValid(creativeParity.status==='PASS','Creative parity '+creativeParity.status+'; see creative-parity.json');
          }
          if(id==='s07'&&intake){
            requireValid(doc.stage==='REVIEW_CANDIDATE'&&doc.productionReady===false&&doc.approval===null&&doc.render==='PASS',
              'Autonomous delivery requires a native review candidate without human approval');
            localDelivery=deliverAutonomous(resolve('output'),intake.channel,runId,
              posix.join(posix.dirname(string(entry.pin.file,'Final artifact')),'final-video.mp4'),
              string(doc.artifactSha256,'Final MP4 checksum'),creativeParity!);
          }
          status = id === 's07' ? 'REVIEW_CANDIDATE' : 'WAITING_INPUT';
        } catch (error) {
          if(creativeParity?.status==='NOT_EVALUATED'&&id!=='s01'){
            creativeParity={status:'BLOCKED',stage:id,reason:(error as Error).message};
          }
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
      ...(nativePackage?{nativeCreativePackage:{revision:nativePackage.revision,checksum:nativePackage.checksum,
        identityChecks:'RECIPE_AND_ARTIFACT_HANDOFF',renderedParity:creativeParity?.status??'NOT_EVALUATED'},creativeParity}:{}),
      ...(creative ? {productionPolicy: policy,...(autonomous?{autonomousAuthorization:authority,localDelivery,
        humanPlaybackApproved:false,creativeSelfReview:'INTERNAL_ACCEPTANCE_RECORDED'}:{creativeApproval:authority}), creativeIssue,
        creativeReviewFingerprint: creative.fingerprint, delegatedDecisions: decisions,
        humanPlayback: status === 'REVIEW_CANDIDATE' ? 'PENDING' : 'NOT_RUN'} : {}),
      status, completedTasks: completed, missingCapabilities, scriptIssues, engineeringIssues,
      affectedTasks: [...affectedTasks], actualNarrationTiming, recommendedScriptAdjustments: [],
      proposal,productionReady:false,artifactReferences: pins, qaResults,runtimeBindings,
      earlyVoice:earlyVoice?{pin:earlyVoice.pin,reportFile:earlyVoice.reportFile,cacheHit:earlyVoice.cacheHit}:null,
      execution:{elapsedSeconds:(performance.now()-started)/1000,coordinatorCacheHits:completed.filter(t=>t.reused).length,
        nativeRuns,retryBudgetPerNativeFingerprint:3,tokenUsage:null},
      limitations: ['Creative plans supplied by Master',
        'Review and format changes never authorize automatic creative retry']};
    save('plan.json', plan);
    save('feedback.json', feedback);
    const summary={version:'PRODUCTION-SUMMARY-1.0',runId,policy,status,productionReady:false,
      humanPlaybackApproved:autonomous?false:undefined,creativeIssue,creativeReviewFingerprint:creative?.fingerprint,
      completedTasks:completed.map(({id,reused})=>({id,reused})),
      blockers:engineeringIssues.map(({task,gate,issue})=>({task,gate,issue:issue.slice(0,400)})),
      parity:creativeParity?.status,localDelivery,elapsedSeconds:feedback.execution.elapsedSeconds,
      coordinatorCacheHits:feedback.execution.coordinatorCacheHits,
      checkpoint:fromOutput(checkpoint),feedback:fromOutput(join(dir,'feedback.json')),metrics:fromOutput(join(dir,'context-metrics.json'))};
    const full=encode(feedback).trimEnd(), short=encode(summary).trimEnd();
    const byteCount=(value:string)=>Buffer.byteLength(value+'\n');
    save('context-metrics.json',{coordinatorChildCalls,childOutputBytes,renderedParitySeconds,contextBytes:{full:byteCount(full),compact:byteCount(short),
      emitted:byteCount(compact?short:full)},coordinatorCacheHits:summary.coordinatorCacheHits,
      runtimeSeconds:summary.elapsedSeconds,codexToolCalls:'NOT_MEASURED',subagentInvocations:'NOT_MEASURED',
      tokens:'NOT_MEASURED',quota:'NOT_MEASURED'});
    console.log(compact?short:full);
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
