import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {test} from 'node:test';
import {canonical,run} from '../../orchestrator/runtime.ts';
import {fixtureSteps} from '../../orchestrator/fixtures.ts';
import {sha256} from '../s01/input.ts';
import {resolvePreviewTool} from '../s04/preview-qa.ts';
import {checkAlignment} from '../s05/editorial.ts';
import {renderCaptions,phrases} from './captions.ts';
import {decodeWav,encodeWav,place,quantizeFrame,rate,stats} from './dsp.ts';
import {validateTimingHandoff,requireStage,requireMappedShot} from './input.ts';
import {checkAudioDuration,inspectMaster,tool} from './media.ts';
import {renderAsset} from './providers.ts';
import {alignmentFeedback,checkCueWindow,compileAudio,mismatchDiagnostic} from './planner.ts';
import {classifyAudioClaim,requiredCoverage,resolveVoiceClaim,verifyCoverageSignals} from './coverage.ts';
import {audioRelease,checkAudioApproval,createS06,verifyFreezeReuse} from './executor.ts';
import {approvedSoundDesign,soundDesignPreview} from './sound-design.ts';
const digest='a'.repeat(64);

test('combined voice decode and metering preserves strict QA evidence',t=>{
  const root=mkdtempSync(join(tmpdir(),'voice-meter-'));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const file=join(root,'voice.wav'),frames=rate/2;
  const pcm=Float32Array.from({length:frames*2},(_,i)=>0.1*Math.sin(2*Math.PI*440*Math.floor(i/2)/rate));
  writeFileSync(file,encodeWav(pcm));
  assert.deepEqual(inspectMaster(file,frames,true),inspectMaster(file,frames));
  assert.throws(()=>inspectMaster(file,frames+1,true),/duration differs/);
});

test('final review candidate has no handoff and FINAL still requires matching approval',()=>{
  assert.deepEqual(audioRelease('FINAL',true,null),{state:'FINAL_CANDIDATE',
    handoff:{ready:false,provisionalAlignmentReady:false,productionReady:false}});
  assert.throws(()=>audioRelease('FINAL',false,null),/explicit audio approval/);
  assert.throws(()=>checkAudioApproval({reviewer:'FIXTURE',fingerprint:'b'.repeat(64)},digest),/fingerprint mismatch/);
  assert.throws(()=>audioRelease('FINAL',true,{reviewer:'FIXTURE',fingerprint:digest}),/cannot record approval/);
  assert.throws(()=>requireStage('FINAL','DRAFT'),/requires a FROZEN/);
});

test('cross-freeze reuse verifies direct frozen lineage, props and picture timing',()=>{
  const original=approvedDraft();
  const draft={...original,reviewContent:{...original.reviewContent,draftSha256:digest,
    edit:{totalFrames:600,fpsNumerator:30,map:{cuts:[90,180]}}}};
  const frozen={...draft,state:'FROZEN',revision:2,provenance:{...draft.provenance,
    previous:{id:draft.id,revision:1,sha256:digest}}};
  assert.doesNotThrow(()=>verifyFreezeReuse(draft,frozen,digest,digest));
  assert.throws(()=>verifyFreezeReuse(draft,{...frozen,revision:3},digest,digest),/exact approved DRAFT/);
  assert.throws(()=>verifyFreezeReuse(draft,frozen,digest,'b'.repeat(64)),/unchanged frozen picture/);
  const changed={...frozen,reviewContent:{...frozen.reviewContent,edit:{...frozen.reviewContent.edit,map:{cuts:[89,180]}}}};
  assert.throws(()=>verifyFreezeReuse(draft,changed,digest,digest),/unchanged frozen picture/);
});

function coverageFixture(texts:string[],audioIntent='AUDIO'){
  const segments=texts.map((text,i)=>({id:'segment-'+i,revision:1,text}));
  return {fpsNumerator:30,fpsDenominator:1,audioIntent,script:{segments},
    board:{scenes:[{shots:[{key:'s1',audio:segments.map(s=>({basis:'SOURCE',text:s.text,sourceRefs:[s]}))}]}]},
    map:{totalFrames:1,clips:[{id:'clip',shotKey:'s1',source:{startFrame:0,endFrame:1},
      timeline:{startFrame:0,endFrame:1},kind:'CLIP',reason:null}],gaps:[],transitions:[]}} as unknown as
    Parameters<typeof requiredCoverage>[0];
}

