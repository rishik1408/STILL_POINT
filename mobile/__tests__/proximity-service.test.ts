// ============================================================
// Jest Unit Tests: 100m Proximity Alerts & Pre-Existing Issue Updates
// Verifies:
//   1. Haversine 100m filtering + strict exclusion of user's own defects
//   2. 24-hour SQLite cooldown enforcement in ProximityCooldownStore
//   3. Direct & offline verification updates write strictly to media +
//      status_updates without inserting duplicate rows into public.issues
// ============================================================

jest.mock('expo-constants', () => ({
  __esModule: true,
  default: {
    executionEnvironment: 'storeClient',
    appOwnership: 'expo',
  },
}));

jest.mock('expo-notifications', () => ({
  __esModule: true,
  AndroidImportance: { HIGH: 4 },
  setNotificationHandler: jest.fn(),
  setNotificationChannelAsync: jest.fn(),
  getPermissionsAsync: jest.fn(async () => ({ status: 'granted' })),
  requestPermissionsAsync: jest.fn(async () => ({ status: 'granted' })),
  scheduleNotificationAsync: jest.fn(async () => 'notif-id-1'),
  addNotificationResponseReceivedListener: jest.fn(() => ({ remove: jest.fn() })),
  getLastNotificationResponseAsync: jest.fn(async () => null),
}));

jest.mock('expo-task-manager', () => ({
  __esModule: true,
  defineTask: jest.fn(),
  isAvailableAsync: jest.fn(async () => false),
}));

jest.mock('expo-location', () => ({
  __esModule: true,
  Accuracy: { Balanced: 3 },
  GeofencingEventType: { Enter: 1, Exit: 2 },
  requestForegroundPermissionsAsync: jest.fn(async () => ({ status: 'granted' })),
  getBackgroundPermissionsAsync: jest.fn(async () => ({ status: 'denied', canAskAgain: false })),
  requestBackgroundPermissionsAsync: jest.fn(async () => ({ status: 'denied' })),
  getCurrentPositionAsync: jest.fn(),
  watchPositionAsync: jest.fn(async () => ({ remove: jest.fn() })),
  startGeofencingAsync: jest.fn(),
}));

jest.mock('expo-sqlite', () => ({
  __esModule: true,
  openDatabaseAsync: jest.fn(),
}));

import {
  submitExistingIssueVerificationUpdate,
  type VerificationSupabaseLike,
} from '@/lib/data-service';
import {
  OfflineFileStore,
  OfflineQueueService,
  type SQLiteDatabaseLike,
} from '@/lib/offline-queue';
import { processOfflineIssueUpdate } from '@/lib/offline-sync-processor';
import {
  calculateHaversineMeters,
  checkProximityAndNotify,
  findEligibleNearbyIssues,
  PROXIMITY_COOLDOWN_MS,
  ProximityCooldownStore,
  ProximityStateTracker,
} from '@/lib/proximity-service';
import { evaluateSubmissionLock } from '@/lib/submission-guard';
import { Issue } from '@/types';

function makeIssue(overrides: Partial<Issue>): Issue {
  return {
    id: 'issue-default',
    asset_id: 'asset-1',
    reported_by: 'other-user-999',
    authority_id: 'auth-east',
    category: 'Pothole',
    severity: 3,
    status: 'Reported',
    ai_raw_json: null,
    human_final_json: null,
    sla_due_at: new Date(Date.now() + 7 * 86400000).toISOString(),
    escalation_count: 0,
    created_at: '2026-12-10T10:00:00.000Z',
    updated_at: '2026-12-10T10:00:00.000Z',
    lat: 12.9784,
    lng: 77.6408,
    ...overrides,
  };
}

