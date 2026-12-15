// ============================================================
// STILL POINT Mobile Offline Draft Sync Processor
// Upon reconnection:
//   1. Reverse-geocodes pending addresses via OSM Nominatim
//   2. Updates SQLite draft address record
//   3. Uploads queued watermarked JPEG to Supabase Storage
//   4. Runs Vision Transformer / AI defect triage
//   5. Inserts record into public.issues + media + status_updates + outbox
// ============================================================

import {
  analyzeDefectPhoto,
  draftAuthorityNotice,
} from '@/lib/ai-service';
import {
  createIssue,
  queueOutboxNotice,
  routeIssueToAuthority,
  submitExistingIssueVerificationUpdate,
  uploadMediaFromUri,
} from '@/lib/data-service';
import {
  ADDRESS_PENDING_LABEL,
  reverseGeocodeNominatim,
} from '@/lib/geocoding';
import { offlineQueue } from '@/lib/offline-queue';
import { DEFAULT_COORDINATES } from '@/theme/tokens';
import {
  AIReportResult,
  Authority,
  Issue,
  OfflineDraftRecord,
  OfflineIssueUpdateRecord,
} from '@/types';

export interface OfflineSyncDeps {
  reverseGeocode?: (lat: number, lng: number) => Promise<{ address: string; pending: boolean }>;
  updateDraftAddress?: (id: number, address: string, pending: boolean) => Promise<void>;
  uploadMedia?: (uri: string, folder?: string) => Promise<{ success: boolean; publicUrl?: string; error?: string }>;
  analyzeDefect?: (input: {
    photoUri?: string;
    lat?: number;
    lng?: number;
    userNotes?: string;
  }) => Promise<AIReportResult>;
  routeAuthority?: (lat: number, lng: number) => Promise<Authority | null>;
  createIssueRecord?: typeof createIssue;
  queueOutbox?: typeof queueOutboxNotice;
}

export interface ProcessedOfflineDraftResult {
  issueId: string;
  resolvedAddress: string;
  uploadedUrl: string | null;
  issue?: Issue;
}

/**
 * Processes a single queued offline draft once network connectivity returns.
 * Supports dependency injection for deterministic Jest verification.
 */
export async function processOfflineDraft(
  draft: OfflineDraftRecord,
  deps?: OfflineSyncDeps
): Promise<ProcessedOfflineDraftResult> {
  const lat = draft.lat ?? DEFAULT_COORDINATES.lat;
  const lng = draft.lng ?? DEFAULT_COORDINATES.lng;

  const reverseGeocodeFn =
    deps?.reverseGeocode ??
    ((la, lo) => reverseGeocodeNominatim(la, lo, { isOnline: true }));
  const updateAddressFn =
    deps?.updateDraftAddress ??
    ((id, addr, pending) => offlineQueue.updateDraftAddress(id, addr, pending));
  const uploadFn = deps?.uploadMedia ?? uploadMediaFromUri;
  const analyzeFn = deps?.analyzeDefect ?? analyzeDefectPhoto;
  const routeFn = deps?.routeAuthority ?? routeIssueToAuthority;
  const createFn = deps?.createIssueRecord ?? createIssue;
  const outboxFn = deps?.queueOutbox ?? queueOutboxNotice;

  // 1. Reverse-geocode pending address if captured while offline
  let resolvedAddress = draft.address || ADDRESS_PENDING_LABEL;
  if (draft.addressPending || resolvedAddress === ADDRESS_PENDING_LABEL) {
    const geo = await reverseGeocodeFn(lat, lng);
    resolvedAddress = geo.address;
    await updateAddressFn(draft.id, geo.address, geo.pending).catch(() => {});
  }

  // 2. Upload queued watermarked JPEG to Supabase Storage ('infrastructure-media')
  const uploadRes = await uploadFn(draft.photoUri, 'issues');
  if (!uploadRes.success || !uploadRes.publicUrl) {
    throw new Error(
      uploadRes.error || 'Failed to upload queued report photo to Supabase Storage.'
    );
  }

  // 3. Run Vision Transformer / AI structural triage
  const combinedNotes = [
    draft.note?.trim(),
    resolvedAddress !== ADDRESS_PENDING_LABEL ? `Location: ${resolvedAddress}` : '',
  ]
    .filter(Boolean)
    .join(' | ');

  const aiResult = await analyzeFn({
    photoUri: draft.photoUri,
    lat,
    lng,
    userNotes: combinedNotes,
  });

  // 4. Deterministic ward routing (Supabase PostGIS RPC -> BBMP polygons)
  const authority = await routeFn(lat, lng);
  const slaDays = aiResult.severity >= 3 ? 14 : 30;
  const slaDue = new Date(Date.now() + slaDays * 86400000).toISOString();

  // 5. Persist issue + media + status_update to public.issues
  const createRes = await createFn({
    category: aiResult.defect_category,
    severity: aiResult.severity,
    status: 'Reported',
    lat,
    lng,
    authority_id: authority?.id || null,
    media_url: uploadRes.publicUrl || null,
    media_stage: 'before',
    sla_due_at: slaDue,
    initial_notes:
      combinedNotes || 'Reported via STILL POINT Mobile (Offline Queue Sync).',
    ai_raw_json: aiResult,
    human_final_json: {
      ...aiResult,
      user_note: combinedNotes || undefined,
    },
  });

  if (!createRes.success) {
    throw new Error(createRes.error || 'Failed to persist queued issue to Supabase');
  }

  const ticketId =
    createRes.issue?.id ||
    `STILL-${Math.random().toString(36).substring(2, 8).toUpperCase()}`;

  // 6. Draft formal BBMP municipal SLA notice and queue in Supabase outbox
  const notice = draftAuthorityNotice({
    ticketId,
    category: aiResult.defect_category,
    severity: aiResult.severity,
    lat,
    lng,
    address: resolvedAddress !== ADDRESS_PENDING_LABEL ? resolvedAddress : undefined,
    technicalSummary: aiResult.technical_summary,
    suggestedAction: aiResult.suggested_action,
    userNote: draft.note,
    slaDueAt: slaDue,
    authority,
  });

  if (createRes.issue?.id) {
    await outboxFn({
      issueId: createRes.issue.id,
      toEmail: notice.recipient,
      subject: notice.subject,
      body: notice.body,
      status: 'sent',
    }).catch(() => {});
  }

  return {
    issueId: ticketId,
    resolvedAddress,
    uploadedUrl: uploadRes.publicUrl || null,
    issue: createRes.issue,
  };
}

/**
 * Processes a queued citizen proximity photo verification update on an existing
 * issue once network connectivity returns. Strictly writes to `public.media` and
 * `public.status_updates` (never inserts into `public.issues`).
 */
export async function processOfflineIssueUpdate(
  record: OfflineIssueUpdateRecord,
  deps?: {
    submitUpdate?: typeof submitExistingIssueVerificationUpdate;
  }
): Promise<{ mediaUrl?: string | null }> {
  const submitFn = deps?.submitUpdate ?? submitExistingIssueVerificationUpdate;

  const res = await submitFn({
    issueId: record.issueId,
    currentStatus: record.currentStatus,
    assessment: record.assessment,
    comment: record.comment,
    aiOverride: record.aiOverride,
    photoUri: record.photoUri,
    lat: record.lat,
    lng: record.lng,
  });

  if (!res.success) {
    throw new Error(res.error || 'Failed to sync verification update');
  }

  return { mediaUrl: res.mediaUrl ?? null };
}
