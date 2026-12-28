import assert from 'node:assert/strict';
import {test} from 'node:test';
import {approvedPronunciationOverrides,conservativePronunciationSelection,pronunciationSpans} from './pronunciation-review.ts';
import {canonical} from '../../orchestrator/runtime.ts';
import {sha256} from '../s01/input.ts';
import {compareTranscript,planPronunciation,pronunciationRecovery,recoverPronunciationTurn,vietnameseNumber} from './pronunciation.ts';
import {castVoicePlan,voiceCacheKey} from './voice-engine.ts';

test('bounded Vietnamese normalization preserves source and English spans',()=>{
  const text='Ngày 2026-12-28, đi 2 km, giá 15 USD. What do you recommend?';
  const p=planPronunciation(text,{mode:'VI_BOUNDED'});
  assert.equal(p.synthesisText,'Ngày hai mươi tám tháng mười hai năm hai nghìn không trăm hai mươi sáu, đi hai ki lô mét, giá mười lăm đô la Mỹ. What do you recommend?');
  assert.deepEqual(p.changes.map(x=>x.rule),['ISO_DATE','VI_UNIT','VI_UNIT']);
  assert.equal(p.languageSpans.length,1);
  assert.equal(p.issues.length,0);
  assert.equal(vietnameseNumber('105'),'một trăm lẻ năm');
});
test('unknown dates and numeric formats are flagged without rewriting',()=>{
  const text='Ngày 02/03/2026, 2026-02-31, khoảng 1,5 kg, từ XYZ.';
  const p=planPronunciation(text,{mode:'VI_BOUNDED'});
  assert.equal(p.synthesisText,text);
  assert.equal(p.issues.length,4);
});
test('reviewed CMU overrides bind only known English spans',()=>{
  const p=planPronunciation('Từ sweet và salty.',{mode:'VI_BOUNDED',overrides:{sweet:'S W IY1 T'}});
  assert.equal(p.synthesisText,'Từ [S W IY1 T] và salty.');
  assert.throws(()=>planPronunciation('Từ ABC.',{mode:'VI_BOUNDED',overrides:{ABC:'EY1'}}),/known English span/);
});
test('transcript edit distance and two bounded retakes never assert pronunciation',()=>{
  const qa=compareTranscript('đọc từ spicy','đọc đọc spicy');
  assert.equal(qa.status,'REVIEW_REQUIRED');
  assert.equal(qa.pronunciation,'NOT_EVALUATED');
  assert.equal(compareTranscript('Xin chào!','xin chào').wordErrorRate,0);
  const p=planPronunciation('Đi 2 km.',{mode:'VI_BOUNDED'});
  assert.equal(pronunciationRecovery(0,0,p,null).status,'REVIEW_REQUIRED');
  assert.equal(pronunciationRecovery(0,0,p,'đi',p.synthesisText).status,'RETAKE_ONE_TURN');
  assert.equal(pronunciationRecovery(1,1,p,'đi',p.synthesisText).status,'RETAKE_ONE_TURN');
  assert.equal(pronunciationRecovery(2,2,p,'đi',p.synthesisText).status,'REVIEW_REQUIRED');
});
test('explicit pronunciation changes only the targeted cache key, not narrator or canonical text',()=>{
  const first={segmentId:'a',sceneId:'x',speakerId:'teacher',language:'vi-VN',voicePreference:'CUSTOM_VN_F01',exactSpokenText:'Đi 2 km.'};
  const second={...first,segmentId:'b',exactSpokenText:'Xin chào.'};
  const cast=(segments:unknown[])=>castVoicePlan({usage:'NONCOMMERCIAL',segments} as Parameters<typeof castVoicePlan>[0]);
  const before=cast([first,second]),after=cast([{...first,pronunciation:{mode:'VI_BOUNDED'}},second]);
  assert.equal(after[0].text,first.exactSpokenText);
  assert.equal(after[0].voice.id,before[0].voice.id);
  assert.notEqual(voiceCacheKey(before[0],'runtime'),voiceCacheKey(after[0],'runtime'));
  assert.equal(voiceCacheKey(before[1],'runtime'),voiceCacheKey(after[1],'runtime'));
});

test('recovery emits measured updated timing and stops at two unsuccessful retakes',async()=>{
  const p=planPronunciation('Đi 2 km.',{mode:'VI_BOUNDED'});
  const initial={observed:'đi',sampleFrames:1600,wavSha256:'0'.repeat(64)};
  const result=await recoverPronunciationTurn(p,p.synthesisText,0,initial,async request=>{
    assert.equal(request.canonicalSha256,p.canonicalSha256);
    return {...initial,sampleFrames:1600+request.take,wavSha256:String(request.take).repeat(64)};
  });
  assert.equal(result.attempts,2);
  assert.equal(result.decision.status,'REVIEW_REQUIRED');
  assert.equal(result.timing.voiceFramesAt30,2);
  assert.equal(result.takes.length,3);
});

test('span evidence preserves canonical coordinates and exposes bilingual boundaries without timestamps',()=>{
  const text='Ngày 2026-12-28, đi 2 km. Hỏi: What do you recommend?';
  const prepared=planPronunciation(text,{mode:'VI_BOUNDED'});
  const result=pronunciationSpans(text,prepared);
  const date=result.spans.find(row=>row.kind==='VI_DATE');
  assert.equal(date?.canonicalText,'2026-12-28');
  assert.equal(date?.normalizedSynthesisText,'hai mươi tám tháng mười hai năm hai nghìn không trăm hai mươi sáu');
  assert.equal(result.boundaries.length,1);
  assert.equal(result.boundaries[0].audioTimeRange,null);
});
test('pronunciation memory rejects changed pins and excludes pending or different voice',()=>{
  const scope={voiceId:'CUSTOM_VN_F01' as const,backend:'omnivoice' as const,modelRevision:'revision'};
  const body={scope,language:'en' as const,canonicalExpression:'sweet',synthesisOverride:'S W IY1 T',
    evidenceSha256:'a'.repeat(64),ownerApproval:{status:'APPROVED' as const,reviewer:'Owner'},revision:1};
  const pin={...body,checksum:sha256(canonical(body))};
  assert.deepEqual(approvedPronunciationOverrides([pin],scope),{sweet:'S W IY1 T'});
  assert.deepEqual(approvedPronunciationOverrides([pin],{...scope,voiceId:'CUSTOM_VN_F02'}),{});
  assert.throws(()=>approvedPronunciationOverrides([{...pin,revision:2}],scope),/checksum/);
  const pending={...body,ownerApproval:{status:'PENDING' as const,reviewer:''}};
  assert.deepEqual(approvedPronunciationOverrides([{...pending,checksum:sha256(canonical(pending))}],scope),{});
});
test('retake selection fails closed on ASR-only evidence and requires approval of the exact WAV',()=>{
  const input={existingWavSha256:'a'.repeat(64),candidateWavSha256:'b'.repeat(64),attempts:1,
    technicalPass:true,identityAndCanonicalMatch:true};
  assert.equal(conservativePronunciationSelection(input).selectedWavSha256,input.existingWavSha256);
  assert.equal(conservativePronunciationSelection({...input,ownerApprovedSha256:input.candidateWavSha256}).status,'OWNER_APPROVED');
  assert.equal(conservativePronunciationSelection({...input,attempts:3,ownerApprovedSha256:input.candidateWavSha256}).status,'HUMAN_REVIEW_REQUIRED');
});
