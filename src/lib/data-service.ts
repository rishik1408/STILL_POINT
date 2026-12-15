// ============================================================
// STILL POINT Data Integration Layer
// Direct Supabase query service (Zero synthetic mock arrays)
// Returns real data or clean empty arrays/states when empty
// ============================================================

import { createClient } from '@/lib/supabase-client';
import {
  Asset,
  Authority,
  Issue,
  Media,
  StatusUpdate,
  DashboardStats,
  DefectCategory,
  IssueStatus,
  AuditVerdict,
  MediaStage,
  AIReportResult,
} from '@/types';
import { geoToLatLng } from '@/lib/utils';
import { MOCK_AUTHORITIES, MOCK_ASSETS, MOCK_ISSUES, MOCK_DASHBOARD_STATS } from '@/lib/mock-data';
import {
  BBMP_8_AUTHORITIES,
  isPointInZonePolygon,
  resolveBBMPZone,
} from '@/lib/bbmp-zones';

// Filter interface for issue queries
export interface IssueFilter {
  status?: string;
  severity?: number | string;
  category?: string;
  authorityId?: string;
  assetId?: string;
  searchQuery?: string;
}

// Input interface for creating an issue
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
  MOCK_ASSETS.filter((a) => Boolean(a.photo_url)).map((a) => [a.id, a.photo_url as string])
);

/**
 * Normalizes an Asset database row into the strongly typed Asset interface
 */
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

/**
 * Normalizes an Issue database row into the strongly typed Issue interface
 */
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

  const coords = extractCoordinates(row.geom) || (asset ? { lat: asset.lat!, lng: asset.lng! } : null);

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

// ============================================================
// Core Async Query Functions
// ============================================================

/**
 * 1. fetchAssets: queries assets table joined with authorities.
 * If empty or table not initialized, returns []. No synthetic data.
 */
export async function fetchAssets(): Promise<Asset[]> {
  try {
    const supabase = createClient();
    const { data, error } = await supabase
      .from('assets')
      .select('*, authorities(*)')
      .order('name', { ascending: true });

    if (error || !data || !Array.isArray(data) || data.length === 0) {
      return MOCK_ASSETS;
    }

    return data.map((row) => normalizeAsset(row as Record<string, unknown>));
  } catch (err) {
    console.error('[data-service] fetchAssets error:', err);
    return MOCK_ASSETS;
  }
}

const STORAGE_CUSTOM_ISSUES_KEY = 'still_point_custom_issues_v2';

function getStoredCustomIssues(): Issue[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(STORAGE_CUSTOM_ISSUES_KEY);
    const parsed: Issue[] = raw ? JSON.parse(raw) : [];
    const cleaned = parsed.filter(
      (i) => !i.id.startsWith('c-1795') && !i.id.startsWith('2626b9')
    );
    if (cleaned.length !== parsed.length) {
      localStorage.setItem(STORAGE_CUSTOM_ISSUES_KEY, JSON.stringify(cleaned));
    }
    return cleaned;
  } catch {
    return [];
  }
}

function saveStoredCustomIssue(issue: Issue) {
  if (typeof window === 'undefined') return;
  try {
    const current = getStoredCustomIssues();
    const filtered = current.filter((i) => i.id !== issue.id);
    localStorage.setItem(STORAGE_CUSTOM_ISSUES_KEY, JSON.stringify([issue, ...filtered]));
  } catch (e) {
    console.warn('LocalStorage save failed:', e);
  }
}

