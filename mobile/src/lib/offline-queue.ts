// ============================================================
// STILL POINT Mobile Offline Queue (Mirroring src/lib/offline-db.ts)
// Uses expo-sqlite + expo-file-system + @react-native-community/netinfo
// Persists compressed watermarked photos, coordinates, and pending
// reverse-geocoded addresses locally while offline and synchronises
// automatically once connectivity returns.
// ============================================================

import NetInfo, { type NetInfoState } from '@react-native-community/netinfo';
import { Directory, File, Paths } from 'expo-file-system';
import * as SQLite from 'expo-sqlite';
import { ADDRESS_PENDING_LABEL } from '@/lib/geocoding';
import {
  IssueStatus,
  LocationSource,
  OfflineDraftRecord,
  OfflineIssueUpdateRecord,
  OfflineSyncStatus,
  ProximityAssessment,
} from '@/types';

const DB_NAME = 'piams-offline.db';
const OFFLINE_PHOTOS_DIR = 'offline-drafts';

export interface SQLiteRunResultLike {
  lastInsertRowId: number;
  changes: number;
}

export interface SQLiteDatabaseLike {
  execAsync(source: string): Promise<void>;
  runAsync(source: string, ...params: unknown[]): Promise<SQLiteRunResultLike>;
  getAllAsync<T>(source: string, ...params: unknown[]): Promise<T[]>;
  getFirstAsync<T>(source: string, ...params: unknown[]): Promise<T | null>;
}

export interface OfflineFileStore {
  persistPhoto(sourceUri: string): Promise<string>;
  removePhoto(uri: string): Promise<void>;
}

interface RawDraftRow {
  id: number;
  photo_uri: string;
  lat: number | null;
  lng: number | null;
  address?: string | null;
  address_pending?: number | null;
  location_source: string;
  timestamp: string;
  note: string;
  synced: number;
  sync_status: string;
  last_error: string | null;
  created_at: string;
}

export interface EnqueueOfflineDraftInput {
  photoUri: string;
  lat: number | null;
  lng: number | null;
  address?: string;
  addressPending?: boolean;
  locationSource: LocationSource;
  timestamp?: string;
  note?: string;
}

export interface EnqueueOfflineIssueUpdateInput {
  issueId: string;
  currentStatus: IssueStatus;
  assessment: ProximityAssessment;
  comment?: string;
  aiOverride?: boolean;
  photoUri: string;
  lat: number | null;
  lng: number | null;
  timestamp?: string;
}

interface RawIssueUpdateRow {
  id: number;
  issue_id: string;
  current_status: string;
  assessment: string;
  comment: string;
  ai_override?: number | null;
  photo_uri: string;
  lat: number | null;
  lng: number | null;
  timestamp: string;
  synced: number;
  sync_status: string;
  last_error: string | null;
  created_at: string;
}

export type DraftSyncProcessor = (draft: OfflineDraftRecord) => Promise<void>;
export type IssueUpdateSyncProcessor = (
  record: OfflineIssueUpdateRecord
) => Promise<void>;

export interface SyncBatchSummary {
  syncedCount: number;
  failedCount: number;
  processedIds: number[];
  errors: Array<{ id: number; error: string }>;
}

function mapRowToDraft(row: RawDraftRow): OfflineDraftRecord {
  const address =
    typeof row.address === 'string' && row.address.trim()
      ? row.address
      : ADDRESS_PENDING_LABEL;
  const addressPending =
    typeof row.address_pending === 'number'
      ? row.address_pending === 1
      : address === ADDRESS_PENDING_LABEL;

  return {
    id: row.id,
    photoUri: row.photo_uri,
    lat: row.lat,
    lng: row.lng,
    address,
    addressPending,
    locationSource: (row.location_source as LocationSource) || 'gps',
    timestamp: row.timestamp,
    note: row.note || '',
    synced: row.synced === 1,
    syncStatus:
      (row.sync_status as OfflineSyncStatus) || (row.synced === 1 ? 'synced' : 'pending'),
    lastError: row.last_error,
    createdAt: row.created_at,
  };
}