function coveragePlan(role:'MUSIC'|'SFX'|'VOICE'='SFX'){
  return {assets:[],cues:[{id:'cue',role,shotRef:{key:'s1'},segmentRef:{id:'segment-0',revision:1},
    offsetSample:0,limitSample:1600}]} as unknown as Parameters<typeof requiredCoverage>[1];
}

test('fresh empty plan and missing mandatory source requirement are blocked',()=>{
  const input=coverageFixture(['SFX: crack','Music: instrumental']);
  assert.throws(()=>requiredCoverage(input,{...coveragePlan(),cues:[]}),/missing: s1 \/ SFX/);
  assert.throws(()=>requiredCoverage(input,coveragePlan()),/missing: s1 \/ MUSIC/);
});

test('cue without attributable signal cannot pass even with an active master',()=>{
  const plan=coveragePlan();
  const coverage=requiredCoverage(coverageFixture(['SFX: crack']),plan);
  const timing=[{cueId:'cue',scheduledSample:0,endSample:1600,onsetSample:null}];
  const master=new Float32Array(3200).fill(.1), muted=new Float32Array(3200);
  assert.throws(()=>verifyCoverageSignals(coverage,plan,timing,master,new Map([['SFX',muted]])),/No attributable/);
  assert.equal(verifyCoverageSignals(coverage,plan,timing,master,new Map([['SFX',master]])).cueSignals[0].measuredCueOnsetSample,0);
});

test('explicit source silence is valid while unclassified claims request review',()=>{
  const plan={...coveragePlan(),cues:[]};
  const coverage=requiredCoverage(coverageFixture(['No audio'],'SILENT'),plan);
  assert.equal(verifyCoverageSignals(coverage,plan,[],new Float32Array(3200),new Map()).intent,'SILENT');
  assert.throws(()=>requiredCoverage(coverageFixture(['Music: instrumental'],'SILENT'),plan),/conflicts/);
  assert.throws(()=>requiredCoverage(coverageFixture(['Follow the director’s note']),plan),/REVIEW_REQUIRED/);
  assert.equal(classifyAudioClaim('Optional music').status,'OPTIONAL');
  assert.throws(()=>requiredCoverage(coverageFixture(['Music: instrumental']),coveragePlan('VOICE')),/role does not match/);
});

const spoken='Một giọt nước nhỏ thức dậy trên chiếc lá.';
function narrationFixture(){
  const text='00–06 giây:\nGiọt nước nằm trên lá.\nLời dẫn: "'+spoken+'"';
  const input=coverageFixture([text],'VOICE_REQUIRED');
  const segment={id:'segment-0',revision:1,key:'leaf',text,sourceRef:{key:'script',sha256:digest}};
  const claim={basis:'SOURCE',text:spoken,sourceRefs:[segment]};
  const shot={key:'s1',audio:[claim]};
  input.script.segments=[segment];
  input.script.annotations=[{kind:'narration',basis:'SOURCE',value:spoken,
    evidence:[{segmentKey:'leaf',sourceKey:'script',sha256:digest,quote:spoken}]}];
  input.board.scenes=[{shots:[shot]}];
  return {input,segment,claim,shot};
}

test('Vietnamese exact narrated excerpt resolves without inline keyword and supplies caption text',()=>{
  const {input,shot}=narrationFixture();
  assert.equal(classifyAudioClaim(spoken).status,'UNCERTAIN');
  assert.equal(requiredCoverage(input,coveragePlan('VOICE')).requirements[0].role,'VOICE');
  const text=resolveVoiceClaim(input.script,shot,'segment-0',1);
  const captions=renderCaptions([{startFrame:0,endFrame:60,segmentId:'segment-0',segmentRevision:1,text}],180,30,1);
  assert.match(captions,/Một giọt nước nhỏ thức dậy trên chiếc lá\./);
  assert.doesNotMatch(captions,/00–06|Lời dẫn:|nằm trên lá/);
});

