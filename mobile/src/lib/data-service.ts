// ============================================================
// STILL POINT Mobile Data Integration Layer
// Direct Supabase query service mirroring src/lib/data-service.ts
// Exact table names, column names, RPCs, and storage bucket.
// ============================================================

import { File } from 'expo-file-system';
import {
  BBMP_FALLBACK_ASSETS,
  BBMP_FALLBACK_AUTHORITIES,
  BBMP_FALLBACK_ISSUES,
} from '@/lib/bbmp-fallback';
import {
  BBMP_8_AUTHORITIES,
  isPointInZonePolygon,
  resolveBBMPZone,
} from '@/lib/bbmp-zones';
import {
  sanitizeDeepLinkIssueId,
  validateRasterImageUpload,
} from '@/lib/security';
import { getSupabaseClient } from '@/lib/supabase';
import { geoToLatLng } from '@/lib/utils';
import {
  AIReportResult,
  Asset,
  AuditVerdict,
  Authority,
  DefectCategory,
  Issue,
  IssueStatus,
  Media,
  MediaStage,
  ProximityAssessment,
  StatusUpdate,
} from '@/types';

export interface IssueFilter {
  status?: string;
  severity?: number | string;
  category?: string;
  authorityId?: string;
  assetId?: string;
  searchQuery?: string;
}

export interface CreateIssueInput {
  asset_id?: string | null;
  reported_by?: string | null;
  authority_id?: string | null;
  category: DefectCategory;
  severity: number;
  status?: IssueStatus;
  ai_raw_json?: AIReportResult | null;
  human_final_json?: AIReportResult | null;
  lat?: number;
  lng?: number;
  sla_due_at?: string | null;
  media_url?: string | null;
  media_stage?: MediaStage;
  initial_notes?: string | null;
}

export function buildEwktPoint(lat: number, lng: number): string {
  return `SRID=4326;POINT(${lng} ${lat})`;
}

export function formatSupabaseError(
  error:
    | { code?: string | null; message?: string | null; hint?: string | null }
    | null
    | undefined,
  fallback: string
): string {
  if (!error) return fallback;
  const msg = (error.message || '').trim() || fallback;
  const code = error.code ? `[${error.code}] ` : '';
  const hint = error.hint ? ` (${error.hint})` : '';
  return `${code}${msg}${hint}`;
}

/**
 * Robust extraction of lat/lng from any PostGIS Point representation
 */
export function extractCoordinates(geom: unknown): { lat: number; lng: number } | null {
  if (!geom) return null;
  const fromUtil = geoToLatLng(geom);
  if (fromUtil) return fromUtil;

  if (typeof geom === 'string') {
    const match = geom.match(/POINT\s*\(\s*([-\d.]+)\s+([-\d.]+)\s*\)/i);
    if (match) {
      return { lng: parseFloat(match[1]), lat: parseFloat(match[2]) };
    }
  }

  if (typeof geom === 'object' && geom !== null) {
    const g = geom as { coordinates?: number[]; x?: number; y?: number };
    if (Array.isArray(g.coordinates) && g.coordinates.length >= 2) {
      return { lng: Number(g.coordinates[0]), lat: Number(g.coordinates[1]) };
    }
    if (typeof g.y === 'number' && typeof g.x === 'number') {
      return { lat: g.y, lng: g.x };
    }
  }

  return null;
}

/**
 * Point-in-polygon ray casting check for GeoJSON Polygon or WKT POLYGON
 */
export function isPointInPolygon(lng: number, lat: number, polygonGeom: unknown): boolean {
  return isPointInZonePolygon(lng, lat, polygonGeom);
}

const ASSET_PHOTO_BY_ID = new Map<string, string>(
  BBMP_FALLBACK_ASSETS.filter((a) => Boolean(a.photo_url)).map((a) => [
    a.id,
    a.photo_url as string,
  ])
);

