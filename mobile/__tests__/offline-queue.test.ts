// ============================================================
// Jest Unit Tests: Offline Queue + Reconnect Reverse-Geocoding & Sync
// Verifies mobile/src/lib/offline-queue.ts, offline-sync-processor.ts,
// and geocoding.ts (Nominatim User-Agent + offline pending sync).
// ============================================================

import {
  ADDRESS_PENDING_LABEL,
  clearGeocodeCache,
  NOMINATIM_USER_AGENT,
  reverseGeocodeNominatim,
} from '@/lib/geocoding';
import {
  OfflineFileStore,
  OfflineQueueService,
  SQLiteDatabaseLike,
} from '@/lib/offline-queue';
import { processOfflineDraft } from '@/lib/offline-sync-processor';
import { BBMP_FALLBACK_AUTHORITIES } from '@/lib/bbmp-fallback';
import { OfflineDraftRecord } from '@/types';

interface MockRow {
  id: number;
  photo_uri: string;
  lat: number | null;
  lng: number | null;
  address: string;
  address_pending: number;
  location_source: string;
  timestamp: string;
  note: string;
  synced: number;
  sync_status: string;
  last_error: string | null;
  created_at: string;
}

function createInMemorySQLite(): SQLiteDatabaseLike & { rows: MockRow[] } {
  let seq = 0;
  const rows: MockRow[] = [];

  return {
    rows,
    async execAsync() {
      // Schema creation / ALTER TABLE no-op
    },
    async runAsync(source: string, ...params: unknown[]) {
      const sql = source.trim().toUpperCase();

      if (sql.startsWith('INSERT INTO OFFLINE_DRAFTS')) {
        seq += 1;
        const [
          photo_uri,
          lat,
          lng,
          address,
          address_pending,
          location_source,
          timestamp,
          note,
          created_at,
        ] = params;
        rows.push({
          id: seq,
          photo_uri: String(photo_uri),
          lat: lat as number | null,
          lng: lng as number | null,
          address: String(address),
          address_pending: Number(address_pending),
          location_source: String(location_source),
          timestamp: String(timestamp),
          note: String(note),
          synced: 0,
          sync_status: 'pending',
          last_error: null,
          created_at: String(created_at),
        });
        return { lastInsertRowId: seq, changes: 1 };
      }

      if (sql.includes('SET ADDRESS = ?, ADDRESS_PENDING = ?')) {
        const [address, pending, idRaw] = params;
        const target = rows.find((r) => r.id === Number(idRaw));
        if (target) {
          target.address = String(address);
          target.address_pending = Number(pending);
          return { lastInsertRowId: target.id, changes: 1 };
        }
        return { lastInsertRowId: 0, changes: 0 };
      }

      if (sql.includes("SET SYNC_STATUS = 'SYNCING'")) {
        const target = rows.find((r) => r.id === Number(params[0]));
        if (target) {
          target.sync_status = 'syncing';
          target.last_error = null;
          return { lastInsertRowId: target.id, changes: 1 };
        }
        return { lastInsertRowId: 0, changes: 0 };
      }

      if (sql.includes("SET SYNCED = 1, SYNC_STATUS = 'SYNCED'")) {
        const target = rows.find((r) => r.id === Number(params[0]));
        if (target) {
          target.synced = 1;
          target.sync_status = 'synced';
          target.last_error = null;
          return { lastInsertRowId: target.id, changes: 1 };
        }
        return { lastInsertRowId: 0, changes: 0 };
      }

      if (sql.includes("SET SYNCED = 0, SYNC_STATUS = 'FAILED'")) {
        const [errorMsg, idRaw] = params;
        const target = rows.find((r) => r.id === Number(idRaw));
        if (target) {
          target.synced = 0;
          target.sync_status = 'failed';
          target.last_error = String(errorMsg);
          return { lastInsertRowId: target.id, changes: 1 };
        }
        return { lastInsertRowId: 0, changes: 0 };
      }

      if (sql.startsWith('DELETE FROM OFFLINE_DRAFTS')) {
        const idx = rows.findIndex((r) => r.id === Number(params[0]));
        if (idx >= 0) {
          rows.splice(idx, 1);
          return { lastInsertRowId: 0, changes: 1 };
        }
        return { lastInsertRowId: 0, changes: 0 };
      }

      throw new Error(`Unhandled SQL in test stub: ${source}`);
    },
    async getAllAsync<T>(source: string): Promise<T[]> {
      if (source.toUpperCase().includes('WHERE SYNCED = 0')) {
        return rows.filter((r) => r.synced === 0) as unknown as T[];
      }
      return [...rows] as unknown as T[];
    },
    async getFirstAsync<T>(_source: string, ...params: unknown[]): Promise<T | null> {
      return (rows.find((r) => r.id === Number(params[0])) as unknown as T) || null;
    },
  };
}