function createProximityAndUpdateMockDb(): SQLiteDatabaseLike {
  let seq = 0;
  const cooldowns = new Map<string, number>();
  const updates: Array<{
    id: number;
    issue_id: string;
    current_status: string;
    assessment: string;
    comment: string;
    ai_override: number;
    photo_uri: string;
    lat: number | null;
    lng: number | null;
    timestamp: string;
    synced: number;
    sync_status: string;
    last_error: string | null;
    created_at: string;
  }> = [];

  return {
    async execAsync() {
      // Schema creation no-op
    },
    async runAsync(source: string, ...params: unknown[]) {
      const sql = source.trim().toUpperCase();

      if (sql.startsWith('INSERT OR REPLACE INTO PROXIMITY_NOTIFICATIONS')) {
        const [issueId, notifiedAt] = params;
        cooldowns.set(String(issueId), Number(notifiedAt));
        return { lastInsertRowId: 1, changes: 1 };
      }

      if (sql.startsWith('DELETE FROM PROXIMITY_NOTIFICATIONS')) {
        const cutoff = Number(params[0]);
        let removed = 0;
        for (const [k, ts] of cooldowns.entries()) {
          if (ts < cutoff) {
            cooldowns.delete(k);
            removed += 1;
          }
        }
        return { lastInsertRowId: 0, changes: removed };
      }

      if (sql.startsWith('INSERT INTO OFFLINE_ISSUE_UPDATES')) {
        seq += 1;
        const [
          issue_id,
          current_status,
          assessment,
          comment,
          ai_override,
          photo_uri,
          lat,
          lng,
          timestamp,
          created_at,
        ] = params;
        updates.push({
          id: seq,
          issue_id: String(issue_id),
          current_status: String(current_status),
          assessment: String(assessment),
          comment: String(comment),
          ai_override: Number(ai_override),
          photo_uri: String(photo_uri),
          lat: lat as number | null,
          lng: lng as number | null,
          timestamp: String(timestamp),
          synced: 0,
          sync_status: 'pending',
          last_error: null,
          created_at: String(created_at),
        });
        return { lastInsertRowId: seq, changes: 1 };
      }

      if (sql.includes('UPDATE OFFLINE_ISSUE_UPDATES') && sql.includes("'SYNCING'")) {
        const target = updates.find((r) => r.id === Number(params[0]));
        if (target) {
          target.sync_status = 'syncing';
          target.last_error = null;
          return { lastInsertRowId: target.id, changes: 1 };
        }
        return { lastInsertRowId: 0, changes: 0 };
      }

      if (sql.includes('UPDATE OFFLINE_ISSUE_UPDATES') && sql.includes("'SYNCED'")) {
        const target = updates.find((r) => r.id === Number(params[0]));
        if (target) {
          target.synced = 1;
          target.sync_status = 'synced';
          target.last_error = null;
          return { lastInsertRowId: target.id, changes: 1 };
        }
        return { lastInsertRowId: 0, changes: 0 };
      }

      if (sql.includes('UPDATE OFFLINE_ISSUE_UPDATES') && sql.includes("'FAILED'")) {
        const [err, idRaw] = params;
        const target = updates.find((r) => r.id === Number(idRaw));
        if (target) {
          target.synced = 0;
          target.sync_status = 'failed';
          target.last_error = String(err);
          return { lastInsertRowId: target.id, changes: 1 };
        }
        return { lastInsertRowId: 0, changes: 0 };
      }

      throw new Error(`Unhandled SQL in proximity test stub: ${source}`);
    },
    async getFirstAsync<T>(source: string, ...params: unknown[]): Promise<T | null> {
      const sql = source.trim().toUpperCase();
      if (sql.includes('FROM PROXIMITY_NOTIFICATIONS')) {
        const issueId = String(params[0]);
        if (!cooldowns.has(issueId)) return null;
        return {
          issue_id: issueId,
          notified_at: cooldowns.get(issueId),
        } as unknown as T;
      }
      if (sql.includes('FROM OFFLINE_ISSUE_UPDATES')) {
        return (updates.find((r) => r.id === Number(params[0])) as unknown as T) || null;
      }
      return null;
    },
    async getAllAsync<T>(source: string): Promise<T[]> {
      if (source.toUpperCase().includes('FROM OFFLINE_ISSUE_UPDATES')) {
        return updates.filter((r) => r.synced === 0) as unknown as T[];
      }
      return [];
    },
  };
}