function normalizeAsset(row: Record<string, unknown>): Asset {
  const coords = extractCoordinates(row.geom);
  const authority = (row.authorities || row.authority || undefined) as Authority | undefined;
  const id = String(row.id);
  const photoUrl =
    typeof row.photo_url === 'string' && row.photo_url.trim()
      ? row.photo_url.trim()
      : ASSET_PHOTO_BY_ID.get(id);

  return {
    id,
    name: String(row.name || ''),
    asset_type: row.asset_type as Asset['asset_type'],
    geom: row.geom,
    authority_id: (row.authority_id as string) || null,
    condition_score: Number(row.condition_score ?? 100),
    status: String(row.status || 'Active'),
    created_at: String(row.created_at || new Date().toISOString()),
    ...(photoUrl ? { photo_url: photoUrl } : {}),
    authority,
    lat: coords?.lat,
    lng: coords?.lng,
  };
}

export function findNearestAsset(
  lat?: number,
  lng?: number,
  assetsList: Asset[] = BBMP_FALLBACK_ASSETS
): Asset {
  const pool = assetsList.length > 0 ? assetsList : BBMP_FALLBACK_ASSETS;
  if (lat === undefined || lng === undefined) return pool[0];
  let closest = pool[0];
  let minDist = Infinity;
  for (const asset of pool) {
    const coords = extractCoordinates(asset.geom);
    const aLat = asset.lat ?? coords?.lat;
    const aLng = asset.lng ?? coords?.lng;
    if (aLat !== undefined && aLng !== undefined) {
      const dist = Math.hypot(aLat - lat, aLng - lng);
      if (dist < minDist) {
        minDist = dist;
        closest = asset;
      }
    }
  }
  return closest;
}

function normalizeIssue(row: Record<string, unknown>): Issue {
  const rawAsset = (row.assets || row.asset || null) as Record<string, unknown> | null;
  const asset = rawAsset ? normalizeAsset(rawAsset) : undefined;
  const authority = (row.authorities || row.authority || undefined) as Authority | undefined;

  const rawMedia = (row.media || []) as Record<string, unknown>[];
  const media: Media[] = Array.isArray(rawMedia)
    ? rawMedia.map((m) => ({
        id: String(m.id),
        issue_id: String(m.issue_id || row.id),
        file_url: String(m.file_url || ''),
        stage: (m.stage as MediaStage) || 'before',
        captured_at: String(m.captured_at || m.created_at || new Date().toISOString()),
        exif_geom: m.exif_geom,
        created_at: String(m.created_at || new Date().toISOString()),
      }))
    : [];

  const rawUpdates = (row.status_updates || []) as Record<string, unknown>[];
  const status_updates: StatusUpdate[] = Array.isArray(rawUpdates)
    ? rawUpdates
        .map((u) => ({
          id: String(u.id),
          issue_id: String(u.issue_id || row.id),
          prev_status: (u.prev_status as IssueStatus) || null,
          new_status: (u.new_status as IssueStatus) || 'Reported',
          audit_verdict: (u.audit_verdict as AuditVerdict) || null,
          audit_confidence: typeof u.audit_confidence === 'number' ? u.audit_confidence : null,
          notes: (u.notes as string) || null,
          updated_by: (u.updated_by as string) || null,
          created_at: String(u.created_at || new Date().toISOString()),
        }))
        .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
    : [];

  const coords =
    extractCoordinates(row.geom) ||
    (asset && asset.lat !== undefined && asset.lng !== undefined
      ? { lat: asset.lat, lng: asset.lng }
      : null);

  return {
    id: String(row.id),
    asset_id: (row.asset_id as string) || null,
    reported_by: (row.reported_by as string) || null,
    authority_id: (row.authority_id as string) || null,
    category: (row.category as DefectCategory) || 'Pothole',
    severity: Number(row.severity || 1),
    status: (row.status as IssueStatus) || 'Reported',
    ai_raw_json: (row.ai_raw_json as AIReportResult) || null,
    human_final_json: (row.human_final_json as AIReportResult) || null,
    sla_due_at: (row.sla_due_at as string) || null,
    escalation_count: Number(row.escalation_count || 0),
    created_at: String(row.created_at || new Date().toISOString()),
    updated_at: String(row.updated_at || new Date().toISOString()),
    asset,
    authority,
    media,
    status_updates,
    ...(coords ? { lat: coords.lat, lng: coords.lng } : {}),
  };
}