function mapRowToIssueUpdate(row: RawIssueUpdateRow): OfflineIssueUpdateRecord {
  return {
    id: row.id,
    issueId: row.issue_id,
    currentStatus: (row.current_status as IssueStatus) || 'Reported',
    assessment: (row.assessment as ProximityAssessment) || 'Still unresolved',
    comment: row.comment || '',
    aiOverride: row.ai_override === 1,
    photoUri: row.photo_uri,
    lat: row.lat,
    lng: row.lng,
    timestamp: row.timestamp,
    synced: row.synced === 1,
    syncStatus:
      (row.sync_status as OfflineSyncStatus) || (row.synced === 1 ? 'synced' : 'pending'),
    lastError: row.last_error,
    createdAt: row.created_at,
  };
}

/**
 * Default Expo FileSystem adapter using SDK 58 Directory/File/Paths APIs.
 * Copies compressed photos from cache into durable document storage.
 */
export const ExpoOfflineFileStore: OfflineFileStore = {
  async persistPhoto(sourceUri: string): Promise<string> {
    const draftsDir = new Directory(Paths.document, OFFLINE_PHOTOS_DIR);
    if (!draftsDir.exists) {
      draftsDir.create({ intermediates: true, idempotent: true });
    }

    const fileName = `draft-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.jpg`;
    const destFile = new File(draftsDir, fileName);
    const sourceFile = new File(sourceUri);

    if (sourceFile.exists) {
      await sourceFile.copy(destFile);
      return destFile.uri;
    }

    return sourceUri;
  },

  async removePhoto(uri: string): Promise<void> {
    try {
      const file = new File(uri);
      if (file.exists) {
        file.delete();
      }
    } catch {
      // Ignore cleanup errors for already-removed files
    }
  },
};

export class OfflineQueueService {
  private dbPromise: Promise<SQLiteDatabaseLike> | null = null;
  private isSyncing = false;
  private isSyncingIssueUpdates = false;
  private readonly openDb: () => Promise<SQLiteDatabaseLike>;
  private readonly fileStore: OfflineFileStore;

  constructor(options?: {
    openDb?: () => Promise<SQLiteDatabaseLike>;
    fileStore?: OfflineFileStore;
  }) {
    this.openDb =
      options?.openDb ??
      (async () => SQLite.openDatabaseAsync(DB_NAME) as unknown as SQLiteDatabaseLike);
    this.fileStore = options?.fileStore ?? ExpoOfflineFileStore;
  }

  private async getDb(): Promise<SQLiteDatabaseLike> {
    if (!this.dbPromise) {
      this.dbPromise = (async () => {
        const db = await this.openDb();
        await db.execAsync(`
          CREATE TABLE IF NOT EXISTS offline_drafts (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            photo_uri TEXT NOT NULL,
            lat REAL,
            lng REAL,
            address TEXT NOT NULL DEFAULT 'Address pending sync',
            address_pending INTEGER NOT NULL DEFAULT 1,
            location_source TEXT NOT NULL DEFAULT 'gps',
            timestamp TEXT NOT NULL,
            note TEXT NOT NULL DEFAULT '',
            synced INTEGER NOT NULL DEFAULT 0,
            sync_status TEXT NOT NULL DEFAULT 'pending',
            last_error TEXT,
            created_at TEXT NOT NULL
          );

          CREATE TABLE IF NOT EXISTS offline_issue_updates (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            issue_id TEXT NOT NULL,
            current_status TEXT NOT NULL,
            assessment TEXT NOT NULL,
            comment TEXT NOT NULL DEFAULT '',
            ai_override INTEGER NOT NULL DEFAULT 0,
            photo_uri TEXT NOT NULL,
            lat REAL,
            lng REAL,
            timestamp TEXT NOT NULL,
            synced INTEGER NOT NULL DEFAULT 0,
            sync_status TEXT NOT NULL DEFAULT 'pending',
            last_error TEXT,
            created_at TEXT NOT NULL
          );
        `);

        // Backwards-compatible column migrations for pre-existing local SQLite databases
        for (const ddl of [
          `ALTER TABLE offline_drafts ADD COLUMN address TEXT NOT NULL DEFAULT 'Address pending sync';`,
          `ALTER TABLE offline_drafts ADD COLUMN address_pending INTEGER NOT NULL DEFAULT 1;`,
          `ALTER TABLE offline_issue_updates ADD COLUMN ai_override INTEGER NOT NULL DEFAULT 0;`,
        ]) {
          try {
            await db.execAsync(ddl);
          } catch {
            // Column already exists
          }
        }

        return db;
      })();
    }
    return this.dbPromise;
  }

