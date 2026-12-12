// ============================================================
// STILL POINT Supabase Realtime Synchronization Service
// Subscribes Officials Portal (Dashboard, Map, Registry) and
// Citizen views to live postgres_changes (INSERT, UPDATE, DELETE)
// on public.issues so mobile + web reports appear immediately.
// ============================================================

import type { RealtimeChannel, SupabaseClient } from '@supabase/supabase-js';
import { createClient } from '@/lib/supabase-client';
import {
  extractCoordinates,
  fetchIssueById,
  findNearestAsset,
} from '@/lib/data-service';
import { BBMP_8_AUTHORITIES, resolveBBMPZone } from '@/lib/bbmp-zones';
import { MOCK_ASSETS } from '@/lib/mock-data';
import {
  AIReportResult,
  Asset,
  Authority,
  DashboardStats,
  DefectCategory,
  Issue,
  IssueStatus,
} from '@/types';

export type RealtimeEventType = 'INSERT' | 'UPDATE' | 'DELETE';

export type RealtimeConnectionStatus =
  | 'CONNECTING'
  | 'SUBSCRIBED'
  | 'CHANNEL_ERROR'
  | 'TIMED_OUT'
  | 'CLOSED';

export interface RealtimeIssuePayload {
  eventType: RealtimeEventType;
  new?: Record<string, unknown> | null;
  old?: Record<string, unknown> | null;
}

/**
 * Hydrates a raw Realtime postgres_changes row from public.issues into a UI-ready Issue object,
 * resolving coordinates, nearest asset, and official BBMP 8-zone authority cleanly.
 */
export function hydrateRealtimeIssueRow(
  row: Record<string, unknown>,
  options?: {
    assets?: Asset[];
    authorities?: Authority[];
    existingIssue?: Issue;
  }
): Issue {
  const assetsPool = options?.assets && options.assets.length > 0 ? options.assets : MOCK_ASSETS;
  const authPool =
    options?.authorities && options.authorities.length >= 8
      ? options.authorities
      : BBMP_8_AUTHORITIES;

  const existing = options?.existingIssue;
  const coords =
    extractCoordinates(row.geom) ||
    (typeof row.lat === 'number' && typeof row.lng === 'number'
      ? { lat: row.lat, lng: row.lng }
      : existing?.lat !== undefined && existing?.lng !== undefined
        ? { lat: existing.lat, lng: existing.lng }
        : null);

  const assetId = (row.asset_id as string | null | undefined) ?? existing?.asset_id ?? null;
  const asset =
    (assetId ? assetsPool.find((a) => a.id === assetId) : undefined) ||
    existing?.asset ||
    (coords ? findNearestAsset(coords.lat, coords.lng) : assetsPool[0]);

  const authorityId =
    (row.authority_id as string | null | undefined) ?? existing?.authority_id ?? null;
  const authority =
    (authorityId ? authPool.find((a) => a.id === authorityId) : undefined) ||
    (coords ? resolveBBMPZone(coords.lat, coords.lng, authPool) : undefined) ||
    existing?.authority ||
    asset?.authority ||
    BBMP_8_AUTHORITIES[0];

  const lat = coords?.lat ?? asset?.lat ?? 12.9716;
  const lng = coords?.lng ?? asset?.lng ?? 77.5946;

  return {
    id: String(row.id ?? existing?.id ?? ''),
    asset_id: assetId || asset?.id || null,
    reported_by: (row.reported_by as string | null) ?? existing?.reported_by ?? null,
    authority_id: authorityId || authority.id,
    category: ((row.category as DefectCategory) || existing?.category || 'Pothole'),
    severity: Number(row.severity ?? existing?.severity ?? 2),
    status: ((row.status as IssueStatus) || existing?.status || 'Reported'),
    ai_raw_json: (row.ai_raw_json as AIReportResult | null) ?? existing?.ai_raw_json ?? null,
    human_final_json:
      (row.human_final_json as AIReportResult | null) ?? existing?.human_final_json ?? null,
    sla_due_at: (row.sla_due_at as string | null) ?? existing?.sla_due_at ?? null,
    escalation_count: Number(row.escalation_count ?? existing?.escalation_count ?? 0),
    created_at: String(row.created_at ?? existing?.created_at ?? new Date().toISOString()),
    updated_at: String(row.updated_at ?? new Date().toISOString()),
    geom: row.geom ?? existing?.geom,
    lat,
    lng,
    asset,
    authority,
    media: existing?.media ?? [],
    status_updates: existing?.status_updates ?? [],
  };
}

/**
 * Pure state reducer applying a Supabase Realtime INSERT / UPDATE / DELETE payload
 * onto the Officials Portal issues list (deduplicated and sorted newest-first on insert).
 */
