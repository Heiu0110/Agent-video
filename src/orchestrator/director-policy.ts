import {object, requireValid, sha256} from '../skills/s01/input.ts';
import {canonical} from './runtime.ts';
import type {Json} from './runtime.ts';
import type {Brief, TaskId} from './production-plan.ts';

export const directorVersion = 'DIRECTOR-1.0';

export function selectPolicy(brief: Brief, explicit?: string) {
  const instruction = brief.metadata.productionHandoff;
  const selected = explicit ?? (instruction && typeof instruction === 'object' && !Array.isArray(instruction)
    ? instruction.policy : undefined) ?? 'ENGINEERING';
  requireValid(selected === 'DIRECTOR' || selected === 'ENGINEERING', 'Unsupported production policy');
  return selected;
}

export function creativePackage(runId: string, brief: Brief, templates: Record<string, Json>) {
  for (const [id, value] of Object.entries(templates)) {
    const task = object(value, 'Director task ' + id);
    requireValid(task.approval == null && task.humanReview == null &&
      (id !== 's07' || task.typography==null || object(task.typography,'Typography direction').approval==null) &&
      (id !== 's01' || object(task.analysis ?? {}, 'Semantic analysis').approval == null),
    'Director task must not supply a native approval: ' + id);
  }
  const content = {policy: directorVersion, runId, canonicalScript: brief.script, metadata: brief.metadata,
    tasks: templates, authority: 'DELEGATE_EXACT_TASKS'};
  return {content, fingerprint: sha256(canonical(content))};
}

export function creativeAuthorization(expected: ReturnType<typeof creativePackage>, submitted: Json | undefined) {
  if (submitted === undefined) return null;
  const approval = object(submitted, 'Human creative approval');
  requireValid(approval.decision === 'APPROVE_AND_DELEGATE' && approval.fingerprint === expected.fingerprint &&
    typeof approval.reviewer === 'string' && approval.reviewer.trim().length > 0,
  'Creative package changed or human delegation is missing');
  return {kind: 'HUMAN_CREATIVE_APPROVAL', reviewer: approval.reviewer.trim(), fingerprint: expected.fingerprint};
}

export function delegatedDecision(id: TaskId, authorization: NonNullable<ReturnType<typeof creativeAuthorization>>,
  fingerprint: Json, evidence: Json, reuse = false) {
  requireValid(id !== 's07', 'Human playback cannot be delegated');
  requireValid(typeof fingerprint === 'string' && /^[a-f0-9]{64}$/.test(fingerprint), 'Native review fingerprint is invalid');
  return {kind: reuse ? 'APPROVAL_REUSE' : 'DELEGATED_CREATIVE_DECISION', task: id, fingerprint,
    authority: authorization, evidence,
    native: {reviewer: 'DIRECTOR_DELEGATE', fingerprint}};
}