  /**
   * Copies the compressed watermarked photo into durable storage and inserts a pending draft row.
   */
  async enqueueDraft(input: EnqueueOfflineDraftInput): Promise<OfflineDraftRecord> {
    const db = await this.getDb();
    const persistedUri = await this.fileStore.persistPhoto(input.photoUri);
    const nowIso = new Date().toISOString();
    const timestamp = input.timestamp || nowIso;
    const note = input.note ?? '';
    const address = input.address?.trim() || ADDRESS_PENDING_LABEL;
    const addressPending =
      input.addressPending !== undefined
        ? input.addressPending
        : address === ADDRESS_PENDING_LABEL;

    const result = await db.runAsync(
      `INSERT INTO offline_drafts
        (photo_uri, lat, lng, address, address_pending, location_source, timestamp, note, synced, sync_status, last_error, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 'pending', NULL, ?)`,
      persistedUri,
      input.lat,
      input.lng,
      address,
      addressPending ? 1 : 0,
      input.locationSource,
      timestamp,
      note,
      nowIso
    );

    return {
      id: result.lastInsertRowId,
      photoUri: persistedUri,
      lat: input.lat,
      lng: input.lng,
      address,
      addressPending,
      locationSource: input.locationSource,
      timestamp,
      note,
      synced: false,
      syncStatus: 'pending',
      lastError: null,
      createdAt: nowIso,
    };
  }

  async getPendingDrafts(): Promise<OfflineDraftRecord[]> {
    const db = await this.getDb();
    const rows = await db.getAllAsync<RawDraftRow>(
      `SELECT * FROM offline_drafts WHERE synced = 0 ORDER BY created_at ASC`
    );
    return rows.map(mapRowToDraft);
  }

  async getAllDrafts(): Promise<OfflineDraftRecord[]> {
    const db = await this.getDb();
    const rows = await db.getAllAsync<RawDraftRow>(
      `SELECT * FROM offline_drafts ORDER BY created_at DESC`
    );
    return rows.map(mapRowToDraft);
  }

  async getDraftById(id: number): Promise<OfflineDraftRecord | null> {
    const db = await this.getDb();
    const row = await db.getFirstAsync<RawDraftRow>(
      `SELECT * FROM offline_drafts WHERE id = ?`,
      id
    );
    return row ? mapRowToDraft(row) : null;
  }

  async updateDraftAddress(
    id: number,
    address: string,
    addressPending: boolean
  ): Promise<void> {
    const db = await this.getDb();
    await db.runAsync(
      `UPDATE offline_drafts SET address = ?, address_pending = ? WHERE id = ?`,
      address,
      addressPending ? 1 : 0,
      id
    );
  }

  async markSyncing(id: number): Promise<void> {
    const db = await this.getDb();
    await db.runAsync(
      `UPDATE offline_drafts SET sync_status = 'syncing', last_error = NULL WHERE id = ?`,
      id
    );
  }