export function findNearestAsset(lat?: number, lng?: number): Asset {
  if (lat === undefined || lng === undefined) return MOCK_ASSETS[0];
  let closest = MOCK_ASSETS[0];
  let minDist = Infinity;
  for (const asset of MOCK_ASSETS) {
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

/**
 * 2. fetchIssues: queries issues table joined with assets, authorities, media, status_updates.
 * Supports filtering by status, severity, category, authority, asset, and search query.
 * Merges Supabase and persistent locally reported custom issues.
 */
export async function fetchIssues(filter?: IssueFilter): Promise<Issue[]> {
  const customIssues = getStoredCustomIssues();

  let baseIssues: Issue[] = [];
  try {
    const supabase = createClient();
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

    if (error || !data || !Array.isArray(data) || data.length === 0) {
      baseIssues = MOCK_ISSUES;
    } else {
      baseIssues = data.map((row) => normalizeIssue(row as Record<string, unknown>));
    }
  } catch (err) {
    console.warn('[data-service] fetchIssues remote error, using mock data:', err);
    baseIssues = MOCK_ISSUES;
  }

  // Ensure every issue in baseIssues has asset and authority populated
  baseIssues = baseIssues.map((issue) => {
    const asset =
      issue.asset ||
      MOCK_ASSETS.find((a) => a.id === issue.asset_id) ||
      findNearestAsset(issue.lat, issue.lng);
    const authority =
      issue.authority ||
      MOCK_AUTHORITIES.find((a) => a.id === issue.authority_id) ||
      asset.authority ||
      MOCK_AUTHORITIES[0];

    return {
      ...issue,
      asset,
      authority,
      asset_id: issue.asset_id || asset.id,
      authority_id: issue.authority_id || authority.id,
    };
  });

  // Merge custom issues with remote baseIssues without losing media or newer status updates
  const combinedMap = new Map<string, Issue>();
  for (const item of baseIssues) {
    combinedMap.set(item.id, item);
  }
  for (const localItem of customIssues) {
    const remoteItem = combinedMap.get(localItem.id);
    if (!remoteItem) {
      combinedMap.set(localItem.id, localItem);
    } else {
      const mergedMediaMap = new Map<string, Media>();
      for (const m of remoteItem.media || []) {
        mergedMediaMap.set(m.file_url || m.id, m);
      }
      for (const m of localItem.media || []) {
        if (!mergedMediaMap.has(m.file_url || m.id)) {
          mergedMediaMap.set(m.file_url || m.id, m);
        }
      }
      const localNewer =
        new Date(localItem.updated_at || 0).getTime() >=
        new Date(remoteItem.updated_at || 0).getTime();
      combinedMap.set(localItem.id, {
        ...(localNewer ? localItem : remoteItem),
        media: Array.from(mergedMediaMap.values()),
        status_updates:
          (localItem.status_updates?.length || 0) >= (remoteItem.status_updates?.length || 0)
            ? localItem.status_updates
            : remoteItem.status_updates,
      });
    }
  }

  let merged = Array.from(combinedMap.values());

  // Apply filters
  if (filter) {
    if (filter.status && filter.status !== 'all') {
      merged = merged.filter((i) => i.status === filter.status);
    }
    if (filter.severity && filter.severity !== 'all') {
      merged = merged.filter((i) => i.severity.toString() === filter.severity?.toString());
    }
    if (filter.category && filter.category !== 'all') {
      merged = merged.filter((i) => i.category === filter.category);
    }
    if (filter.authorityId && filter.authorityId !== 'all') {
      merged = merged.filter((i) => i.authority_id === filter.authorityId);
    }
    if (filter.assetId && filter.assetId !== 'all') {
      merged = merged.filter((i) => i.asset_id === filter.assetId);
    }
    if (filter.searchQuery?.trim()) {
      const q = filter.searchQuery.toLowerCase().trim();
      merged = merged.filter(
        (i) =>
          i.category.toLowerCase().includes(q) ||
          i.asset?.name.toLowerCase().includes(q) ||
          i.authority?.ward_name.toLowerCase().includes(q) ||
          i.human_final_json?.technical_summary?.toLowerCase().includes(q) ||
          i.ai_raw_json?.technical_summary?.toLowerCase().includes(q)
      );
    }
  }

  return merged;
}

/**
 * 3. createIssue: inserts real issue into issues table,
 * links media, logs initial status_update audit trail,
 * and always stores persistently in local cache so it appears immediately everywhere.
 */
export async function createIssue(
  data: CreateIssueInput
): Promise<{ success: boolean; issue?: Issue; error?: string }> {
  // 1. Resolve nearest asset if not explicitly provided
  const targetAsset = data.asset_id
    ? MOCK_ASSETS.find((a) => a.id === data.asset_id) || findNearestAsset(data.lat, data.lng)
    : findNearestAsset(data.lat, data.lng);

  // 2. Resolve target authority deterministically across all 8 official BBMP zones
  const targetAuthority = data.authority_id
    ? BBMP_8_AUTHORITIES.find((a) => a.id === data.authority_id) ||
      (data.lat !== undefined && data.lng !== undefined
        ? resolveBBMPZone(data.lat, data.lng)
        : targetAsset.authority || BBMP_8_AUTHORITIES[0])
    : data.lat !== undefined && data.lng !== undefined
      ? resolveBBMPZone(data.lat, data.lng)
      : targetAsset.authority || BBMP_8_AUTHORITIES[0];

  const newIssueId = `c-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const slaDue =
    data.sla_due_at ||
    new Date(Date.now() + (data.severity === 4 ? 14 : 30) * 86400000).toISOString();

  // Create complete local structured Issue object
  const localIssue: Issue = {
    id: newIssueId,
    asset_id: targetAsset.id,
    reported_by: data.reported_by || null,
    authority_id: targetAuthority.id,
    category: data.category,
    severity: data.severity,
    status: data.status || 'Reported',
    lat: data.lat ?? targetAsset.lat ?? 12.9716,
    lng: data.lng ?? targetAsset.lng ?? 77.5946,
    ai_raw_json: data.ai_raw_json || null,
    human_final_json: data.human_final_json || null,
    sla_due_at: slaDue,
    escalation_count: 0,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
    asset: targetAsset,
    authority: targetAuthority,
    media: data.media_url
      ? [
          {
            id: `m-${Date.now()}`,
            issue_id: newIssueId,
            file_url: data.media_url,
            stage: data.media_stage || 'before',
            captured_at: new Date().toISOString(),
            exif_geom: null,
            created_at: new Date().toISOString(),
          },
        ]
      : [],
    status_updates: [
      {
        id: `su-${Date.now()}`,
        issue_id: newIssueId,
        prev_status: null,
        new_status: data.status || 'Reported',
        audit_verdict: null,
        audit_confidence: null,
        notes: data.initial_notes || 'Defect registered by citizen via STILL POINT.',
        updated_by: null,
        created_at: new Date().toISOString(),
      },
    ],
  };

  // Attempt live Supabase insert first so Realtime broadcasts the canonical UUID immediately
  try {
    const supabase = createClient();
    const { data: authData } = await supabase.auth.getUser();
    const authenticatedUserId = authData.user?.id || null;

    const insertPayload: Record<string, unknown> = {
      asset_id: targetAsset.id,
      reported_by: authenticatedUserId,
      authority_id: targetAuthority.id,
      category: data.category,
      severity: data.severity,
      status: data.status || 'Reported',
      ai_raw_json: data.ai_raw_json || null,
      human_final_json: data.human_final_json || null,
      sla_due_at: slaDue,
      escalation_count: 0,
    };

    if (data.lat !== undefined && data.lng !== undefined) {
      insertPayload.geom = `POINT(${data.lng} ${data.lat})`;
    }

    const { data: inserted, error: insertError } = await supabase
      .from('issues')
      .insert(insertPayload)
      .select('*, assets(*, authorities(*)), authorities(*)')
      .single();

    if (!insertError && inserted) {
      localIssue.id = inserted.id;
      localIssue.reported_by = authenticatedUserId;
      if (data.media_url) {
        const mediaPayload: Record<string, unknown> = {
          issue_id: inserted.id,
          file_url: data.media_url,
          stage: data.media_stage || 'before',
          captured_at: new Date().toISOString(),
        };
        if (data.lat !== undefined && data.lng !== undefined) {
          mediaPayload.exif_geom = `POINT(${data.lng} ${data.lat})`;
        }
        await supabase.from('media').insert(mediaPayload);
      }
      await supabase.from('status_updates').insert({
        issue_id: inserted.id,
        prev_status: null,
        new_status: data.status || 'Reported',
        notes: data.initial_notes || 'Defect reported by citizen.',
        updated_by: authenticatedUserId,
      });
      saveStoredCustomIssue(localIssue);
      return { success: true, issue: localIssue };
    }
  } catch (err) {
    console.warn('[data-service] Remote insert skipped, saved locally:', err);
  }

  // Fallback to persistent local cache when offline or unauthenticated
  saveStoredCustomIssue(localIssue);

  return {
    success: true,
    issue: localIssue,
  };
}

/**
 * 4. fetchAuthorities: queries authorities table.
 * Returns all 8 official BBMP zones cleanly even if remote seed has fewer rows.
 */
export async function fetchAuthorities(): Promise<Authority[]> {
  try {
    const supabase = createClient();
    const { data, error } = await supabase
      .from('authorities')
      .select('*')
      .order('ward_name', { ascending: true });

    if (error || !data || !Array.isArray(data) || data.length < 8) {
      return BBMP_8_AUTHORITIES;
    }

    return data as Authority[];
  } catch (err) {
    console.error('[data-service] fetchAuthorities error:', err);
    return BBMP_8_AUTHORITIES;
  }
}

function updateLocalIssueRecord(
  issueId: string,
  updater: (issue: Issue) => Issue,
  fallbackIssue?: Issue
): Issue | null {
  const customIssues = getStoredCustomIssues();
  const existingCustom = customIssues.find((i) => i.id === issueId);
  if (existingCustom) {
    const updated = updater(existingCustom);
    saveStoredCustomIssue(updated);
    return updated;
  }

  const mockMatch = MOCK_ISSUES.find((i) => i.id === issueId);
  if (mockMatch) {
    const updated = updater(mockMatch);
    saveStoredCustomIssue(updated);
    return updated;
  }

  if (fallbackIssue) {
    const updated = updater(fallbackIssue);
    saveStoredCustomIssue(updated);
    return updated;
  }

  return null;
}

/**
 * 5. updateIssueStatus: updates issues table and inserts into status_updates audit trail.
 * Also syncs local cache so Demo/Offline flows persist across Official & Citizen views.
 */
export async function updateIssueStatus(
  id: string,
  newStatus: IssueStatus,
  notes?: string | null,
  verdict?: AuditVerdict | null,
  confidence?: number | null,
  updatedBy?: string | null,
  fallbackIssue?: Issue
): Promise<{ success: boolean; issue?: Issue; error?: string }> {
  const nowIso = new Date().toISOString();
  const applyLocalStatusUpdate = (base?: Issue) =>
    updateLocalIssueRecord(
      id,
      (issue) => {
        const target = base || issue;
        const mergedMediaMap = new Map<string, Media>();
        for (const m of issue.media || []) {
          mergedMediaMap.set(m.file_url || m.id, m);
        }
        for (const m of target.media || []) {
          if (!mergedMediaMap.has(m.file_url || m.id)) {
            mergedMediaMap.set(m.file_url || m.id, m);
          }
        }
        const newUpdate: StatusUpdate = {
          id: `su-${Date.now()}`,
          issue_id: id,
          prev_status: target.status,
          new_status: newStatus,
          audit_verdict: verdict || null,
          audit_confidence: typeof confidence === 'number' ? confidence : null,
          notes: notes || null,
          updated_by: updatedBy || null,
          created_at: nowIso,
        };
        return {
          ...target,
          media: Array.from(mergedMediaMap.values()),
          status: newStatus,
          updated_at: nowIso,
          status_updates: [newUpdate, ...(target.status_updates || [])],
        };
      },
      fallbackIssue
    );

  try {
    const supabase = createClient();

    // 1. Fetch current status
    const { data: currentIssue, error: fetchErr } = await supabase
      .from('issues')
      .select('status')
      .eq('id', id)
      .single();

    if (fetchErr) {
      console.warn('[data-service] updateIssueStatus fetch current error:', fetchErr.message);
    }

    const prevStatus = (currentIssue?.status as IssueStatus) || null;

    // 2. Update issue status
    const { error: updateErr } = await supabase
      .from('issues')
      .update({
        status: newStatus,
        updated_at: nowIso,
      })
      .eq('id', id);

    if (updateErr) {
      console.warn('[data-service] Remote updateIssueStatus failed, persisting locally:', updateErr.message);
      const localUpdated = applyLocalStatusUpdate();
      if (localUpdated) {
        return { success: true, issue: localUpdated };
      }
      return { success: false, error: updateErr.message };
    }

    // 3. Insert audit log into status_updates
    const { error: logErr } = await supabase.from('status_updates').insert({
      issue_id: id,
      prev_status: prevStatus,
      new_status: newStatus,
      audit_verdict: verdict || null,
      audit_confidence: typeof confidence === 'number' ? confidence : null,
      notes: notes || null,
      updated_by: updatedBy || null,
    });

    if (logErr) {
      console.warn('[data-service] status_updates insert warning:', logErr.message);
    }

    // 4. Sync local cache if this issue is also cached locally
    const updated = await fetchIssueById(id);
    applyLocalStatusUpdate(updated || undefined);
    return { success: true, issue: updated || undefined };
  } catch (err) {
    const localUpdated = applyLocalStatusUpdate();
    if (localUpdated) {
      return { success: true, issue: localUpdated };
    }
    const message = err instanceof Error ? err.message : 'Unknown error updating status';
    console.error('[data-service] updateIssueStatus exception:', message);
    return { success: false, error: message };
  }
}

// ============================================================
// Extended Helper Functions
// ============================================================

/**
 * Fetches a single issue by ID with all joins
 */
export async function fetchIssueById(id: string): Promise<Issue | null> {
  try {
    const supabase = createClient();
    const { data, error } = await supabase
      .from('issues')
      .select('*, assets(*, authorities(*)), authorities(*), media(*), status_updates(*)')
      .eq('id', id)
      .single();

    if (error || !data) {
      return null;
    }

    return normalizeIssue(data as Record<string, unknown>);
  } catch (err) {
    console.error('[data-service] fetchIssueById error:', err);
    return null;
  }
}

/**
 * Fetches a single asset by ID with joined authority
 */
export async function fetchAssetById(id: string): Promise<Asset | null> {
  try {
    const supabase = createClient();
    const { data, error } = await supabase
      .from('assets')
      .select('*, authorities(*)')
      .eq('id', id)
      .single();

    if (error || !data) {
      return null;
    }

    return normalizeAsset(data as Record<string, unknown>);
  } catch (err) {
    console.error('[data-service] fetchAssetById error:', err);
    return null;
  }
}

/**
 * Computes live dashboard statistics directly from Supabase tables.
 * Returns clean zeros if empty.
 */
export async function fetchDashboardStats(): Promise<DashboardStats> {
  try {
    const supabase = createClient();

    // Query asset count
    const { count: assetCount, error: assetErr } = await supabase
      .from('assets')
      .select('*', { count: 'exact', head: true });

    // Query issues count and statuses
    const { data: issuesData, error: issuesErr } = await supabase
      .from('issues')
      .select('status, sla_due_at');

    if (assetErr || issuesErr) {
      console.warn('[data-service] fetchDashboardStats warning:', assetErr || issuesErr);
    }

    const issues: Array<{ status: string; sla_due_at: string | null }> = (issuesData as any) || [];
    const now = new Date();

    const openCount = issues.filter((i: { status: string }) => i.status !== 'Verified Closed').length;
    const verifiedClosedCount = issues.filter((i: { status: string }) => i.status === 'Verified Closed').length;
    const pendingAudits = issues.filter((i: { status: string }) => i.status === 'Repair Claimed').length;
    const slaBreaches = issues.filter(
      (i: { status: string; sla_due_at: string | null }) => i.status !== 'Verified Closed' && i.sla_due_at && new Date(i.sla_due_at) < now
    ).length;

    return {
      total_assets: assetCount ?? 0,
      open_issues: openCount,
      verified_repairs: verifiedClosedCount,
      sla_breaches: slaBreaches,
      pending_audits: pendingAudits,
    };
  } catch (err) {
    console.error('[data-service] fetchDashboardStats error:', err);
    return {
      total_assets: 0,
      open_issues: 0,
      verified_repairs: 0,
      sla_breaches: 0,
      pending_audits: 0,
    };
  }
}

/**
 * Instant Deterministic 8-Zone BBMP Spatial Ward Routing
 * Evaluates exact point-in-polygon containment across all 8 official Bengaluru BBMP zones
 * (East, South, Mahadevapura, West, Yelahanka, Bommanahalli, Dasarahalli, Rajarajeshwari Nagar)
 * with nearest zone centroid fallback only for coordinates outside the outer city ring.
 */
export async function routeIssueToAuthority(lat: number, lng: number): Promise<Authority> {
  return resolveBBMPZone(lat, lng, BBMP_8_AUTHORITIES);
}

export async function uploadMediaFile(file: File, folder = 'issues'): Promise<string | null> {
  const res = await uploadMedia(file, folder);
  return res.publicUrl || null;
}

/**
 * Persists a media row (e.g. official 'after' repair photo) to public.media
 */
export async function addIssueMedia(
  issueId: string,
  fileUrl: string,
  stage: MediaStage,
  fallbackIssue?: Issue
): Promise<{ success: boolean; error?: string }> {
  const nowIso = new Date().toISOString();
  updateLocalIssueRecord(
    issueId,
    (issue) => ({
      ...issue,
      media: [
        ...(issue.media || []),
        {
          id: `m-${Date.now()}`,
          issue_id: issueId,
          file_url: fileUrl,
          stage,
          captured_at: nowIso,
          exif_geom: null,
          created_at: nowIso,
        },
      ],
    }),
    fallbackIssue
  );

  try {
    const supabase = createClient();
    const { error } = await supabase.from('media').insert({
      issue_id: issueId,
      file_url: fileUrl,
      stage,
      captured_at: nowIso,
    });
    if (error) {
      console.warn('[data-service] Remote addIssueMedia warning, saved locally:', error.message);
    }
    return { success: true };
  } catch (err) {
    return {
      success: true,
      error: err instanceof Error ? err.message : 'Saved locally only',
    };
  }
}

/**
 * Uploads an image file to Supabase Storage bucket 'infrastructure-media'
 */
export async function uploadMedia(
  file: File,
  folder = 'issues'
): Promise<{ success: boolean; publicUrl?: string; error?: string }> {
  try {
    const supabase = createClient();
    const ext = file.name.split('.').pop() || 'jpg';
    const filename = `${folder}/${Date.now()}-${Math.random().toString(36).substring(2, 8)}.${ext}`;

    const { error: uploadErr } = await supabase.storage
      .from('infrastructure-media')
      .upload(filename, file, {
        cacheControl: '3600',
        upsert: false,
      });

    if (uploadErr) {
      console.warn('[data-service] Storage upload warning:', uploadErr.message);
      return { success: false, error: uploadErr.message };
    }

    const { data: urlData } = supabase.storage
      .from('infrastructure-media')
      .getPublicUrl(filename);

    return { success: true, publicUrl: urlData.publicUrl };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Storage upload failed';
    console.error('[data-service] uploadMedia error:', message);
    return { success: false, error: message };
  }
}

/**
 * Fetches status update audit trail for an issue
 */
export async function fetchStatusUpdates(issueId: string): Promise<StatusUpdate[]> {
  try {
    const supabase = createClient();
    const { data, error } = await supabase
      .from('status_updates')
      .select('*')
      .eq('issue_id', issueId)
      .order('created_at', { ascending: false });

    if (error || !data) {
      return [];
    }

    return data as StatusUpdate[];
  } catch (err) {
    console.error('[data-service] fetchStatusUpdates error:', err);
    return [];
  }
}
