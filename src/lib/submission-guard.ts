// ============================================================
// STILL POINT Submission Gatekeeper (Web)
// Locks form submission when AI flags unrelated / invalid evidence,
// with explicit manual override toggling `ai_override: true`.
// ============================================================

import { AuditVerdict } from '@/types';

export interface SubmissionCheckInput {
  is_public_infrastructure?: boolean;
  is_related?: boolean;
  verdict?: AuditVerdict;
  rejection_reason?: string | null;
  reasoning?: string | null;
}

export interface SubmissionLockState {
  isBlockedByAi: boolean;
  isSubmitDisabled: boolean;
  warningReason: string | null;
}

export function evaluateSubmissionLock(
  check: SubmissionCheckInput | null | undefined,
  aiOverride: boolean
): SubmissionLockState {
  if (!check) {
    return {
      isBlockedByAi: false,
      isSubmitDisabled: false,
      warningReason: null,
    };
  }

  const blockedInfra = check.is_public_infrastructure === false;
  const blockedRelated =
    check.is_related === false || check.verdict === 'Invalid Evidence';
  const isBlockedByAi = blockedInfra || blockedRelated;

  if (!isBlockedByAi) {
    return {
      isBlockedByAi: false,
      isSubmitDisabled: false,
      warningReason: null,
    };
  }

  const fallbackMsg = blockedInfra
    ? 'AI Gatekeeper flagged this photo as unrelated or not outdoor public infrastructure.'
    : 'AI Auditor flagged the submitted repair photo as unrelated to the baseline defect location.';

  const warningReason =
    check.rejection_reason?.trim() ||
    check.reasoning?.trim() ||
    fallbackMsg;

  return {
    isBlockedByAi: true,
    isSubmitDisabled: !aiOverride,
    warningReason,
  };
}

export function getAuditBadgeMeta(verdict: AuditVerdict, isRelated?: boolean): {
  label: string;
  variant: 'moss' | 'amber' | 'red';
  isPositive: boolean;
} {
  if (isRelated === false || verdict === 'Invalid Evidence') {
    return { label: 'Invalid Evidence', variant: 'red', isPositive: false };
  }
  if (verdict === 'Resolved') {
    return { label: 'Standard Met', variant: 'moss', isPositive: true };
  }
  if (verdict === 'Partially Patched') {
    return { label: 'Partial Repair', variant: 'amber', isPositive: false };
  }
  return { label: 'Unresolved', variant: 'red', isPositive: false };
}