test('narration rejects ambiguous claims, incorrect references and changed words',()=>{
  const {input,shot,claim,segment}=narrationFixture();
  assert.throws(()=>resolveVoiceClaim(input.script,{...shot,audio:[claim,claim]},segment.id,1),/exactly one/);
  assert.throws(()=>resolveVoiceClaim(input.script,shot,'wrong',1),/ID or revision/);
  assert.throws(()=>resolveVoiceClaim(input.script,shot,segment.id,2),/ID or revision/);
  assert.throws(()=>resolveVoiceClaim(input.script,{...shot,audio:[{...claim,text:'Giọt nước nằm trên lá.'}]},segment.id,1),/exactly one/);
  assert.throws(()=>resolveVoiceClaim(input.script,{...shot,audio:[{...claim,text:'Một giọt nước khác.'}]},segment.id,1),/not traceable/i);
  assert.throws(()=>resolveVoiceClaim(input.script,{...shot,audio:[{...claim,sourceRefs:[{...segment,revision:2}]}]},segment.id,1),/disagrees/);
});

test('sound design binds every added cue, source permissions and upstream fingerprint to approval',()=>{
  const root=mkdtempSync(join(tmpdir(),'agent-video-s06-design-'));
  try{
    const {input}=narrationFixture();
    const instruction='Use an instrumental background and soft water effects.';
    writeFileSync(join(root,'instruction.txt'),instruction);
    const voice=coveragePlan('VOICE').cues[0];
    const music={...voice,id:'music',role:'MUSIC' as const,assetId:'score',frame:0,gainDb:-22};
    const plan={...coveragePlan('VOICE'),cues:[voice,music],
      assets:[{id:'score',provider:'PROCEDURAL',recipe:'MUSIC',source:'Original score',license:'Project use',seed:42,frames:1600}]} as
      unknown as Parameters<typeof requiredCoverage>[1];
    const design={instruction:{file:'instruction.txt',sha256:sha256(instruction)},excerpt:instruction,
      events:[{cueId:'music',shotKey:'s1',segmentId:'segment-0',segmentRevision:1,frame:0,description:'Opening leaf'}],
      approval:null as null|{reviewer:string;fingerprint:string}};
    const bound={...input,root,scriptRef:{id:'script'},storyboardRef:{id:'board'},motionRef:{id:'motion'},
      timelineRef:{id:'edit',reviewFingerprint:digest},renderPropsSha256:digest,preview:{sha256:digest},
      plan:{soundDesign:design}} as unknown as Parameters<typeof soundDesignPreview>[0];
    const preview=soundDesignPreview(bound,plan)!;
    assert.throws(()=>approvedSoundDesign(bound,plan),/approval required/);
    assert.throws(()=>requiredCoverage(bound,plan),/role does not match/);
    design.approval={reviewer:'FIXTURE',fingerprint:preview.fingerprint};
    const approved=approvedSoundDesign(bound,plan)!;
    assert.equal(requiredCoverage(bound,plan,new Set(approved.content.events.map(e=>e.cueId))).requirements[0].role,'VOICE');
    assert.throws(()=>approvedSoundDesign(bound,{...plan,cues:[voice,{...music,gainDb:-21}]}),/fingerprint mismatch/);
    assert.throws(()=>approvedSoundDesign({...bound,timelineRef:{...bound.timelineRef,reviewFingerprint:'b'.repeat(64)}},plan),/fingerprint mismatch/);
    assert.throws(()=>approvedSoundDesign(bound,{...plan,assets:[{...plan.assets[0],license:''}]}),/license is required/);
    design.events[0].frame=1;
    assert.throws(()=>approvedSoundDesign(bound,plan),/does not bind/);
  }finally{rmSync(root,{recursive:true,force:true});}
});

