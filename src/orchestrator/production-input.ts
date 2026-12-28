import {object, requireValid, sha256, string} from '../skills/s01/input.ts';
import type {Json} from './runtime.ts';

const capabilities = [
  ['production-profile-routing', 'PARTIAL', 'Canonical script or SPP with explicit scene profiles',
    'Shared Coordinator proposal for EDUCATION_MOTION, ANIMATED_EXPLAINER_2D or QUIZ_MOTION',
    'Routing verified by targeted tests. Native recipes, benchmarks and human review are tracked separately.',
    ['S01','S02','S03','S04','S05','S06','S07'], 'docs/production-profiles.md', 'B03-V2'],
  ['vector-motion', 'VERIFIED', 'Authored SVG and keyframes', '2D motion preview', 'Vector-first; no automatic rigging', ['S03', 'S04'], 'output/r09.1-b01/B01-BENCHMARK-REPORT.md', 'B01 V01'],
  ['imported-narration', 'VERIFIED', 'Pinned narration WAV', 'Mixed audio and segment timing', 'Imported speech; no integrated synthesis', ['S06'], 'output/r09.2-b02/B02-BENCHMARK-REPORT.md', 'B02 R09.2h'],
  ['sidecar-captions', 'VERIFIED', 'Approved narration and segment timing', 'SRT sidecar', 'Segment timing only', ['S06', 'S07'], 'output/r09.2-b02/s07-production-review/qa-receipt.json', 'B02 V01'],
  ['mp4-production', 'VERIFIED', 'FROZEN timeline and approved FINAL audio', 'H.264/AAC review candidate', 'Human playback review required for release', ['S05', 'S06', 'S07'], 'output/r09.1-b01/B01-BENCHMARK-REPORT.md', 'c9ba24f'],
  ['folklore-vector', 'SUPPORTED_NOT_TESTED', 'Supplied folklore script and authored artwork', 'Vector scene assets', 'No dedicated genre benchmark', ['S02', 'S03'], 'docs/visual-asset-designer.md', 'S03 V1'],
  ['bilingual-captions', 'PARTIAL', 'Approved S06 caption and authorized translation', 'Dual-line burn-in and original SRT', 'Segment alignment; review translation and key-visual bounds', ['S06', 'S07'], 'docs/typography.md', 'R10.5'],
  ['custom-voice-synthesis', 'PARTIAL', 'Owner-selected local noncommercial Vietnamese speaker and pinned OmniVoice runtime',
    '48 kHz PCM narration and measured segment timing',
    'Whole-turn bilingual synthesis; human pronunciation, commercial rights and full playback pending',
    ['S05','S06'], 'docs/voice-intelligence.md', 'R11.5b'],
  ['english-tts', 'VERIFIED', 'English en-US/en-GB segments with a pinned Kokoro installation',
    'Local 48 kHz PCM narration', 'Requires compatible local runtime; educational pronunciation requires listening review',
    ['S06'], 'output/r10.4-review/kokoro-speech-qa.json', 'R10.4'],
  ['english-pronunciation-qa', 'PARTIAL', 'Speech WAV and source text', 'Technical QA and G2P evidence',
    'ASR, pronunciation accuracy and prosody QA remain unverified', ['S06'], 'docs/voice-intelligence.md', 'R10.4'],
  ['voice-delivery-profiles', 'PARTIAL', 'SPP voice plan, locale, speaker and genre profile', 'Provider-specific pace and timeline pause',
    'US English is the default. VieNeu keeps natural pace. Creative listening remains pending',
    ['S05', 'S06'], 'docs/voice-intelligence.md', 'R10.4 closure'],
  ['burn-in-captions', 'PARTIAL', 'Authorized typography, pinned Unicode fonts and S06 cues', 'Remotion burn-in with optional SRT', 'Visual probe scope; production and human review pending', ['S05','S06','S07'], 'docs/typography.md', 'R10.5'],
  ['educational-graphics', 'PARTIAL', 'SPP educational purpose, approved display text and timing', 'Layout with educational cards, captions and frame-driven emphasis', 'Full production benchmark and physical phone readability pending', ['S01','S02','S03','S04','S05','S06','S07'], 'docs/educational-graphics.md', 'R10.5'],
  ['voice-driven-motion', 'PARTIAL', 'Pinned measured S06 segment ranges and approved visual direction', 'Frame-driven graphic motion with segment, cut, pause and reveal bindings', 'Word-level timing, human playback and full Director production verification pending', ['S02','S03','S04','S05','S06','S07'], 'docs/visual-motion.md', 'R10.6'],
  ['intelligent-editing', 'PARTIAL', 'Measured speech windows, approved scene purpose and source handles', 'Pacing recommendations and validated bounded transitions', 'J/L cuts and production E2E pending', ['S05','S06','S07'], 'docs/editorial-audio-intelligence.md', 'R10.7'],
  ['cross-engine-audio-balancing', 'PARTIAL', 'Licensed pinned speech, approved mix profile and sound cues', 'Measured loudness gain, true peak, ducking and masking diagnostics', 'Perceptual listening and pronunciation pending', ['S06','S07'], 'docs/editorial-audio-intelligence.md', 'R10.7'],
  ['director-approval', 'PARTIAL', 'Explicitly delegated creative package and pinned native inputs',
    'Scoped native decisions and approval reuse', 'End-to-end Director run remains unverified; final playback is always human',
    ['S01', 'S02', 'S03', 'S04', 'S05', 'S06', 'S07'], 'src/orchestrator/production.test.ts', 'R10.3'],
  ['director-script-preflight', 'PARTIAL', 'Canonical script or SPP-1.0 with optional preferences',
    'Proposed scene, voice and editorial routing plus approval and input ledger',
    'Native production templates and genuine approval remain prerequisites; final playback is separate',
    ['S01','S02','S03','S04','S05','S06','S07'], 'docs/director-r108.md', 'R10.8'],
  ['director-scoped-requests', 'PARTIAL', 'Approved scope recipes, immutable script and verified dependency pins',
    'Late-bound native request validation and source-grounded S01 voice handoff', 'V1 approval requires migration; live production E2E pending',
    ['S01','S02','S06','S07'], 'docs/director-r108a.md', 'R10.8a'],
] as const;