export function applyRealtimeIssueEvent(
  currentIssues: Issue[],
  payload: RealtimeIssuePayload,
  options?: {
    assets?: Asset[];
    authorities?: Authority[];
  }
): { nextIssues: Issue[]; affectedIssue?: Issue; removedId?: string } {
  const { eventType } = payload;

  if (eventType === 'DELETE') {
    const oldId = payload.old?.id ? String(payload.old.id) : '';
    if (!oldId) return { nextIssues: currentIssues };
    return {
      nextIssues: currentIssues.filter((item) => item.id !== oldId),
      removedId: oldId,
    };
  }

  const rawNew = payload.new;
  if (!rawNew || !rawNew.id) {
    return { nextIssues: currentIssues };
  }

  const targetId = String(rawNew.id);
  const existing = currentIssues.find((item) => item.id === targetId);
  const hydrated = hydrateRealtimeIssueRow(rawNew, {
    assets: options?.assets,
    authorities: options?.authorities,
    existingIssue: existing,
  });

  if (eventType === 'INSERT') {
    const withoutDup = currentIssues.filter((item) => item.id !== targetId);
    return {
      nextIssues: [hydrated, ...withoutDup],
      affectedIssue: hydrated,
    };
  }

  if (eventType === 'UPDATE') {
    if (!existing) {
      return {
        nextIssues: [hydrated, ...currentIssues],
        affectedIssue: hydrated,
      };
    }
    return {
      nextIssues: currentIssues.map((item) => (item.id === targetId ? hydrated : item)),
      affectedIssue: hydrated,
    };
  }

  return { nextIssues: currentIssues };
}

/**
 * Computes live DashboardStats directly from the current issues array and asset count
 * so KPI cards update instantly on Realtime events.
 */
export function computeStatsFromIssues(
  issues: Issue[],
  totalAssets: number
): DashboardStats {
  const now = Date.now();
  const open_issues = issues.filter((i) => i.status !== 'Verified Closed').length;
  const verified_repairs = issues.filter((i) => i.status === 'Verified Closed').length;
  const pending_audits = issues.filter((i) => i.status === 'Repair Claimed').length;
  const sla_breaches = issues.filter(
    (i) =>
      i.status !== 'Verified Closed' &&
      i.sla_due_at &&
      new Date(i.sla_due_at).getTime() < now
  ).length;

  return {
    total_assets: totalAssets,
    open_issues,
    verified_repairs,
    sla_breaches,
    pending_audits,
  };
}

export interface SubscribeIssuesRealtimeOptions {
  channelName: string;
  supabaseClient?: SupabaseClient;
  onPayload: (payload: RealtimeIssuePayload) => void;
  onEnrichedIssue?: (issue: Issue) => void;
  onChildRecordInsert?: (info: {
    table: 'status_updates' | 'media';
    issueId: string;
  }) => void;
  onStatusChange?: (status: RealtimeConnectionStatus) => void;
  fetchFullIssue?: (id: string) => Promise<Issue | null>;
}

/**
 * Subscribes to Supabase Realtime postgres_changes (INSERT, UPDATE, DELETE) on public.issues,
 * plus INSERT events on public.status_updates and public.media so citizen verification
 * updates refresh existing issue timelines in real time.
 */
export function subscribeToIssuesRealtime(
  options: SubscribeIssuesRealtimeOptions
): () => void {
  const client = options.supabaseClient ?? createClient();
  const enrichIssue = options.fetchFullIssue ?? fetchIssueById;
  let active = true;

  const refreshIssueById = (issueId: string) => {
    if (!issueId || !options.onEnrichedIssue) return;
    enrichIssue(issueId)
      .then((fullIssue) => {
        if (active && fullIssue) {
          options.onEnrichedIssue?.(fullIssue);
        }
      })
      .catch(() => {
        // Keep current state if enrichment fails
      });
  };

  const handleChildInsert = (
    table: 'status_updates' | 'media',
    rawPayload: unknown
  ) => {
    if (!active) return;
    const p = rawPayload as { new?: Record<string, unknown> | null };
    const issueId = p?.new?.issue_id ? String(p.new.issue_id) : '';
    if (!issueId) return;
    options.onChildRecordInsert?.({ table, issueId });
    refreshIssueById(issueId);
  };

  options.onStatusChange?.('CONNECTING');

  const channel: RealtimeChannel = client
    .channel(options.channelName)
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'issues',
      },
      (rawPayload: unknown) => {
        if (!active) return;
        const p = rawPayload as RealtimeIssuePayload;
        const normalizedPayload: RealtimeIssuePayload = {
          eventType: p.eventType,
          new: p.new ?? null,
          old: p.old ?? null,
        };

        options.onPayload(normalizedPayload);

        // Fetch joined media, asset, and authority rows asynchronously after INSERT/UPDATE
        if (
          (normalizedPayload.eventType === 'INSERT' ||
            normalizedPayload.eventType === 'UPDATE') &&
          normalizedPayload.new?.id
        ) {
          refreshIssueById(String(normalizedPayload.new.id));
        }
      }
    )
    .on(
      'postgres_changes',
      {
        event: 'INSERT',
        schema: 'public',
        table: 'status_updates',
      },
      (rawPayload: unknown) => handleChildInsert('status_updates', rawPayload)
    )
    .on(
      'postgres_changes',
      {
        event: 'INSERT',
        schema: 'public',
        table: 'media',
      },
      (rawPayload: unknown) => handleChildInsert('media', rawPayload)
    )
    .subscribe((status: string) => {
      if (!active) return;
      if (status === 'SUBSCRIBED') {
        options.onStatusChange?.('SUBSCRIBED');
      } else if (status === 'CHANNEL_ERROR') {
        options.onStatusChange?.('CHANNEL_ERROR');
      } else if (status === 'TIMED_OUT') {
        options.onStatusChange?.('TIMED_OUT');
      } else if (status === 'CLOSED') {
        options.onStatusChange?.('CLOSED');
      }
    });

  return () => {
    active = false;
    try {
      client.removeChannel(channel);
    } catch {
      // ignore teardown errors
    }
  };
}