test('legacy B01 music and sound claims keep source-backed coverage without supplemental approval',()=>{
  const input=coverageFixture(['Tiếng nước chảy xuyên suốt phù hợp với diễn biến.',
    'Nhạc nền nhẹ nhàng, tạo cảm giác hành trình và kết thúc tự nhiên.']);
  const sfx=coveragePlan();
  const music={...coveragePlan('MUSIC').cues[0],id:'music',segmentRef:{id:'segment-1',revision:1}};
  assert.deepEqual(requiredCoverage(input,{...sfx,cues:[...sfx.cues,music]}).requirements.map(r=>r.role),['SFX','MUSIC']);
});

test('executor keeps verified sound design coverage through a fresh mix',async t=>{
  const root=mkdtempSync(join(tmpdir(),'agent-video-s06-mix-'));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const picture=join(root,'picture.mp4');
  const frame=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAIAAACQkWg2AAAAFElEQVR4nGOIIBEwjGoY1TB8NQAAWrwIEE+snLMAAAAASUVORK5CYII=','base64');
  const encode=spawnSync(resolvePreviewTool('ffmpeg'),['-v','error','-f','image2pipe','-vcodec','png',
    '-framerate','30','-i','pipe:0','-c:v','libx264','-pix_fmt','yuv420p',picture],
    {input:Buffer.concat(Array(30).fill(frame)),encoding:'utf8',windowsHide:true,timeout:30000});
  assert.equal(encode.status,0,encode.stderr??encode.error?.message);
  const wav=encodeWav(Float32Array.from({length:rate*2},(_,i)=>.08*Math.sin(i*.04)));
  writeFileSync(join(root,'tone.wav'),wav);
  const instruction='Add licensed sound design for the shot.';
  writeFileSync(join(root,'instruction.txt'),instruction);
  const makeInput=(tracks:readonly string[],legacy=false)=>{
    const {input,shot}=narrationFixture();
    if(legacy){
      const sourceRef={id:'segment-0',revision:1,text:'Music: instrumental'};
      input.script.segments=[sourceRef];
      input.board.scenes=[{shots:[{...shot,id:'shot-1',revision:1,
        audio:[{basis:'SOURCE',text:'Music: instrumental',sourceRefs:[sourceRef]}]}]}];
    }else input.board.scenes=[{shots:[{...shot,id:'shot-1',revision:1}]}];
    const roles=legacy?tracks:['VOICE',...tracks];
    return {...input,root,state:'PROVISIONAL',approval:null,reuseMedia:false,previous:null,reviewCandidate:false,
      audioIntent:legacy?'AUDIO':'VOICE_REQUIRED',timeline:{state:'DRAFT',reviewCycle:1},
      preview:{file:'picture.mp4',sha256:sha256(readFileSync(picture))},
      timelineRef:{id:'edit',revision:1,exportSha256:digest,reviewFingerprint:digest},
      scriptRef:{id:'script'},storyboardRef:{id:'board'},motionRef:{id:'motion'},renderPropsSha256:digest,
      map:{totalFrames:30,clips:[{id:'clip',shotKey:'s1',source:{startFrame:0,endFrame:30},
        timeline:{startFrame:0,endFrame:30},kind:'CLIP',reason:null}],gaps:[],transitions:[]},
      plan:{feedbackRound:1,assets:[{id:'tone',provider:'IMPORTED',file:'tone.wav',sha256:sha256(wav),
        source:'Synthetic test tone',license:'Test fixture'}],cues:roles.map(role=>({id:role.toLowerCase(),assetId:'tone',
        role,frame:0,endFrame:30,shotKey:'s1',segmentId:'segment-0',segmentRevision:1,gainDb:-16,evidence:'Fixture onset'})),
        ...(!legacy?{soundDesign:{instruction:{file:'instruction.txt',sha256:sha256(instruction)},excerpt:instruction,
          events:tracks.map(role=>({cueId:role.toLowerCase(),shotKey:'s1',segmentId:'segment-0',segmentRevision:1,
            frame:0,description:'Fixture shot onset'})),approval:null}}:{})}
    } as unknown as Parameters<typeof createS06>[0];
  };
  for(const tracks of [['MUSIC'],['AMBIENCE'],['SFX'],['MUSIC','AMBIENCE','SFX']]){
    await t.test(tracks.join(' + '),()=>{
      const input=makeInput(tracks), id=tracks.join('-').toLowerCase();
      const preview=soundDesignPreview(input,compileAudio(input))!;
      Object.assign(input.plan.soundDesign!,{approval:{reviewer:'FIXTURE',fingerprint:preview.fingerprint}});
      const result=run({root,runId:id,mode:'EXECUTION',policy:'test',steps:[createS06(input,root,id)]});
      assert.equal(result.steps[0].state,'VERIFIED',JSON.stringify(result.steps[0].issue));
      const artifact=JSON.parse(readFileSync(join(root,'EXECUTION',id,'artifacts',result.steps[0].ref!.sha256+'.json'),'utf8'));
      assert.equal(artifact.data.bundle.reviewContent.soundDesign.fingerprint,preview.fingerprint);
      assert.equal(artifact.data.bundle.reviewContent.coverage.cueSignals.length,tracks.length+1);
      assert.equal(artifact.data.result.mux.fullDecode,'PASS');
    });
  }
  await t.test('rejects missing approval and altered gain before mixing',()=>{
    const input=makeInput(['MUSIC']);
    const preview=soundDesignPreview(input,compileAudio(input))!;
    assert.throws(()=>createS06(input,root,'unapproved'),{kind:'REVIEW',message:'Sound design approval required'});
    Object.assign(input.plan.soundDesign!,{approval:{reviewer:'FIXTURE',fingerprint:preview.fingerprint}});
    Object.assign((input.plan.cues as object[])[1],{gainDb:-15});
    assert.throws(()=>createS06(input,root,'tampered'),{kind:'REVIEW',message:'Sound design approval fingerprint mismatch'});
  });
  await t.test('legacy source-backed music executes without supplemental approval',()=>{
    const input=makeInput(['MUSIC'],true), id='legacy';
    const result=run({root,runId:id,mode:'EXECUTION',policy:'test',steps:[createS06(input,root,id)]});
    assert.equal(result.steps[0].state,'VERIFIED',JSON.stringify(result.steps[0].issue));
  });
});

