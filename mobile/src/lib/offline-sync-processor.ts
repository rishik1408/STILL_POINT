// ============================================================
// STILL POINT Mobile Offline Draft Sync Processor
// Executes the complete citizen report pipeline when connectivity returns,
// aligned with main's Vite client-side AI & Bengaluru BBMP setup.
// ============================================================

import {
  analyzeDefectPhoto,
  draftAuthorityNotice,
} from '@/lib/ai-service';
import {
  createIssue,
  queueOutboxNotice,
  routeIssueToAuthority,
  uploadMediaFromUri,
} from '@/lib/data-service';
import { DEFAULT_COORDINATES } from '@/theme/tokens';
import { OfflineDraftRecord } from '@/types';

/**
 * Processes a single queued offline draft once network connectivity returns:
 *   1. Upload compressed photo to Supabase Storage ('infrastructure-media')
 *   2. Run client-side AI structural triage (Groq LLM / deterministic Bengaluru BBMP engine)
 *   3. Route GPS coordinates to responsible BBMP ward authority
 *   4. Persist issue + media + status_update to Supabase
 *   5. Draft formal BBMP municipal notice and queue in Supabase outbox
 */
export async function processOfflineDraft(draft: OfflineDraftRecord): Promise<void> {
  const lat = draft.lat ?? DEFAULT_COORDINATES.lat;
  const lng = draft.lng ?? DEFAULT_COORDINATES.lng;

  // 1. Upload compressed photo to Supabase Storage
  const uploadRes = await uploadMediaFromUri(draft.photoUri, 'issues');

  // 2. Client-side AI structural triage (matching main's Vite architecture)
  const aiResult = await analyzeDefectPhoto({
    photoUri: draft.photoUri,
    lat,
    lng,
    userNotes: draft.note,
  });

  // 3. Deterministic ward routing (Supabase PostGIS RPC -> BBMP polygons)
  const authority = await routeIssueToAuthority(lat, lng);
  const slaDays = aiResult.severity >= 3 ? 14 : 30;
  const slaDue = new Date(Date.now() + slaDays * 86400000).toISOString();

  // 4. Create issue record in Supabase
  const createRes = await createIssue({
    category: aiResult.defect_category,
    severity: aiResult.severity,
    status: 'Reported',
    lat,
    lng,
    authority_id: authority?.id || null,
    media_url: uploadRes.publicUrl || null,
    media_stage: 'before',
    sla_due_at: slaDue,
    initial_notes: draft.note || 'Reported via STILL POINT Mobile (Offline Queue Sync).',
    ai_raw_json: aiResult,
    human_final_json: {
      ...aiResult,
      user_note: draft.note || undefined,
    },
  });

  if (!createRes.success) {
    throw new Error(createRes.error || 'Failed to persist queued issue to Supabase');
  }

  // 5. Draft BBMP municipal SLA notice and persist to Supabase outbox
  const ticketId =
    createRes.issue?.id || `STILL-${Math.random().toString(36).substring(2, 8).toUpperCase()}`;

  const notice = draftAuthorityNotice({
    ticketId,
    category: aiResult.defect_category,
    severity: aiResult.severity,
    lat,
    lng,
    technicalSummary: aiResult.technical_summary,
    suggestedAction: aiResult.suggested_action,
    userNote: draft.note,
    slaDueAt: slaDue,
    authority,
  });

  if (createRes.issue?.id) {
    await queueOutboxNotice({
      issueId: createRes.issue.id,
      toEmail: notice.recipient,
      subject: notice.subject,
      body: notice.body,
      status: 'sent',
    });
  }
}