export async function fetchAssets(): Promise<Asset[]> {
  try {
    const supabase = getSupabaseClient();
    const { data, error } = await supabase
      .from('assets')
      .select('*, authorities(*)')
      .order('name', { ascending: true });

    if (error || !data || !Array.isArray(data) || data.length === 0) {
      if (error) console.warn('[mobile data-service] fetchAssets fallback:', error.message);
      return BBMP_FALLBACK_ASSETS;
    }

    return data.map((row) => normalizeAsset(row as Record<string, unknown>));
  } catch (err) {
    console.error('[mobile data-service] fetchAssets error:', err);
    return BBMP_FALLBACK_ASSETS;
  }
}

export async function fetchIssues(filter?: IssueFilter): Promise<Issue[]> {
  try {
    const supabase = getSupabaseClient();
    let query = supabase
      .from('issues')
      .select('*, assets(*, authorities(*)), authorities(*), media(*), status_updates(*)')
      .order('created_at', { ascending: false });

    if (filter) {
      if (filter.status && filter.status !== 'all') {
        query = query.eq('status', filter.status);
      }
      if (filter.severity && filter.severity !== 'all') {
        query = query.eq('severity', Number(filter.severity));
      }
      if (filter.category && filter.category !== 'all') {
        query = query.eq('category', filter.category);
      }
      if (filter.authorityId && filter.authorityId !== 'all') {
        query = query.eq('authority_id', filter.authorityId);
      }
      if (filter.assetId && filter.assetId !== 'all') {
        query = query.eq('asset_id', filter.assetId);
      }
    }

    const { data, error } = await query;

    const hasActiveFilter = Boolean(
      filter &&
        ((filter.status && filter.status !== 'all') ||
          (filter.severity && filter.severity !== 'all') ||
          (filter.category && filter.category !== 'all') ||
          (filter.authorityId && filter.authorityId !== 'all') ||
          (filter.assetId && filter.assetId !== 'all'))
    );

    let issues: Issue[];
    if (error || !data || !Array.isArray(data) || (!hasActiveFilter && data.length === 0)) {
      if (error) console.warn('[mobile data-service] fetchIssues fallback:', error.message);
      issues = [...BBMP_FALLBACK_ISSUES];
      if (filter) {
        if (filter.status && filter.status !== 'all') {
          issues = issues.filter((i) => i.status === filter.status);
        }
        if (filter.severity && filter.severity !== 'all') {
          issues = issues.filter((i) => i.severity === Number(filter.severity));
        }
        if (filter.category && filter.category !== 'all') {
          issues = issues.filter((i) => i.category === filter.category);
        }
        if (filter.authorityId && filter.authorityId !== 'all') {
          issues = issues.filter((i) => i.authority_id === filter.authorityId);
        }
        if (filter.assetId && filter.assetId !== 'all') {
          issues = issues.filter((i) => i.asset_id === filter.assetId);
        }
      }
    } else {
      issues = data.map((row) => normalizeIssue(row as Record<string, unknown>));
    }

    if (filter?.searchQuery?.trim()) {
      const q = filter.searchQuery.toLowerCase().trim();
      issues = issues.filter(
        (i) =>
          i.category.toLowerCase().includes(q) ||
          i.asset?.name.toLowerCase().includes(q) ||
          i.authority?.ward_name.toLowerCase().includes(q) ||
          i.authority?.department_name.toLowerCase().includes(q) ||
          i.human_final_json?.technical_summary?.toLowerCase().includes(q) ||
          i.ai_raw_json?.technical_summary?.toLowerCase().includes(q)
      );
    }

    return issues;
  } catch (err) {
    console.error('[mobile data-service] fetchIssues error:', err);
    return [...BBMP_FALLBACK_ISSUES];
  }
}

export async function fetchIssueById(id: string): Promise<Issue | null> {
  const cleanId = sanitizeDeepLinkIssueId(id);
  if (!cleanId) {
    return null;
  }

  try {
    const supabase = getSupabaseClient();
    const { data, error } = await supabase
      .from('issues')
      .select('*, assets(*, authorities(*)), authorities(*), media(*), status_updates(*)')
      .eq('id', cleanId)
      .single();

    if (error || !data) return null;
    return normalizeIssue(data as Record<string, unknown>);
  } catch (err) {
    console.error('[mobile data-service] fetchIssueById error:', err);
    return null;
  }
}

