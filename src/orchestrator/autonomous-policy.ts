import {constants,copyFileSync,existsSync,mkdirSync,realpathSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {list,object,readInput,requireValid,sha256,string} from '../skills/s01/input.ts';
import {canonical} from './runtime.ts';
import type {Json} from './runtime.ts';
import type {Brief} from './production-plan.ts';
import type {AutonomousAuthority,creativePackage} from './director-policy.ts';

const hex=/^[a-f0-9]{64}$/u;
const channelFor=(profile:Json):'English'|'Biettuot'=>{
  const key=typeof profile==='string'?profile:'';
  requireValid(/english|vocabulary|grammar|pronunciation|language|conversation|quiz|knowledge|science|technology|history|nature|discovery|explainer/i.test(key),
    'Explicit delivery channel is required for an ambiguous content profile');
  return /english|vocabulary|grammar|pronunciation|language|conversation|quiz/i.test(key)?'English':'Biettuot';
};

export function autonomousIntake(runId:string,brief:Brief,scopeValue:Json,value:Json){
  const intake=object(value,'Autonomous production intake');
  requireValid(intake.version==='AUTONOMOUS-INTAKE-1.0'&&intake.runId===runId&&intake.scriptSha256===sha256(brief.script)&&
    typeof intake.ownerRequestSha256==='string'&&hex.test(intake.ownerRequestSha256),
    'Autonomous intake does not match the requested run or canonical script');
  const usage=intake.usage;
  requireValid(usage==='NONCOMMERCIAL'||usage==='COMMERCIAL','Explicit usage rights scope is required');
  const briefProfile=object(brief.metadata.productionBrief??{},'Production brief').contentProfile;
  const channel=intake.channel??channelFor(briefProfile);
  requireValid(channel==='English'||channel==='Biettuot','Unsupported delivery channel');
  const scope=object(scopeValue,'Autonomous scope');
  const recipes=object(scope.recipes,'Native production recipes');
  requireValid(['s02','s03','s04','s05-draft','s06-provisional','s07'].every(id=>Object.hasOwn(recipes,id)),
    'Autonomous production requires the complete native recipe chain');
  const rights=list(intake.rights??[],'Verified rights').map(item=>object(item,'Verified resource rights'));
  const speech=object(scope.earlyVoice??{},'Early voice');
  requireValid(speech.usage===undefined||speech.usage===usage,'Voice usage is outside the production scope');
  if(scope.voice==='REQUIRED')requireValid(scope.earlyVoice!==undefined,'Autonomous narration requires measured Early Voice');
  const voices=speech.casting===undefined?(speech.voiceId?[speech.voiceId]:[]):
    list(speech.casting,'Voice casting').map(row=>object(row,'Voice casting entry').voiceId);
  if(scope.earlyVoice!==undefined)requireValid(voices.length>0&&voices.every(id=>typeof id==='string'),
    'Autonomous Early Voice needs explicit voice IDs');
  for(const id of voices){
    const custom=typeof id==='string'&&/^CUSTOM_VN_/u.test(id);
    requireValid(!custom||usage==='NONCOMMERCIAL'&&speech.usage==='NONCOMMERCIAL','Custom voice requires noncommercial usage');
    requireValid(usage!=='COMMERCIAL'||rights.some(r=>r.voiceId===id&&r.usage===usage&&
      typeof r.evidence==='string'&&r.evidence.trim()),'Commercial voice eligibility evidence is missing');
  }
  return {channel:channel as 'English'|'Biettuot',usage,rights,intakeSha256:sha256(canonical(intake))};
}

export function assertAutonomousAudioRights(intake:ReturnType<typeof autonomousIntake>,asset:{sha256:string;source:string;license:string}){
  requireValid(!(intake.usage==='COMMERCIAL'&&/non.?commercial|\bcc.by.nc\b|research only|omnivoice|phi thương mại|không thương mại/i.test(asset.license+' '+asset.source)),
    'Restricted audio asset is outside the production usage scope');
  requireValid(intake.rights.some(r=>r.sha256===asset.sha256&&r.source===asset.source&&r.license===asset.license&&
    (r.usage===intake.usage||r.usage==='COMMERCIAL'&&intake.usage==='NONCOMMERCIAL')&&
    typeof r.evidence==='string'&&r.evidence.trim()),'Pinned audio rights evidence is missing');
}

/** Prepare candidate imports for the existing S06 plan and intake. This does not approve a cue. */
export function localAudioResources(root:string,value:Json,usage:string,profile:string,mood:string){
  requireValid((usage==='NONCOMMERCIAL'||usage==='COMMERCIAL')&&profile.trim()&&mood.trim(),'Resource selection requires usage, profile and mood');
  const catalog=object(value,'Local audio catalog');
  requireValid(catalog.version==='LOCAL-AUDIO-1.0','Unsupported local audio catalog');
  const ids=new Set<string>();
  const rows=list(catalog.assets,'Local audio assets').map(value=>{
    const row=object(value,'Local audio asset');
    const id=string(row.id,'Audio asset ID'),role=row.role;
    requireValid(/^[a-z][a-z0-9-]{0,63}$/u.test(id)&&!ids.has(id)&&(role==='MUSIC'||role==='SFX'),'Invalid or duplicate audio resource');
    ids.add(id);
    const profiles=list(row.profiles,'Content profiles').map(v=>string(v,'Content profile'));
    const moods=list(row.moods,'Audio moods').map(v=>string(v,'Audio mood'));
    const grant=row.usage;
    requireValid(grant==='COMMERCIAL'||grant==='NONCOMMERCIAL','Unknown audio usage grant');
    if(!profiles.includes(profile)||grant==='NONCOMMERCIAL'&&usage==='COMMERCIAL')return null;
    const file=string(row.file,'Audio resource locator'),hash=string(row.sha256,'Audio resource checksum');
    const source=string(row.source,'Audio source'),license=string(row.license,'Audio license');
    requireValid(typeof row.attribution==='string'&&row.attribution.trim(),'Explicit attribution or NONE is required');
    const evidence=object(row.evidence,'Verified rights evidence pin');
    const locator=string(evidence.file,'Rights evidence locator');
    requireValid(hex.test(hash)&&/\.(wav|mp3)$/iu.test(file)&&sha256(readInput(root,file))===hash&&
      typeof evidence.sha256==='string'&&sha256(readInput(root,locator))===evidence.sha256,'Local audio or rights evidence checksum mismatch');
    const rights={sha256:hash,source,license,usage:grant,evidence:locator+'#sha256='+evidence.sha256,attribution:row.attribution};
    assertAutonomousAudioRights({usage,rights:[rights],channel:'Biettuot',intakeSha256:''},rights);
    return {role,moodMatch:moods.includes(mood),asset:{id,provider:'IMPORTED',file,sha256:hash,source,license},rights};
  }).filter(row=>row!==null);
  const music=rows.filter(r=>r.role==='MUSIC'&&r.moodMatch).sort((a,b)=>a.asset.id.localeCompare(b.asset.id))[0]??null;
  const sfx=rows.filter(r=>r.role==='SFX');
  return {music,sfx,fallback:music?null:'NARRATION_ONLY_IF_MUSIC_OPTIONAL'};
}

export function autonomousReceipt(creative:ReturnType<typeof creativePackage>,intake:ReturnType<typeof autonomousIntake>,value:Json){
  const preview=creative.content.nativePreview;
  requireValid(creative.content.nativeCreativePackage&&preview,
    'Autonomous authorization requires the native package and rendered preview receipt');
  const review=object(value,'Internal creative review');
  requireValid(review.previewReceiptSha256===preview.sha256,'Internal creative review is stale');
  const selection=object(preview.selection,'Preview selection');
  const windows=list(selection.windows,'Preview windows').map(w=>object(w,'Preview window'));
  const components=list(selection.componentIds,'Preview component IDs');
  requireValid(components.length===creative.content.nativeCreativePackage.components.length&&
    creative.content.nativeCreativePackage.components.every(c=>components.includes(c.id)),
    'Autonomous preview does not cover every required creative component');
  const observations=list(review.observations,'Internal creative observations').map(row=>object(row,'Internal creative observation'));
  requireValid(windows.length>0&&windows.every(w=>observations.some(r=>r.shot===w.shot&&typeof r.frame==='number'&&
    Number.isSafeInteger(r.frame)&&r.frame>=Number(w.startFrame)&&r.frame<Number(w.endFrame)&&
    typeof r.observation==='string'&&r.observation.trim()&&r.decision==='ACCEPT')),
    'Internal creative acceptance evidence is missing for a previewed shot');
  return {version:'AUTONOMOUS-AUTHORIZATION-1.0',actor:'AUTONOMOUS_SYSTEM',runId:creative.content.runId,
    intakeSha256:intake.intakeSha256,fingerprint:creative.fingerprint,selfReviewSha256:sha256(canonical(review))};
}

export function autonomousAuthorization(expected:ReturnType<typeof autonomousReceipt>,value:Json):AutonomousAuthority{
  requireValid(canonical(expected)===canonical(value),'Autonomous authorization is stale or outside the production scope');
  return {kind:'AUTONOMOUS_EXECUTION',fingerprint:expected.fingerprint,intakeSha256:expected.intakeSha256};
}

export function deliverAutonomous(root:string,channel:'English'|'Biettuot',runId:string,video:string,digest:string,parity:Json){
  requireValid(object(parity,'Creative parity').status==='PASS','Local delivery requires creative parity PASS');
  requireValid(/^[a-z0-9][a-z0-9-]{0,47}$/u.test(runId)&&hex.test(digest),'Invalid local delivery identity');
  requireValid(sha256(readInput(root,video))===digest,'Local delivery MP4 checksum mismatch');
  const folder=join(root,'Kho Video',channel);
  for(const dir of [join(root,'Kho Video'),folder]){
    mkdirSync(dir,{recursive:true});
    requireValid(realpathSync(dir)===resolve(dir),'Redirected local delivery directory');
  }
  const file='Kho Video/'+channel+'/'+runId+'.mp4';
  const target=resolve(root,file);
  if(!existsSync(target)){
    try{copyFileSync(resolve(root,video),target,constants.COPYFILE_EXCL);}
    catch(error){if((error as NodeJS.ErrnoException).code!=='EEXIST')throw error;}
  }
  requireValid(sha256(readInput(root,file))===digest,'Local delivery conflicts with an existing video');
  return {file,sha256:digest};
}