test('overflow diagnostic carries measured bounds and a valid S05 mismatch packet',()=>{
  const t=approvedDraft();
  const ref={id:t.id,revision:1,exportSha256:digest,sha256:digest,kind:'EditTimeline' as const,runId:'draft'};
  const cue={id:'line',role:'VOICE' as const,shotRef:{key:'s1'},segmentRef:{id:'voice-fixture',revision:1},
    offsetSample:0,limitSample:32000};
  const result=mismatchDiagnostic(t,ref,1,cue,36800,digest,'FIXTURE');
  assert.equal(result.state,'BLOCKED');
  assert.deepEqual([result.availableSamples,result.requiredSamples,result.overflowSamples,result.overflowMs],[32000,36800,4800,100]);
  assert.equal(result.audioAssetSha256,digest);
  assert.ok(result.s05Feedback);
  const {producer,...payload}=result.s05Feedback;
  assert.equal(producer,'S06');
  const voice=[{mode:'FIXTURE' as const,shotKey:'s1',segmentId:'voice-fixture',timeline:{startFrame:0,endFrame:20},durationFrames:23}];
  assert.equal(checkAlignment({...payload,evidenceSha256:sha256(canonical(result.s05Feedback))},{document:t,ref},1,voice)?.result,'MISMATCH');
  assert.equal(mismatchDiagnostic(t,ref,3,cue,36800,digest,'FIXTURE').s05Feedback,null);
});
function approvedDraft(){
  const reviewContent={policy:'s05-editorial-review-v1',edit:{totalFrames:600}};
  const reviewFingerprint=sha256(canonical(reviewContent));
  return {kind:'EditTimeline',schemaVersion:1,id:'50000000-0000-4000-8000-000000000001',revision:1,state:'DRAFT',
    reviewContent,reviewFingerprint,approval:{reviewer:'FIXTURE',fingerprint:reviewFingerprint},
    provenance:{mode:'EXECUTION',skillId:'S05',skillVersion:'s05-v1',runId:'draft',createdAt:'2026-12-04T00:00:00.000Z',previous:null},
    reviewCycle:1,alignment:null,validation:{technical:'PASS',structural:'PASS',previewTechnical:'PASS',editorial:'REVIEW_RECORDED',
      handoff:{ready:false,provisionalAlignmentReady:true}}};
}