  async markSynced(id: number): Promise<void> {
    const db = await this.getDb();
    await db.runAsync(
      `UPDATE offline_drafts SET synced = 1, sync_status = 'synced', last_error = NULL WHERE id = ?`,
      id
    );
  }

  async markFailed(id: number, errorMessage: string): Promise<void> {
    const db = await this.getDb();
    await db.runAsync(
      `UPDATE offline_drafts SET synced = 0, sync_status = 'failed', last_error = ? WHERE id = ?`,
      errorMessage,
      id
    );
  }

  async deleteDraft(id: number): Promise<void> {
    const db = await this.getDb();
    const existing = await this.getDraftById(id);
    await db.runAsync(`DELETE FROM offline_drafts WHERE id = ?`, id);
    if (existing?.photoUri) {
      await this.fileStore.removePhoto(existing.photoUri);
    }
  }

  /**
   * Persists a watermarked verification photo and queues an update on a pre-existing issue.
   */
  async enqueueIssueUpdate(
    input: EnqueueOfflineIssueUpdateInput
  ): Promise<OfflineIssueUpdateRecord> {
    const db = await this.getDb();
    const persistedUri = await this.fileStore.persistPhoto(input.photoUri);
    const nowIso = new Date().toISOString();
    const timestamp = input.timestamp || nowIso;
    const comment = input.comment ?? '';

    const result = await db.runAsync(
      `INSERT INTO offline_issue_updates
        (issue_id, current_status, assessment, comment, ai_override, photo_uri, lat, lng, timestamp, synced, sync_status, last_error, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 'pending', NULL, ?)`,
      input.issueId,
      input.currentStatus,
      input.assessment,
      comment,
      input.aiOverride ? 1 : 0,
      persistedUri,
      input.lat,
      input.lng,
      timestamp,
      nowIso
    );

    return {
      id: result.lastInsertRowId,
      issueId: input.issueId,
      currentStatus: input.currentStatus,
      assessment: input.assessment,
      comment,
      aiOverride: Boolean(input.aiOverride),
      photoUri: persistedUri,
      lat: input.lat,
      lng: input.lng,
      timestamp,
      synced: false,
      syncStatus: 'pending',
      lastError: null,
      createdAt: nowIso,
    };
  }

  async getPendingIssueUpdates(): Promise<OfflineIssueUpdateRecord[]> {
    const db = await this.getDb();
    const rows = await db.getAllAsync<RawIssueUpdateRow>(
      `SELECT * FROM offline_issue_updates WHERE synced = 0 ORDER BY created_at ASC`
    );
    return rows.map(mapRowToIssueUpdate);
  }

  async getIssueUpdateById(id: number): Promise<OfflineIssueUpdateRecord | null> {
    const db = await this.getDb();
    const row = await db.getFirstAsync<RawIssueUpdateRow>(
      `SELECT * FROM offline_issue_updates WHERE id = ?`,
      id
    );
    return row ? mapRowToIssueUpdate(row) : null;
  }

  async markIssueUpdateSyncing(id: number): Promise<void> {
    const db = await this.getDb();
    await db.runAsync(
      `UPDATE offline_issue_updates SET sync_status = 'syncing', last_error = NULL WHERE id = ?`,
      id
    );
  }

  async markIssueUpdateSynced(id: number): Promise<void> {
    const db = await this.getDb();
    await db.runAsync(
      `UPDATE offline_issue_updates SET synced = 1, sync_status = 'synced', last_error = NULL WHERE id = ?`,
      id
    );
  }

  async markIssueUpdateFailed(id: number, errorMessage: string): Promise<void> {
    const db = await this.getDb();
    await db.runAsync(
      `UPDATE offline_issue_updates SET synced = 0, sync_status = 'failed', last_error = ? WHERE id = ?`,
      errorMessage,
      id
    );
  }