export async function fetchAuthorities(): Promise<Authority[]> {
  try {
    const supabase = getSupabaseClient();
    const { data, error } = await supabase
      .from('authorities')
      .select('*')
      .order('ward_name', { ascending: true });

    if (error || !data || !Array.isArray(data) || data.length < 8) {
      if (error) console.warn('[mobile data-service] fetchAuthorities warning:', error.message);
      return BBMP_8_AUTHORITIES;
    }

    return data as Authority[];
  } catch (err) {
    console.error('[mobile data-service] fetchAuthorities error:', err);
    return BBMP_8_AUTHORITIES;
  }
}

/**
 * Deterministically routes GPS lat/lng to one of the 8 official BBMP zones via PostGIS RPC,
 * falling back to identical client-side 8-zone point-in-polygon routing.
 */
export async function routeIssueToAuthority(
  lat: number,
  lng: number
): Promise<Authority | null> {
  try {
    const supabase = getSupabaseClient();
    const { data: rpcData, error: rpcErr } = await supabase.rpc('route_issue_to_authority', {
      lat,
      lng,
    });

    if (!rpcErr && Array.isArray(rpcData) && rpcData.length > 0) {
      const row = rpcData[0] as Record<string, unknown>;
      return {
        id: String(row.authority_id || row.id || ''),
        department_name: String(row.department_name || ''),
        ward_name: String(row.ward_name || ''),
        ward_polygon: null,
        contact_name: String(row.contact_name || ''),
        email: String(row.email || ''),
        phone: (row.phone as string) || null,
        portal_url: (row.portal_url as string) || null,
        created_at: new Date().toISOString(),
      };
    }

    const authorities = await fetchAuthorities();
    return resolveBBMPZone(lat, lng, authorities);
  } catch (err) {
    console.error('[mobile data-service] routeIssueToAuthority error:', err);
    return resolveBBMPZone(lat, lng, BBMP_8_AUTHORITIES);
  }
}

/**
 * Queues a formal municipal notice in the Supabase `outbox` table.
 */
export async function queueOutboxNotice(input: {
  issueId: string;
  toEmail: string;
  subject: string;
  body: string;
  status?: 'pending' | 'sent' | 'failed';
  resendId?: string | null;
}): Promise<{ success: boolean; error?: string }> {
  try {
    const supabase = getSupabaseClient();
    const { error } = await supabase.from('outbox').insert({
      issue_id: input.issueId,
      to_email: input.toEmail,
      subject: input.subject,
      body: input.body,
      status: input.status || 'sent',
      sent_at: new Date().toISOString(),
      resend_id: input.resendId || null,
    });
    if (error) {
      return { success: false, error: error.message };
    }
    return { success: true };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : 'Outbox insert failed',
    };
  }
}

/**
 * Reads bytes from a local Expo file:// URI or Android content:// URI.
 */
async function readImageBytesFromUri(normalizedUri: string): Promise<ArrayBuffer> {
  try {
    const localFile = new File(normalizedUri);
    const buffer = await localFile.arrayBuffer();
    if (buffer.byteLength > 0) {
      return buffer;
    }
  } catch {
    // Fall back to fetch() for content:// or platform-managed URIs
  }

  const response = await fetch(normalizedUri);
  if (!response.ok) {
    throw new Error(`Unable to read image file (HTTP ${response.status}).`);
  }
  return response.arrayBuffer();
}

/**
 * Uploads a local JPEG/PNG/WebP image URI to Supabase Storage bucket 'infrastructure-media'.
 */