test('approved DRAFT permits provisional alignment and rejects wrong pin, revision or provenance',()=>{
  const t=approvedDraft();
  assert.deepEqual(validateTimingHandoff(t,'draft',t.reviewFingerprint),t.reviewContent);
  assert.throws(()=>validateTimingHandoff({...t,revision:2},'draft',t.reviewFingerprint),/previous|lineage/);
  assert.throws(()=>validateTimingHandoff(t,'other',t.reviewFingerprint),/provenance/);
  assert.throws(()=>validateTimingHandoff(t,'draft',digest),/not approved/);
  assert.throws(()=>validateTimingHandoff({...t,approval:null},'draft',t.reviewFingerprint),/approval/);
  assert.throws(()=>requireStage('FINAL','DRAFT'),/requires a FROZEN/);
});

test('sample timebase rounds absolute rational boundaries and follows the actual picture mapping',()=>{
  assert.equal(quantizeFrame(600,30,1),960000);
  assert.equal(quantizeFrame(1,30000,1001),1602);
  assert.equal(quantizeFrame(5,30000,1001),8008);
  assert.equal(quantizeFrame(1,2,1,1),1);
  const map={totalFrames:3,clips:[{id:'a',shotKey:'shot',source:{startFrame:10,endFrame:13},
    timeline:{startFrame:0,endFrame:3},kind:'CLIP' as const,reason:null}],gaps:[],transitions:[]};
  requireMappedShot(map,2,'shot');
  assert.throws(()=>requireMappedShot(map,1,'other'),/no matching picture/);
});

test('mix respects source bounds, sample offsets, gain, pan, fades and voice ducking',()=>{
  const source=new Float32Array(16).fill(.8), stem=new Float32Array(32);
  const cue={samples:source,from:2,to:7,offset:3,gainDb:-6,fadeIn:1,fadeOut:1,pan:.5,duck:false};
  place(stem,cue,[]);
  assert.equal(stem[4],0);assert.equal(stem[6],0);
  assert.ok(stem[8]>.19&&stem[8]<.21);
  assert.ok(stem[9]>.39&&stem[9]<.41);
  assert.equal(stem[14],0);
  const ducked=new Float32Array(32);
  place(ducked,{...cue,duck:true},[{start:4,end:7}]);
  assert.ok(ducked[9]<stem[9]*.46);
  assert.throws(()=>place(stem,{...cue,offset:15},[]),/Invalid audio sample range/);
  assert.throws(()=>place(stem,{...cue,to:9},[]),/Invalid audio sample range/);
});

test('WAV roundtrip preserves duration and detects clipping and damaged data',()=>{
  const x=new Float32Array([-.25,.2,.5,-.3,0,0]);
  const wav=encodeWav(x), decoded=decodeWav(wav);
  checkAudioDuration(decoded.length/2,3);
  assert.ok(Math.abs(decoded[3]+.3)<1/32768);
  assert.throws(()=>checkAudioDuration(12,10),/duration differs/);
  assert.doesNotThrow(()=>checkCueWindow('voice-fixture',48000,24000,72000));
  assert.throws(()=>checkCueWindow('voice-fixture',48000,24001,72000),/longer than its timeline window by 1 samples/);
  assert.equal(stats(new Float32Array([.1,1])).clippedSampleFrames,1);
  assert.throws(()=>encodeWav(new Float32Array([1.1,0])),/clips/);
  assert.throws(()=>decodeWav(wav.subarray(0,-2)),/Truncated/);
});