  private async runSyncBatch<T extends { id: number }>(
    items: T[],
    processor: (item: T) => Promise<void>,
    hooks: {
      markSyncing: (id: number) => Promise<void>;
      markSynced: (id: number) => Promise<void>;
      markFailed: (id: number, msg: string) => Promise<void>;
    }
  ): Promise<SyncBatchSummary> {
    const summary: SyncBatchSummary = {
      syncedCount: 0,
      failedCount: 0,
      processedIds: [],
      errors: [],
    };

    for (const item of items) {
      await hooks.markSyncing(item.id);
      summary.processedIds.push(item.id);
      try {
        await processor(item);
        await hooks.markSynced(item.id);
        summary.syncedCount += 1;
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Sync failed';
        await hooks.markFailed(item.id, message);
        summary.failedCount += 1;
        summary.errors.push({ id: item.id, error: message });
      }
    }

    return summary;
  }

  /**
   * Sequentially synchronizes all unsynced drafts (pending or previously failed).
   * Transitions each draft: pending/failed -> syncing -> synced | failed.
   */
  async syncPendingDrafts(processor: DraftSyncProcessor): Promise<SyncBatchSummary> {
    if (this.isSyncing) {
      return { syncedCount: 0, failedCount: 0, processedIds: [], errors: [] };
    }

    this.isSyncing = true;
    try {
      const pending = await this.getPendingDrafts();
      return await this.runSyncBatch(pending, processor, {
        markSyncing: (id) => this.markSyncing(id),
        markSynced: (id) => this.markSynced(id),
        markFailed: (id, msg) => this.markFailed(id, msg),
      });
    } finally {
      this.isSyncing = false;
    }
  }

  /**
   * Sequentially synchronizes queued verification photo updates on existing issues.
   */
  async syncPendingIssueUpdates(
    processor: IssueUpdateSyncProcessor
  ): Promise<SyncBatchSummary> {
    if (this.isSyncingIssueUpdates) {
      return { syncedCount: 0, failedCount: 0, processedIds: [], errors: [] };
    }

    this.isSyncingIssueUpdates = true;
    try {
      const pending = await this.getPendingIssueUpdates();
      return await this.runSyncBatch(pending, processor, {
        markSyncing: (id) => this.markIssueUpdateSyncing(id),
        markSynced: (id) => this.markIssueUpdateSynced(id),
        markFailed: (id, msg) => this.markIssueUpdateFailed(id, msg),
      });
    } finally {
      this.isSyncingIssueUpdates = false;
    }
  }
}

export const offlineQueue = new OfflineQueueService();

export function isNetStateOnline(state: NetInfoState): boolean {
  return Boolean(state.isConnected) && state.isInternetReachable !== false;
}

/**
 * Checks current connectivity via NetInfo.
 */
export async function checkIsOnline(): Promise<boolean> {
  const state = await NetInfo.fetch();
  return isNetStateOnline(state);
}

/**
 * Subscribes to NetInfo connectivity transitions and automatically synchronizes
 * queued offline drafts (and optional pre-existing defect verification updates)
 * whenever connectivity returns.
 */
export function subscribeToOfflineAutoSync(
  processor: DraftSyncProcessor,
  onSyncComplete?: (summary: SyncBatchSummary) => void,
  issueUpdateProcessor?: IssueUpdateSyncProcessor
): () => void {
  return NetInfo.addEventListener((state) => {
    if (isNetStateOnline(state)) {
      offlineQueue
        .syncPendingDrafts(processor)
        .then((summary) => {
          if (summary.processedIds.length > 0) {
            onSyncComplete?.(summary);
          }
        })
        .catch((err) => {
          console.warn('[offline-queue] auto-sync warning:', err);
        });

      if (issueUpdateProcessor) {
        offlineQueue
          .syncPendingIssueUpdates(issueUpdateProcessor)
          .catch((err) => {
            console.warn('[offline-queue] issue-update auto-sync warning:', err);
          });
      }
    }
  });
}