export async function uploadMediaFromUri(
  fileUri: string,
  folder = 'issues'
): Promise<{ success: boolean; publicUrl?: string; error?: string }> {
  try {
    const preCheck = validateRasterImageUpload({ uri: fileUri });
    if (!preCheck.valid) {
      return { success: false, error: preCheck.error || 'Unsupported image file.' };
    }

    const supabase = getSupabaseClient();
    if (typeof supabase.auth?.getSession === 'function') {
      const { data: sessionData, error: sessionErr } = await supabase.auth.getSession();
      if (sessionErr) {
        return {
          success: false,
          error: `Authentication check failed before photo upload: ${sessionErr.message}`,
        };
      }
      if (!sessionData?.session?.user && typeof supabase.auth?.getUser === 'function') {
        const { data: authData } = await supabase.auth.getUser();
        if (!authData?.user) {
          return {
            success: false,
            error: 'Your session expired before photo upload. Please sign in again.',
          };
        }
      }
    }

    const normalizedUri = fileUri.startsWith('/') ? `file://${fileUri}` : fileUri;
    const buffer = await readImageBytesFromUri(normalizedUri);
    const headerBytes = new Uint8Array(buffer.slice(0, 64));
    const validation = validateRasterImageUpload({
      uri: normalizedUri,
      byteLength: buffer.byteLength,
      headerBytes,
    });

    if (!validation.valid || !validation.mimeType || !validation.extension) {
      return {
        success: false,
        error: validation.error || 'Only valid JPEG, PNG, or WebP images may be uploaded.',
      };
    }

    const safeFolder = folder.replace(/[^a-zA-Z0-9_-]/g, '') || 'issues';
    const filename = `${safeFolder}/${Date.now()}-${Math.random().toString(36).substring(2, 8)}.${validation.extension}`;

    const { error: uploadErr } = await supabase.storage
      .from('infrastructure-media')
      .upload(filename, buffer, {
        contentType: validation.mimeType,
        cacheControl: '3600',
        upsert: false,
      });

    if (uploadErr) {
      return {
        success: false,
        error: `Storage upload failed: ${formatSupabaseError(
          uploadErr as { code?: string; message?: string },
          'Unable to upload photo to infrastructure-media.'
        )}`,
      };
    }

    const { data: urlData } = supabase.storage
      .from('infrastructure-media')
      .getPublicUrl(filename);

    const publicUrl = urlData?.publicUrl || '';
    if (!publicUrl.startsWith('http')) {
      return {
        success: false,
        error: 'Supabase Storage returned an invalid public image URL.',
      };
    }

    return { success: true, publicUrl };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Storage upload failed';
    return { success: false, error: message };
  }
}

/**
 * Inserts real issue into issues table, links media, and logs initial status_update.
 * Strictly maps top-level fields to public.issues schema columns so unmigrated metadata
 * (such as ai_override or triage flags) remains safely inside JSONB payloads.
 */