test('real WAV and MP3 providers normalize from pinned bytes and keep original inputs intact',t=>{
  const root=mkdtempSync(join(tmpdir(),'agent-video-s06-import-'));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const wave=Float32Array.from({length:rate/5*2},(_,i)=>.1*Math.sin(Math.floor(i/2)*2*Math.PI*440/rate));
  const bytes=encodeWav(wave),file=join(root,'generated.wav');
  writeFileSync(file,bytes);
  tool('ffmpeg',['-v','error','-i',file,'-c:a','libmp3lame',join(root,'generated.mp3')]);
  for(const ext of ['wav','mp3']){
    const source='generated.'+ext, data=readFileSync(join(root,source));
    const asset={provider:'IMPORTED' as const,file:source,sha256:sha256(data),source:'S06 generated test tone',license:'Fixture'};
    const result=renderAsset(asset,{root,temp:root,key:ext});
    assert.equal(result.format,ext);
    assert.ok(result.samples.length>=wave.length-2048);
    assert.deepEqual(readFileSync(join(root,source)),data);
    assert.throws(()=>renderAsset({...asset,sha256:digest},{root,temp:root,key:'wrong'}),/checksum mismatch/);
  }
});

test('Vietnamese caption fixture preserves words, pauses and segment ranges without claiming measured speech',()=>{
  const text='Bình minh lên. Gió khẽ lay, qua tán lá. Hạt mầm vươn lên.';
  const notes=phrases(text);
  assert.equal(notes.length,3);
  assert.deepEqual(notes[1].phrases,['Gió khẽ lay,','qua tán lá.']);
  const cues=notes.map((n,i)=>({startFrame:i*31,endFrame:i*31+24,segmentId:'fixture-'+i,segmentRevision:1,text:n.text}));
  const srt=renderCaptions(cues,100,30,1);
  assert.match(srt,/00:00:00,000 --> 00:00:00,800\nBình minh lên\./);
  assert.match(srt,/Gió khẽ lay, qua tán lá\./);
  assert.throws(()=>renderCaptions([cues[0],{...cues[1],startFrame:15}],100,30,1),/overlap/);
  assert.throws(()=>renderCaptions([{...cues[0],endFrame:105}],100,30,1),/range/);
  assert.throws(()=>renderCaptions([{...cues[0],endFrame:2}],100,30,1),/too short/);
});

test('feedback body matches S05 pin semantics and round limit',()=>{
  const t=approvedDraft();
  const ref={id:t.id,revision:1,exportSha256:digest,sha256:digest,kind:'EditTimeline' as const,runId:'draft'};
  const result=alignmentFeedback(t,ref,1,'FIXTURE','ALIGNED');
  const {producer,...payload}=result;
  assert.equal(producer,'S06');
  const voice=[{mode:'FIXTURE' as const,shotKey:'s1',segmentId:'voice-fixture',timeline:{startFrame:0,endFrame:20},durationFrames:15}];
  const packet={...payload,evidenceSha256:sha256(canonical(result))};
  assert.equal(checkAlignment(packet,{document:t,ref},1,voice)?.result,'ALIGNED');
  assert.throws(()=>checkAlignment({...packet,timeline:{...packet.timeline,revision:2}},{document:t,ref},1,voice),/revision or checksum/);
  assert.throws(()=>alignmentFeedback(t,ref,3,'FIXTURE','MISMATCH'),/two feedback rounds/);
});

test('audio approval changes with content and S07 execution stays fail-closed',t=>{
  assert.equal(checkAudioApproval(null,digest),null);
  assert.equal(checkAudioApproval({reviewer:'FIXTURE',fingerprint:digest},digest)?.fingerprint,digest);
  assert.throws(()=>checkAudioApproval({reviewer:'FIXTURE',fingerprint:digest},sha256('changed audio plan')),/fingerprint mismatch/);
  const root=mkdtempSync(join(tmpdir(),'agent-video-s06-qa-'));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const s=fixtureSteps().find(s=>s.key==='S07')!;
  const result=run({root,runId:'qa',mode:'EXECUTION',policy:'test',steps:[{...s,mode:'EXECUTION',dependencies:[]}]});
  assert.equal(result.steps[0].state,'BLOCKED');
  assert.equal(result.steps[0].attempts.length,0);
});