function createMockFileStore(): OfflineFileStore & { removed: string[] } {
  const removed: string[] = [];
  return {
    removed,
    async persistPhoto(sourceUri: string) {
      return sourceUri.replace('file:///cache/', 'file:///documents/offline-drafts/');
    },
    async removePhoto(uri: string) {
      removed.push(uri);
    },
  };
}

describe('OfflineQueueService & Reconnect Sync Recovery', () => {
  beforeEach(() => {
    clearGeocodeCache();
  });

  it('persists offline watermarked photo with "Address pending sync" default', async () => {
    const mockDb = createInMemorySQLite();
    const mockFs = createMockFileStore();
    const queue = new OfflineQueueService({
      openDb: async () => mockDb,
      fileStore: mockFs,
    });

    const draft = await queue.enqueueDraft({
      photoUri: 'file:///cache/pothole-1.jpg',
      lat: 12.9719,
      lng: 77.6412,
      locationSource: 'gps',
      timestamp: '2026-12-11T15:00:00.000Z',
      note: 'Deep cavity near bus bay',
    });

    expect(draft.id).toBe(1);
    expect(draft.photoUri).toBe('file:///documents/offline-drafts/pothole-1.jpg');
    expect(draft.address).toBe(ADDRESS_PENDING_LABEL);
    expect(draft.addressPending).toBe(true);
    expect(draft.synced).toBe(false);
    expect(draft.syncStatus).toBe('pending');
  });

  it('reverse-geocodes via Nominatim with custom User-Agent and caches repeated lookups', async () => {
    const offlineGeo = await reverseGeocodeNominatim(12.9719, 77.6412, {
      isOnline: false,
    });
    expect(offlineGeo).toEqual({
      address: ADDRESS_PENDING_LABEL,
      pending: true,
    });

    const mockFetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        address: {
          road: '100 Feet Road',
          suburb: 'Indiranagar',
          city: 'Bengaluru',
          postcode: '560038',
        },
      }),
    });

    const onlineGeo = await reverseGeocodeNominatim(12.9719, 77.6412, {
      isOnline: true,
      fetchImpl: mockFetch as unknown as typeof fetch,
    });
    expect(onlineGeo.pending).toBe(false);
    expect(onlineGeo.address).toBe('100 Feet Road, Indiranagar, Bengaluru, 560038');
    expect(mockFetch.mock.calls[0][1].headers['User-Agent']).toBe(NOMINATIM_USER_AGENT);

    // Second call hits local cache without another network request
    const cachedGeo = await reverseGeocodeNominatim(12.9719, 77.6412, {
      isOnline: true,
      fetchImpl: mockFetch as unknown as typeof fetch,
    });
    expect(cachedGeo.fromCache).toBe(true);
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });

  it('recovers pending draft on reconnect: reverse-geocodes, uploads image, inserts issue, and marks synced', async () => {
    const mockDb = createInMemorySQLite();
    const mockFs = createMockFileStore();
    const queue = new OfflineQueueService({
      openDb: async () => mockDb,
      fileStore: mockFs,
    });

    const queued = await queue.enqueueDraft({
      photoUri: 'file:///cache/offline-stamped.jpg',
      lat: 12.9719,
      lng: 77.6412,
      address: ADDRESS_PENDING_LABEL,
      addressPending: true,
      locationSource: 'gps',
      note: 'Open drain cover missing',
    });

    const createSpy = jest.fn().mockResolvedValue({
      success: true,
      issue: {
        id: 'issue-synced-001',
        category: 'Drainage Blockage',
        severity: 3,
        status: 'Reported',
      },
    });
    const uploadSpy = jest.fn().mockResolvedValue({
      success: true,
      publicUrl: 'https://storage.supabase.co/infrastructure-media/issues/stamped.jpg',
    });
    const outboxSpy = jest.fn().mockResolvedValue({ success: true });

    const summary = await queue.syncPendingDrafts(async (draft: OfflineDraftRecord) => {
      await processOfflineDraft(draft, {
        reverseGeocode: async () => ({
          address: '100 Feet Road, Indiranagar, Bengaluru',
          pending: false,
        }),
        updateDraftAddress: (id, addr, pending) =>
          queue.updateDraftAddress(id, addr, pending),
        uploadMedia: uploadSpy,
        analyzeDefect: async () => ({
          defect_category: 'Drainage Blockage',
          severity: 3,
          confidence: 0.94,
          technical_summary: 'Uncovered stormwater drain inlet.',
          suggested_action: 'Install precast RCC cover slab.',
        }),
        routeAuthority: async () => BBMP_FALLBACK_AUTHORITIES[0],
        createIssueRecord: createSpy,
        queueOutbox: outboxSpy,
      });
    });

    expect(summary.syncedCount).toBe(1);
    expect(summary.failedCount).toBe(0);
    expect(uploadSpy).toHaveBeenCalledWith(
      'file:///documents/offline-drafts/offline-stamped.jpg',
      'issues'
    );
    expect(createSpy).toHaveBeenCalledTimes(1);
    expect(createSpy.mock.calls[0][0].media_url).toBe(
      'https://storage.supabase.co/infrastructure-media/issues/stamped.jpg'
    );
    expect(createSpy.mock.calls[0][0].initial_notes).toContain(
      '100 Feet Road, Indiranagar, Bengaluru'
    );
    expect(outboxSpy).toHaveBeenCalledTimes(1);

    const updatedRow = await queue.getDraftById(queued.id);
    expect(updatedRow?.synced).toBe(true);
    expect(updatedRow?.syncStatus).toBe('synced');
    expect(updatedRow?.address).toBe('100 Feet Road, Indiranagar, Bengaluru');
    expect(updatedRow?.addressPending).toBe(false);
  });

  it('transitions failed sync to failed state and retries cleanly on next reconnection', async () => {
    const mockDb = createInMemorySQLite();
    const mockFs = createMockFileStore();
    const queue = new OfflineQueueService({
      openDb: async () => mockDb,
      fileStore: mockFs,
    });

    const draft = await queue.enqueueDraft({
      photoUri: 'file:///cache/drain.jpg',
      lat: 12.9174,
      lng: 77.6226,
      locationSource: 'gps',
      note: 'Blocked drain',
    });

    const failSummary = await queue.syncPendingDrafts(async () => {
      throw new Error('503 Service Unavailable');
    });
    expect(failSummary.failedCount).toBe(1);

    const failedRecord = await queue.getDraftById(draft.id);
    expect(failedRecord?.syncStatus).toBe('failed');
    expect(failedRecord?.lastError).toBe('503 Service Unavailable');

    const retrySummary = await queue.syncPendingDrafts(async () => {});
    expect(retrySummary.syncedCount).toBe(1);

    const recovered = await queue.getDraftById(draft.id);
    expect(recovered?.synced).toBe(true);
    expect(recovered?.syncStatus).toBe('synced');
  });

  it('deletes draft row and removes persisted photo file', async () => {
    const mockDb = createInMemorySQLite();
    const mockFs = createMockFileStore();
    const queue = new OfflineQueueService({
      openDb: async () => mockDb,
      fileStore: mockFs,
    });

    const draft = await queue.enqueueDraft({
      photoUri: 'file:///cache/delete-me.jpg',
      lat: 12.9716,
      lng: 77.5946,
      locationSource: 'manual',
    });

    await queue.deleteDraft(draft.id);

    expect(await queue.getAllDrafts()).toHaveLength(0);
    expect(mockFs.removed).toEqual(['file:///documents/offline-drafts/delete-me.jpg']);
  });
});