export async function createIssue(
  data: CreateIssueInput
): Promise<{ success: boolean; issue?: Issue; error?: string; warning?: string }> {
  try {
    const supabase = getSupabaseClient();
    let reportedBy = data.reported_by ?? null;

    if (!reportedBy) {
      if (typeof supabase.auth?.getSession === 'function') {
        const { data: sessionData, error: sessionErr } = await supabase.auth.getSession();
        if (sessionErr) {
          return {
            success: false,
            error: `Authentication check failed: ${sessionErr.message}`,
          };
        }
        reportedBy = sessionData?.session?.user?.id ?? null;
      }

      if (!reportedBy && typeof supabase.auth?.getUser === 'function') {
        const { data: authData } = await supabase.auth.getUser();
        reportedBy = authData?.user?.id ?? null;
      }
    }

    if (!reportedBy) {
      return {
        success: false,
        error: 'Your session is not authenticated. Please sign in again before submitting.',
      };
    }

    const clampedSeverity = Math.min(
      4,
      Math.max(1, Math.round(Number(data.severity) || 2))
    );
    const slaDue =
      data.sla_due_at ||
      new Date(Date.now() + (clampedSeverity >= 3 ? 14 : 30) * 86400000).toISOString();

    const insertPayload: Record<string, unknown> = {
      asset_id: data.asset_id || null,
      reported_by: reportedBy,
      authority_id: data.authority_id || null,
      category: data.category,
      severity: clampedSeverity,
      status: data.status || 'Reported',
      ai_raw_json: data.ai_raw_json || null,
      human_final_json: data.human_final_json || null,
      sla_due_at: slaDue,
      escalation_count: 0,
    };

    if (
      typeof data.lat === 'number' &&
      Number.isFinite(data.lat) &&
      typeof data.lng === 'number' &&
      Number.isFinite(data.lng)
    ) {
      insertPayload.geom = buildEwktPoint(data.lat, data.lng);
    }

    const { data: inserted, error: insertError } = await supabase
      .from('issues')
      .insert(insertPayload)
      .select('*, assets(*, authorities(*)), authorities(*)')
      .single();

    if (insertError) {
      return {
        success: false,
        error: formatSupabaseError(
          insertError,
          'Failed to create defect report in Supabase.'
        ),
      };
    }

    const newIssueId = inserted.id as string;
    const childWarnings: string[] = [];

    if (data.media_url) {
      const mediaPayload: Record<string, unknown> = {
        issue_id: newIssueId,
        file_url: data.media_url,
        stage: data.media_stage || 'before',
        captured_at: new Date().toISOString(),
      };
      if (
        typeof data.lat === 'number' &&
        Number.isFinite(data.lat) &&
        typeof data.lng === 'number' &&
        Number.isFinite(data.lng)
      ) {
        mediaPayload.exif_geom = buildEwktPoint(data.lat, data.lng);
      }
      const { error: mediaErr } = await supabase.from('media').insert(mediaPayload);
      if (mediaErr) {
        console.warn('[mobile data-service] media insert warning:', mediaErr.message);
        childWarnings.push(
          `Media link failed: ${formatSupabaseError(mediaErr, 'Unable to attach image.')}`
        );
      }
    }

    const { error: statusErr } = await supabase.from('status_updates').insert({
      issue_id: newIssueId,
      prev_status: null,
      new_status: data.status || 'Reported',
      notes: data.initial_notes || 'Defect reported via STILL POINT mobile app.',
      updated_by: reportedBy,
    });
    if (statusErr) {
      console.warn('[mobile data-service] status_updates insert warning:', statusErr.message);
      childWarnings.push(
        `Timeline log failed: ${formatSupabaseError(statusErr, 'Unable to log status update.')}`
      );
    }

    const fullIssue = await fetchIssueById(newIssueId);
    return {
      success: true,
      issue: fullIssue || normalizeIssue(inserted as Record<string, unknown>),
      ...(childWarnings.length > 0 ? { warning: childWarnings.join(' | ') } : {}),
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unknown error during issue creation';
    return { success: false, error: message };
  }
}

/**
 * Attaches a media row (e.g. citizen 'after' repair verification photo) to an issue.
 */
export async function addIssueMedia(
  issueId: string,
  fileUrl: string,
  stage: MediaStage,
  coords?: { lat: number; lng: number } | null
): Promise<{ success: boolean; error?: string }> {
  try {
    const supabase = getSupabaseClient();
    const payload: Record<string, unknown> = {
      issue_id: issueId,
      file_url: fileUrl,
      stage,
      captured_at: new Date().toISOString(),
    };
    if (coords) {
      payload.exif_geom = buildEwktPoint(coords.lat, coords.lng);
    }
    const { error } = await supabase.from('media').insert(payload);
    if (error) return { success: false, error: formatSupabaseError(error, 'Failed to save media record') };
    return { success: true };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : 'Failed to save media record',
    };
  }
}

/**
 * Updates issue status and inserts audit log into status_updates table.
 */
export async function updateIssueStatus(
  id: string,
  newStatus: IssueStatus,
  notes?: string | null,
  verdict?: AuditVerdict | null,
  confidence?: number | null,
  updatedBy?: string | null
): Promise<{ success: boolean; issue?: Issue; error?: string }> {
  try {
    const supabase = getSupabaseClient();
    const { data: authData } = await supabase.auth.getUser();
    const actorId = updatedBy ?? authData.user?.id ?? null;

    const { data: currentIssue } = await supabase
      .from('issues')
      .select('status')
      .eq('id', id)
      .single();

    const prevStatus = (currentIssue?.status as IssueStatus) || null;

    const { error: updateErr } = await supabase
      .from('issues')
      .update({
        status: newStatus,
        updated_at: new Date().toISOString(),
      })
      .eq('id', id);

    if (updateErr) {
      return { success: false, error: updateErr.message };
    }

    await supabase.from('status_updates').insert({
      issue_id: id,
      prev_status: prevStatus,
      new_status: newStatus,
      audit_verdict: verdict || null,
      audit_confidence: typeof confidence === 'number' ? confidence : null,
      notes: notes || null,
      updated_by: actorId,
    });

    const updated = await fetchIssueById(id);
    return { success: true, issue: updated || undefined };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unknown error updating status';
    return { success: false, error: message };
  }
}

export interface SubmitVerificationUpdateInput {
  issueId: string;
  currentStatus: IssueStatus;
  assessment: ProximityAssessment;
  comment?: string;
  aiOverride?: boolean;
  photoUri?: string | null;
  uploadedUrl?: string | null;
  lat?: number | null;
  lng?: number | null;
  updatedBy?: string | null;
}