export const capabilityProfile = {version: 'ACP-1.0', capabilities: capabilities.map(
  ([id, status, supportedInput, supportedOutput, limitations, dependencies, evidence, baseline]) =>
    ({id, status, supportedInput, supportedOutput, limitations, dependencies, evidence, baseline}))};

const fields = ['productionBrief', 'characterBible', 'canonicalScript', 'sceneProductionDirection',
  'voicePlan', 'audioDirection', 'captionsAndOnScreenText', 'capabilityRequirements', 'sourceNotes',
  'productionHandoff'] as const;

export function adaptScript(name: string, bytes: Buffer) {
  const text = new TextDecoder('utf-8', {fatal: true}).decode(bytes);
  const packageInput = /\.json$/i.test(name);
  requireValid(packageInput || /\.(txt|md)$/i.test(name), 'Input must be TXT, Markdown or SPP-1.0 JSON');
  const spp = packageInput ? object(JSON.parse(text), 'SPP package') : null;
  if (spp) {
    requireValid(spp.version === 'SPP-1.0', 'Expected SPP-1.0');
    requireValid(Object.keys(spp).every(key => key === 'version' || fields.some(field => field === key)),
      'Unexpected SPP field');
    for (const field of fields.filter(x => !['characterBible', 'sourceNotes', 'canonicalScript', 'capabilityRequirements'].includes(x))) {
      requireValid(spp[field] !== undefined, 'Missing SPP field: ' + field);
      object(spp[field], field);
    }
    for (const field of ['characterBible', 'sourceNotes']) {
      if (spp[field] !== undefined) object(spp[field], field);
    }
    requireValid(Array.isArray(spp.capabilityRequirements), 'Expected capabilityRequirements array');
  }
  const script = spp ? string(spp.canonicalScript, 'Canonical Script') : text;
  requireValid(script.trim().length > 0, 'Canonical Script is empty');
  const seen = new Set<string>();
  const assessments = (spp?.capabilityRequirements as Json[] | undefined ?? []).map(value => {
    const r = object(value, 'Capability requirement');
    const id = string(r.id, 'Capability ID');
    requireValid(/^[a-z][a-z0-9-]{0,63}$/.test(id) && !seen.has(id), 'Duplicate or invalid capability ID');
    seen.add(id);
    requireValid(r.priority === 'REQUIRED' || r.priority === 'OPTIONAL', 'Invalid capability priority');
    const match = capabilityProfile.capabilities.find(c => c.id === id);
    return {id, priority: r.priority, status: match?.status ?? 'UNKNOWN', limitation: match?.limitations ?? 'No ACP entry'};
  });
  const status = assessments.some(r => r.priority === 'REQUIRED' && ['NOT_SUPPORTED', 'UNKNOWN'].includes(r.status))
    ? 'BLOCKED' : assessments.some(r => r.priority === 'REQUIRED' && r.status === 'PARTIAL') ? 'CONDITIONAL_READY' : 'READY';
  const metadata = spp ? Object.fromEntries(Object.entries(spp).filter(([key]) => key !== 'canonicalScript')) : {};
  return {script, metadata, status, assessments, reference: {file: name, sha256: sha256(bytes), format: spp ? 'SPP-1.0' : 'CANONICAL'}};
}