function createMockFileStore(): OfflineFileStore {
  return {
    async persistPhoto(sourceUri: string) {
      return sourceUri.replace('file:///cache/', 'file:///documents/offline-drafts/');
    },
    async removePhoto() {},
  };
}

describe('100m Proximity Alerts & Pre-Existing Defect Updates', () => {
  const userLat = 12.9784;
  const userLng = 77.6408;

  it('filters defects within 100m via Haversine and strictly excludes defects reported by the signed-in user', () => {
    expect(calculateHaversineMeters(userLat, userLng, userLat, userLng)).toBe(0);

    // ~55m north of user
    const nearbyOther = makeIssue({
      id: 'issue-nearby-other',
      reported_by: 'citizen-abc',
      lat: 12.9789,
      lng: 77.6408,
      status: 'In Progress',
    });

    // ~10m north of user, but reported by signed-in user -> MUST be excluded
    const selfReported = makeIssue({
      id: 'issue-self-owned',
      reported_by: 'CURRENT-USER-123',
      lat: 12.97849,
      lng: 77.6408,
      status: 'Reported',
    });

    // ~180m north of user -> outside 100m radius
    const farOther = makeIssue({
      id: 'issue-far',
      reported_by: 'citizen-xyz',
      lat: 12.98005,
      lng: 77.6408,
      status: 'Reported',
    });

    // ~30m north, but Verified Closed -> excluded
    const closedNearby = makeIssue({
      id: 'issue-closed',
      reported_by: 'citizen-xyz',
      lat: 12.97867,
      lng: 77.6408,
      status: 'Verified Closed',
    });

    const farDistance = calculateHaversineMeters(
      userLat,
      userLng,
      farOther.lat!,
      farOther.lng!
    );
    expect(farDistance).toBeGreaterThan(150);

    const matches = findEligibleNearbyIssues(
      userLat,
      userLng,
      [farOther, selfReported, closedNearby, nearbyOther],
      'current-user-123'
    );

    expect(matches).toHaveLength(1);
    expect(matches[0].issue.id).toBe('issue-nearby-other');
    expect(matches[0].distanceMeters).toBeGreaterThan(45);
    expect(matches[0].distanceMeters).toBeLessThan(70);
  });

  it('enforces a 24-hour SQLite cooldown per defect to suppress duplicate proximity alerts', async () => {
    const db = createProximityAndUpdateMockDb();
    const cooldownStore = new ProximityCooldownStore({
      openDb: async () => db,
      cooldownMs: PROXIMITY_COOLDOWN_MS,
    });

    const targetIssue = makeIssue({
      id: 'issue-cooldown-test',
      reported_by: 'citizen-other',
      lat: 12.97885, // ~50m away
      lng: 77.6408,
    });

    const scheduleSpy = jest.fn(async () => 'notif-1');
    const t0 = 1_760_000_000_000;

    // 1. First pass fires immediately with issueId data payload
    const first = await checkProximityAndNotify({
      userLat,
      userLng,
      issues: [targetIssue],
      currentUserId: 'citizen-me',
      nowMs: t0,
      cooldownStore,
      scheduleNotification: scheduleSpy,
    });

    expect(first).toHaveLength(1);
    expect(scheduleSpy).toHaveBeenCalledTimes(1);
    expect(scheduleSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        content: expect.objectContaining({
          body: expect.stringContaining('Tap to submit a photo update'.toLowerCase()),
          data: expect.objectContaining({
            issueId: 'issue-cooldown-test',
          }),
        }),
      })
    );

    // 2. Within 23 hours -> suppressed
    const suppressed = await checkProximityAndNotify({
      userLat,
      userLng,
      issues: [targetIssue],
      currentUserId: 'citizen-me',
      nowMs: t0 + 23 * 60 * 60 * 1000,
      cooldownStore,
      scheduleNotification: scheduleSpy,
    });
    expect(suppressed).toHaveLength(0);
    expect(scheduleSpy).toHaveBeenCalledTimes(1);

    // 3. After 24 hours + 1s -> notified again
    const renotified = await checkProximityAndNotify({
      userLat,
      userLng,
      issues: [targetIssue],
      currentUserId: 'citizen-me',
      nowMs: t0 + PROXIMITY_COOLDOWN_MS + 1000,
      cooldownStore,
      scheduleNotification: scheduleSpy,
    });
    expect(renotified).toHaveLength(1);
    expect(scheduleSpy).toHaveBeenCalledTimes(2);
  });

  it('submits proximity updates strictly to media and status_updates without inserting into public.issues (online & offline)', async () => {
    const insertedByTable: Record<string, Array<Record<string, unknown>>> = {};
    const fromTablesCalled: string[] = [];

    const mockSupabase: VerificationSupabaseLike = {
      auth: {
        getUser: async () => ({ data: { user: { id: 'verifier-user-1' } } }),
      },
      from(table: string) {
        fromTablesCalled.push(table);
        return {
          async insert(values: Record<string, unknown>) {
            if (!insertedByTable[table]) {
              insertedByTable[table] = [];
            }
            insertedByTable[table].push(values);
            return { error: null };
          },
        };
      },
    };

    const uploadSpy = jest.fn(async (uri: string) => ({
      success: true,
      publicUrl: `https://storage.example/infrastructure-media/${uri.split('/').pop()}`,
    }));

    // 1. Direct online submission
    const onlineResult = await submitExistingIssueVerificationUpdate(
      {
        issueId: 'existing-issue-42',
        currentStatus: 'In Progress',
        assessment: 'Repaired',
        comment: 'Asphalt resurfaced cleanly',
        photoUri: 'file:///cache/repaired-after.jpg',
        lat: 12.9784,
        lng: 77.6408,
      },
      {
        supabaseClient: mockSupabase,
        uploadMedia: uploadSpy,
      }
    );

    expect(onlineResult.success).toBe(true);
    expect(onlineResult.newStatus).toBe('Repair Claimed');
    expect(fromTablesCalled).not.toContain('issues');
    expect(insertedByTable.issues).toBeUndefined();
    expect(insertedByTable.media).toHaveLength(1);
    expect(insertedByTable.media[0]).toMatchObject({
      issue_id: 'existing-issue-42',
      stage: 'after',
      file_url: 'https://storage.example/infrastructure-media/repaired-after.jpg',
    });
    expect(insertedByTable.status_updates).toHaveLength(1);
    expect(insertedByTable.status_updates[0]).toMatchObject({
      issue_id: 'existing-issue-42',
      prev_status: 'In Progress',
      new_status: 'Repair Claimed',
      updated_by: 'verifier-user-1',
    });

    // 2. Offline queue enqueue + reconnect sync
    const db = createProximityAndUpdateMockDb();
    const queue = new OfflineQueueService({
      openDb: async () => db,
      fileStore: createMockFileStore(),
    });

    const queued = await queue.enqueueIssueUpdate({
      issueId: 'existing-issue-99',
      currentStatus: 'Reported',
      assessment: 'Work in progress',
      comment: 'Barricades erected around slab',
      photoUri: 'file:///cache/wip-site.jpg',
      lat: 12.9716,
      lng: 77.5946,
    });

    expect(queued.syncStatus).toBe('pending');
    expect(queued.photoUri).toBe('file:///documents/offline-drafts/wip-site.jpg');

    const batchSummary = await queue.syncPendingIssueUpdates(async (record) => {
      await processOfflineIssueUpdate(record, {
        submitUpdate: (input) =>
          submitExistingIssueVerificationUpdate(input, {
            supabaseClient: mockSupabase,
            uploadMedia: uploadSpy,
          }),
      });
    });

    expect(batchSummary.syncedCount).toBe(1);
    expect(batchSummary.failedCount).toBe(0);
    expect(fromTablesCalled).not.toContain('issues');
    expect(insertedByTable.media).toHaveLength(2);
    expect(insertedByTable.media[1]).toMatchObject({
      issue_id: 'existing-issue-99',
      stage: 'progress',
    });
    expect(insertedByTable.status_updates).toHaveLength(2);
    expect(insertedByTable.status_updates[1]).toMatchObject({
      issue_id: 'existing-issue-99',
      prev_status: 'Reported',
      new_status: 'In Progress',
    });

    const syncedRow = await queue.getIssueUpdateById(queued.id);
    expect(syncedRow?.synced).toBe(true);
    expect(syncedRow?.syncStatus).toBe('synced');
  });

  it('tracks persistent 100m proximity badge state and hides when leaving radius or updating issue', () => {
    const tracker = new ProximityStateTracker();
    const issueNear = makeIssue({
      id: 'issue-badge-near',
      reported_by: 'other-citizen',
      lat: 12.9788,
      lng: 77.6408,
    });

    // Inside 100m radius (~44m away)
    tracker.updateLocation(
      { lat: userLat, lng: userLng, accuracy: 12 },
      [issueNear],
      'signed-in-user'
    );
    expect(tracker.getState().activeMatch?.issue.id).toBe('issue-badge-near');
    expect(tracker.getState().userCoords).toEqual({
      lat: userLat,
      lng: userLng,
      accuracy: 12,
    });

    // Moves outside 100m radius (~250m north) -> badge clears automatically
    tracker.updateLocation(
      { lat: 12.981, lng: userLng, accuracy: 12 },
      [issueNear],
      'signed-in-user'
    );
    expect(tracker.getState().activeMatch).toBeNull();

    // Moves back inside 100m, then marks issue updated -> stays hidden
    tracker.updateLocation(
      { lat: userLat, lng: userLng, accuracy: 12 },
      [issueNear],
      'signed-in-user'
    );
    expect(tracker.getState().activeMatch?.issue.id).toBe('issue-badge-near');

    tracker.markIssueUpdated('issue-badge-near');
    expect(tracker.getState().activeMatch).toBeNull();
  });

  it('locks submission on AI rejection, unlocks on manual override, and records ai_override flag', async () => {
    const rejectedReport = {
      is_public_infrastructure: false,
      rejection_reason: 'Photo depicts an indoor coffee mug.',
    };

    const lockedState = evaluateSubmissionLock(rejectedReport, false);
    expect(lockedState.isBlockedByAi).toBe(true);
    expect(lockedState.isSubmitDisabled).toBe(true);
    expect(lockedState.warningReason).toContain('indoor coffee mug');

    const unlockedState = evaluateSubmissionLock(rejectedReport, true);
    expect(unlockedState.isBlockedByAi).toBe(true);
    expect(unlockedState.isSubmitDisabled).toBe(false);

    const statusInserts: Array<Record<string, unknown>> = [];
    const mockSupabase: VerificationSupabaseLike = {
      auth: {
        getUser: async () => ({ data: { user: { id: 'citizen-override-1' } } }),
      },
      from(table: string) {
        return {
          async insert(values: Record<string, unknown>) {
            if (table === 'status_updates') {
              statusInserts.push(values);
            }
            return { error: null };
          },
        };
      },
    };

    const res = await submitExistingIssueVerificationUpdate(
      {
        issueId: 'issue-override-check',
        currentStatus: 'Reported',
        assessment: 'Still unresolved',
        comment: 'Confirmed defect at rear pillar',
        aiOverride: true,
        uploadedUrl: 'https://storage.example/infrastructure-media/override.jpg',
        lat: userLat,
        lng: userLng,
      },
      { supabaseClient: mockSupabase }
    );

    expect(res.success).toBe(true);
    expect(statusInserts).toHaveLength(1);
    expect(String(statusInserts[0].notes)).toContain('[ai_override: true]');
  });
});
