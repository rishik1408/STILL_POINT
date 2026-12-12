import { describe, it, expect, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  applyRealtimeIssueEvent,
  computeStatsFromIssues,
  subscribeToIssuesRealtime,
} from '@/lib/realtime-issues';
import { MOCK_ASSETS, MOCK_ISSUES } from '@/lib/mock-data';
import { BBMP_8_AUTHORITIES } from '@/lib/bbmp-zones';

describe('Officials Portal Realtime Issue Synchronisation', () => {
  it('prepends newly INSERTed citizen issues, resolves BBMP zone from geom, and updates KPI stats', () => {
    const initial = [...MOCK_ISSUES];
    const initialStats = computeStatsFromIssues(initial, MOCK_ASSETS.length);

    const { nextIssues, affectedIssue } = applyRealtimeIssueEvent(
      initial,
      {
        eventType: 'INSERT',
        new: {
          id: 'live-mobile-issue-001',
          category: 'Pothole',
          severity: 4,
          status: 'Reported',
          geom: 'POINT(77.4820 12.9077)', // Kengeri -> Rajarajeshwari Nagar
          sla_due_at: new Date(Date.now() + 14 * 86400000).toISOString(),
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        },
      },
      { assets: MOCK_ASSETS, authorities: BBMP_8_AUTHORITIES }
    );

    expect(nextIssues).toHaveLength(initial.length + 1);
    expect(nextIssues[0].id).toBe('live-mobile-issue-001');
    expect(affectedIssue?.authority?.ward_name).toContain('Rajarajeshwari Nagar');
    expect(affectedIssue?.lat).toBeCloseTo(12.9077, 4);
    expect(affectedIssue?.lng).toBeCloseTo(77.482, 4);

    const updatedStats = computeStatsFromIssues(nextIssues, MOCK_ASSETS.length);
    expect(updatedStats.open_issues).toBe(initialStats.open_issues + 1);
  });

  it('updates status on UPDATE events without losing joined media and recalculates closed repairs', () => {
    const target = MOCK_ISSUES[0];
    const initialStats = computeStatsFromIssues(MOCK_ISSUES, MOCK_ASSETS.length);

    const { nextIssues } = applyRealtimeIssueEvent(
      MOCK_ISSUES,
      {
        eventType: 'UPDATE',
        new: {
          id: target.id,
          status: 'Verified Closed',
          updated_at: new Date().toISOString(),
        },
      },
      { assets: MOCK_ASSETS, authorities: BBMP_8_AUTHORITIES }
    );

    const updated = nextIssues.find((i) => i.id === target.id)!;
    expect(updated.status).toBe('Verified Closed');
    expect(updated.media?.length).toBe(target.media?.length);

    const updatedStats = computeStatsFromIssues(nextIssues, MOCK_ASSETS.length);
    expect(updatedStats.verified_repairs).toBe(initialStats.verified_repairs + 1);
    expect(updatedStats.open_issues).toBe(initialStats.open_issues - 1);
  });

  it('removes tickets cleanly on DELETE events', () => {
    const targetId = MOCK_ISSUES[1].id;
    const { nextIssues, removedId } = applyRealtimeIssueEvent(MOCK_ISSUES, {
      eventType: 'DELETE',
      old: { id: targetId },
    });

    expect(removedId).toBe(targetId);
    expect(nextIssues.some((i) => i.id === targetId)).toBe(false);
    expect(nextIssues).toHaveLength(MOCK_ISSUES.length - 1);
  });

  it('subscribes to Supabase postgres_changes on issues, status_updates, and media and triggers enrichment + teardown', async () => {
    const callbacksByTable: Record<string, (payload: unknown) => void> = {};
    let onStatus: ((status: string) => void) | undefined;

    const mockChannel = {
      on: vi.fn(
        (
          _event: string,
          filter: { table?: string },
          cb: (payload: unknown) => void
        ) => {
          if (filter?.table) {
            callbacksByTable[filter.table] = cb;
          }
          return mockChannel;
        }
      ),
      subscribe: vi.fn((cb: (status: string) => void) => {
        onStatus = cb;
        cb('SUBSCRIBED');
        return mockChannel;
      }),
    };

    const mockSupabase = {
      channel: vi.fn(() => mockChannel),
      removeChannel: vi.fn(),
    } as unknown as SupabaseClient;

    const onPayload = vi.fn();
    const onEnrichedIssue = vi.fn();
    const onChildRecordInsert = vi.fn();
    const onStatusChange = vi.fn();
    const fetchFullIssue = vi.fn().mockResolvedValue(MOCK_ISSUES[0]);

    const unsubscribe = subscribeToIssuesRealtime({
      channelName: 'test-official-channel',
      supabaseClient: mockSupabase,
      onPayload,
      onEnrichedIssue,
      onChildRecordInsert,
      onStatusChange,
      fetchFullIssue,
    });

    expect(mockSupabase.channel).toHaveBeenCalledWith('test-official-channel');
    expect(mockChannel.on).toHaveBeenCalledWith(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'issues' },
      expect.any(Function)
    );
    expect(mockChannel.on).toHaveBeenCalledWith(
      'postgres_changes',
      { event: 'INSERT', schema: 'public', table: 'status_updates' },
      expect.any(Function)
    );
    expect(mockChannel.on).toHaveBeenCalledWith(
      'postgres_changes',
      { event: 'INSERT', schema: 'public', table: 'media' },
      expect.any(Function)
    );
    expect(onStatusChange).toHaveBeenCalledWith('SUBSCRIBED');
    expect(onStatus).toBeTruthy();

    // Simulate incoming Realtime INSERT from mobile citizen app
    callbacksByTable.issues?.({
      eventType: 'INSERT',
      new: { id: MOCK_ISSUES[0].id, category: 'Pothole', severity: 4, status: 'Reported' },
      old: null,
    });

    expect(onPayload).toHaveBeenCalledTimes(1);
    await Promise.resolve();
    expect(fetchFullIssue).toHaveBeenCalledWith(MOCK_ISSUES[0].id);
    expect(onEnrichedIssue).toHaveBeenCalledWith(MOCK_ISSUES[0]);

    // Simulate citizen proximity verification INSERT into status_updates and media
    callbacksByTable.status_updates?.({
      eventType: 'INSERT',
      new: { id: 'su-1', issue_id: MOCK_ISSUES[0].id, new_status: 'Repair Claimed' },
    });
    callbacksByTable.media?.({
      eventType: 'INSERT',
      new: { id: 'm-1', issue_id: MOCK_ISSUES[0].id, stage: 'after' },
    });

    await Promise.resolve();
    expect(onChildRecordInsert).toHaveBeenCalledWith({
      table: 'status_updates',
      issueId: MOCK_ISSUES[0].id,
    });
    expect(onChildRecordInsert).toHaveBeenCalledWith({
      table: 'media',
      issueId: MOCK_ISSUES[0].id,
    });
    expect(onPayload).toHaveBeenCalledTimes(1); // No duplicate issues INSERT
    expect(fetchFullIssue).toHaveBeenCalledTimes(3);
    expect(onEnrichedIssue).toHaveBeenCalledTimes(3);

    unsubscribe();
    expect(mockSupabase.removeChannel).toHaveBeenCalledWith(mockChannel);
  });
});