interface VerificationQueryTableLike {
  insert(
    values: Record<string, unknown>
  ): Promise<{ error: { message: string } | null }>;
}

export interface VerificationSupabaseLike {
  auth: {
    getUser(): Promise<{ data: { user: { id: string } | null } }>;
  };
  from(table: string): VerificationQueryTableLike;
}

export interface SubmitVerificationDeps {
  supabaseClient?: VerificationSupabaseLike;
  uploadMedia?: typeof uploadMediaFromUri;
}

export function mapAssessmentToStatus(
  assessment: ProximityAssessment,
  currentStatus: IssueStatus
): IssueStatus {
  if (assessment === 'Work in progress') return 'In Progress';
  if (assessment === 'Repaired') return 'Repair Claimed';
  return currentStatus;
}

/**
 * Attaches a citizen proximity verification photo and status_update onto a
 * pre-existing issue. Strictly writes to `infrastructure-media`, `public.media`,
 * and `public.status_updates` — NEVER inserts a new row into `public.issues`.
 */
export async function submitExistingIssueVerificationUpdate(
  input: SubmitVerificationUpdateInput,
  deps?: SubmitVerificationDeps
): Promise<{
  success: boolean;
  mediaUrl?: string | null;
  newStatus?: IssueStatus;
  error?: string;
}> {
  try {
    const supabase =
      deps?.supabaseClient ??
      (getSupabaseClient() as unknown as VerificationSupabaseLike);
    const uploadFn = deps?.uploadMedia ?? uploadMediaFromUri;

    let actorId = input.updatedBy ?? null;
    if (!actorId) {
      try {
        const { data: authData } = await supabase.auth.getUser();
        actorId = authData.user?.id ?? null;
      } catch {
        actorId = null;
      }
    }

    let mediaUrl = input.uploadedUrl || null;
    if (!mediaUrl && input.photoUri) {
      const uploadRes = await uploadFn(input.photoUri, 'verifications');
      if (!uploadRes.success || !uploadRes.publicUrl) {
        return {
          success: false,
          error: uploadRes.error || 'Failed to upload verification photo',
        };
      }
      mediaUrl = uploadRes.publicUrl;
    }

    if (mediaUrl) {
      const stage: MediaStage =
        input.assessment === 'Repaired' ? 'after' : 'progress';
      const mediaPayload: Record<string, unknown> = {
        issue_id: input.issueId,
        file_url: mediaUrl,
        stage,
        captured_at: new Date().toISOString(),
      };
      if (
        typeof input.lat === 'number' &&
        typeof input.lng === 'number'
      ) {
        mediaPayload.exif_geom = buildEwktPoint(input.lat, input.lng);
      }

      const { error: mediaErr } = await supabase
        .from('media')
        .insert(mediaPayload);
      if (mediaErr) {
        return { success: false, error: mediaErr.message };
      }
    }

    const mappedStatus = mapAssessmentToStatus(
      input.assessment,
      input.currentStatus
    );
    const noteParts = [`[Proximity Verification: ${input.assessment}]`];
    if (input.comment?.trim()) {
      noteParts.push(input.comment.trim());
    }
    if (typeof input.lat === 'number' && typeof input.lng === 'number') {
      noteParts.push(
        `GPS: ${input.lat.toFixed(5)}, ${input.lng.toFixed(5)}`
      );
    }
    if (input.aiOverride) {
      noteParts.push('[ai_override: true]');
    }
    if (mediaUrl) {
      noteParts.push(`Photo: ${mediaUrl}`);
    }

    const { error: statusErr } = await supabase
      .from('status_updates')
      .insert({
        issue_id: input.issueId,
        prev_status: input.currentStatus,
        new_status: mappedStatus,
        notes: noteParts.join(' | '),
        updated_by: actorId,
      });

    if (statusErr) {
      return { success: false, error: statusErr.message };
    }

    return {
      success: true,
      mediaUrl,
      newStatus: mappedStatus,
    };
  } catch (err) {
    return {
      success: false,
      error:
        err instanceof Error
          ? err.message
          : 'Failed to submit proximity verification update',
    };
  }
}
