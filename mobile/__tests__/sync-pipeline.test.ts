// ============================================================
// Jest Integration & Unit Tests: End-to-End Supabase Sync Pipeline
// Verifies:
//   1. Supabase project URL & key parity across mobile/.env & web .env.local
//   2. Infrastructure-media public URL formatting & validation
//   3. Strict schema-safe payload mapping, EWKT SRID=4326, auth guard & error surfacing
//   4. Offline queue failure tracking & clean flush on reconnect
// ============================================================

declare const __dirname: string;
declare function require(moduleName: string): unknown;

const fs = require('node:fs') as {
  existsSync(p: string): boolean;
  readFileSync(p: string, encoding: string): string;
};
const path = require('node:path') as {
  resolve(...parts: string[]): string;
};
const crypto = require('node:crypto') as {
  createHash(alg: string): {
    update(data: string): { digest(enc: 'hex'): string };
  };
};
const https = require('node:https') as {
  request(
    url: string,
    options: { method?: string; headers?: Record<string, string>; timeout?: number },
    cb: (res: {
      statusCode?: number;
      on(ev: string, fn: (chunk?: unknown) => void): void;
    }) => void
  ): {
    on(ev: string, fn: (err: Error) => void): void;
    end(): void;
  };
};

function httpsProbe(
  url: string,
  method: 'GET' | 'HEAD',
  headers: Record<string, string> = {}
): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const req = https.request(url, { method, headers, timeout: 8000 }, (res) => {
      const chunks: string[] = [];
      res.on('data', (chunk) => chunks.push(String(chunk)));
      res.on('end', () =>
        resolve({ status: res.statusCode ?? 0, body: chunks.join('') })
      );
    });
    req.on('error', reject);
    req.end();
  });
}
import {
  buildEwktPoint,
  createIssue,
  formatSupabaseError,
  uploadMediaFromUri,
} from '@/lib/data-service';
import {
  OfflineFileStore,
  OfflineQueueService,
  type SQLiteDatabaseLike,
} from '@/lib/offline-queue';
import { processOfflineDraft } from '@/lib/offline-sync-processor';
import { BBMP_FALLBACK_AUTHORITIES } from '@/lib/bbmp-fallback';
import { getSupabaseClient } from '@/lib/supabase';
import { OfflineDraftRecord } from '@/types';

jest.mock('expo-file-system', () => ({
  __esModule: true,
  Paths: { document: 'file:///documents' },
  Directory: jest.fn().mockImplementation(() => ({
    exists: true,
    create: jest.fn(),
  })),
  File: jest.fn().mockImplementation((uri: string) => ({
    uri,
    exists: true,
    copy: jest.fn(async () => {}),
    delete: jest.fn(),
    arrayBuffer: jest.fn(async () => {
      // Minimal valid JPEG SOI + APP0 + EOI bytes
      return Uint8Array.from([
        0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01,
        0xff, 0xd9,
      ]).buffer;
    }),
  })),
}));

jest.mock('expo-sqlite', () => ({
  __esModule: true,
  openDatabaseAsync: jest.fn(),
}));

jest.mock('@/lib/supabase', () => {
  const actual = jest.requireActual('@/lib/supabase');
  return {
    ...actual,
    getSupabaseClient: jest.fn(),
  };
});

const mockedGetSupabaseClient = getSupabaseClient as jest.MockedFunction<
  typeof getSupabaseClient
>;

function readEnvMap(filePath: string): Record<string, string> {
  if (!fs.existsSync(filePath)) return {};
  const map: Record<string, string> = {};
  for (const line of fs.readFileSync(filePath, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.+)\s*$/);
    if (!m) continue;
    map[m[1]] = m[2].replace(/^['"]|['"]$/g, '').trim();
  }
  return map;
}

function createInMemoryDraftDb(): SQLiteDatabaseLike {
  let seq = 0;
  const rows: Array<Record<string, unknown>> = [];
  return {
    execAsync: async () => {},
    runAsync: async (sql: string, ...params: unknown[]) => {
      const n = sql.replace(/\s+/g, ' ').trim();
      if (n.startsWith('INSERT INTO offline_drafts')) {
        seq += 1;
        rows.push({
          id: seq,
          photo_uri: params[0],
          lat: params[1],
          lng: params[2],
          address: params[3],
          address_pending: params[4],
          location_source: params[5],
          timestamp: params[6],
          note: params[7],
          synced: 0,
          sync_status: 'pending',
          last_error: null,
          created_at: params[8],
        });
        return { lastInsertRowId: seq, changes: 1 };
      }
      if (n.startsWith('UPDATE offline_drafts SET address =')) {
        const [address, pending, id] = params;
        const r = rows.find((x) => x.id === id);
        if (r) {
          r.address = address;
          r.address_pending = pending;
        }
        return { lastInsertRowId: 0, changes: r ? 1 : 0 };
      }
      if (n.startsWith("UPDATE offline_drafts SET sync_status = 'syncing'")) {
        const [id] = params;
        const r = rows.find((x) => x.id === id);
        if (r) {
          r.sync_status = 'syncing';
          r.last_error = null;
        }
        return { lastInsertRowId: 0, changes: r ? 1 : 0 };
      }
      if (n.startsWith("UPDATE offline_drafts SET synced = 1")) {
        const [id] = params;
        const r = rows.find((x) => x.id === id);
        if (r) {
          r.synced = 1;
          r.sync_status = 'synced';
          r.last_error = null;
        }
        return { lastInsertRowId: 0, changes: r ? 1 : 0 };
      }
      if (n.startsWith("UPDATE offline_drafts SET synced = 0, sync_status = 'failed'")) {
        const [lastError, id] = params;
        const r = rows.find((x) => x.id === id);
        if (r) {
          r.synced = 0;
          r.sync_status = 'failed';
          r.last_error = lastError;
        }
        return { lastInsertRowId: 0, changes: r ? 1 : 0 };
      }
      return { lastInsertRowId: 0, changes: 0 };
    },
    getAllAsync: async <T,>(sql: string): Promise<T[]> => {
      if (sql.includes('WHERE synced = 0')) {
        return rows.filter((r) => r.synced === 0) as T[];
      }
      return [...rows] as T[];
    },
    getFirstAsync: async <T,>(sql: string, ...params: unknown[]): Promise<T | null> => {
      if (sql.includes('WHERE id = ?')) {
        return (rows.find((r) => r.id === params[0]) as T) ?? null;
      }
      return null;
    },
  };
}

describe('PIAMS End-to-End Supabase Sync Pipeline', () => {
  afterEach(() => {
    jest.clearAllMocks();
  });

  it('matches Supabase project URL & anon key across mobile/.env and web .env.local', () => {
    const mobileEnvPath = path.resolve(__dirname, '../.env');
    const webEnvLocalPath = path.resolve(__dirname, '../../.env.local');

    if (!fs.existsSync(mobileEnvPath) || !fs.existsSync(webEnvLocalPath)) {
      // CI environments without untracked .env files fall back to checking example contract
      const mobileExample = readEnvMap(path.resolve(__dirname, '../.env.example'));
      expect(mobileExample).toHaveProperty('EXPO_PUBLIC_SUPABASE_URL');
      expect(mobileExample).toHaveProperty('EXPO_PUBLIC_SUPABASE_ANON_KEY');
      return;
    }

    const mobileEnv = readEnvMap(mobileEnvPath);
    const webEnv = readEnvMap(webEnvLocalPath);

    const mobileUrl = mobileEnv.EXPO_PUBLIC_SUPABASE_URL;
    const webUrl = webEnv.VITE_SUPABASE_URL || webEnv.NEXT_PUBLIC_SUPABASE_URL;

    expect(mobileUrl).toMatch(/^https:\/\/[a-z0-9-]+\.supabase\.co$/i);
    expect(webUrl).toBe(mobileUrl);

    const mobileRef = new URL(mobileUrl).hostname.split('.')[0];
    const webRef = new URL(webUrl).hostname.split('.')[0];
    expect(mobileRef).toBe(webRef);

    const mobileHash = crypto
      .createHash('sha256')
      .update(mobileEnv.EXPO_PUBLIC_SUPABASE_ANON_KEY || '')
      .digest('hex');
    const webHash = crypto
      .createHash('sha256')
      .update(webEnv.VITE_SUPABASE_ANON_KEY || webEnv.NEXT_PUBLIC_SUPABASE_ANON_KEY || '')
      .digest('hex');
    expect(mobileHash).toBe(webHash);
  });

  it('fails fast with explicit error when createIssue runs without an authenticated session', async () => {
    mockedGetSupabaseClient.mockReturnValue({
      auth: {
        getSession: async () => ({ data: { session: null }, error: null }),
        getUser: async () => ({ data: { user: null }, error: null }),
      },
    } as unknown as ReturnType<typeof getSupabaseClient>);

    const res = await createIssue({
      category: 'Pothole',
      severity: 3,
      lat: 12.9716,
      lng: 77.5946,
    });

    expect(res.success).toBe(false);
    expect(res.error).toContain('not authenticated');
  });

  it('writes schema-compliant issues, media, and status_updates with SRID=4326 EWKT and surfaces PostgREST errors', async () => {
    const insertedTables: Record<string, Array<Record<string, unknown>>> = {
      issues: [],
      media: [],
      status_updates: [],
    };
    const newIssueUuid = '11111111-2222-3333-4444-555555555555';

    mockedGetSupabaseClient.mockReturnValue({
      auth: {
        getSession: async () => ({
          data: { session: { user: { id: 'citizen-uid-1' } } },
          error: null,
        }),
        getUser: async () => ({
          data: { user: { id: 'citizen-uid-1' } },
          error: null,
        }),
      },
      storage: {
        from: (bucket: string) => ({
          upload: async (objectPath: string) => {
            expect(bucket).toBe('infrastructure-media');
            expect(objectPath).toMatch(/^issues\/\d+-[a-z0-9]+\.jpg$/);
            return { data: { path: objectPath }, error: null };
          },
          getPublicUrl: (objectPath: string) => ({
            data: {
              publicUrl: `https://ncvuwbmetnazxbuorvjo.supabase.co/storage/v1/object/public/${bucket}/${objectPath}`,
            },
          }),
        }),
      },
      from: (table: string) => {
        if (table === 'issues') {
          return {
            insert: (payload: Record<string, unknown>) => {
              insertedTables.issues.push(payload);
              return {
                select: () => ({
                  single: async () => ({
                    data: {
                      id: newIssueUuid,
                      ...payload,
                      created_at: '2026-12-15T12:00:00.000Z',
                      updated_at: '2026-12-15T12:00:00.000Z',
                    },
                    error: null,
                  }),
                }),
              };
            },
            select: () => ({
              eq: (_col: string, id: string) => ({
                single: async () => ({
                  data: {
                    id,
                    ...insertedTables.issues[0],
                    media: insertedTables.media,
                    status_updates: insertedTables.status_updates,
                  },
                  error: null,
                }),
              }),
            }),
          };
        }

        if (table === 'media' || table === 'status_updates') {
          return {
            insert: async (payload: Record<string, unknown>) => {
              insertedTables[table].push(payload);
              return { error: null };
            },
          };
        }

        return { insert: async () => ({ error: null }) };
      },
    } as unknown as ReturnType<typeof getSupabaseClient>);

    const uploadRes = await uploadMediaFromUri('file:///cache/pothole.jpg', 'issues');
    expect(uploadRes.success).toBe(true);
    expect(uploadRes.publicUrl).toContain(
      '/storage/v1/object/public/infrastructure-media/issues/'
    );

    const createRes = await createIssue({
      asset_id: 'b8000000-0000-0000-0000-000000000002',
      authority_id: 'a8000000-0000-0000-0000-000000000008',
      category: 'Pothole',
      severity: 3,
      status: 'Reported',
      lat: 12.9005,
      lng: 77.5176,
      media_url: uploadRes.publicUrl,
      media_stage: 'before',
      initial_notes: 'Waterlogged pothole near junction',
      human_final_json: {
        defect_category: 'Pothole',
        severity: 3,
        confidence: 0.95,
        technical_summary: 'Deep pothole blocking lane',
        ai_override: true,
      },
    });

    expect(createRes.success).toBe(true);
    expect(createRes.issue?.id).toBe(newIssueUuid);

    const issueRow = insertedTables.issues[0];
    expect(issueRow.geom).toBe(buildEwktPoint(12.9005, 77.5176));
    expect(issueRow).not.toHaveProperty('ai_override');
    expect(issueRow).not.toHaveProperty('is_public_infrastructure');
    expect((issueRow.human_final_json as Record<string, unknown>).ai_override).toBe(true);

    expect(insertedTables.media).toHaveLength(1);
    expect(insertedTables.media[0].exif_geom).toBe('SRID=4326;POINT(77.5176 12.9005)');
    expect(insertedTables.status_updates).toHaveLength(1);
    expect(insertedTables.status_updates[0].new_status).toBe('Reported');

    // Verify PostgREST error codes surface cleanly instead of throwing/swallowing
    mockedGetSupabaseClient.mockReturnValue({
      auth: {
        getSession: async () => ({
          data: { session: { user: { id: 'citizen-uid-1' } } },
          error: null,
        }),
      },
      from: () => ({
        insert: () => ({
          select: () => ({
            single: async () => ({
              data: null,
              error: { code: '42501', message: 'new row violates row-level security policy' },
            }),
          }),
        }),
      }),
    } as unknown as ReturnType<typeof getSupabaseClient>);

    const rlsFailure = await createIssue({
      category: 'Pothole',
      severity: 2,
      lat: 12.9716,
      lng: 77.5946,
    });
    expect(rlsFailure.success).toBe(false);
    expect(rlsFailure.error).toContain('[42501]');
    expect(formatSupabaseError({ code: 'PGRST204', message: 'column missing' }, 'fallback')).toBe(
      '[PGRST204] column missing'
    );
  });

  it('surfaces upload/insert failures in OfflineQueueService and flushes cleanly once Supabase recovers', async () => {
    const db = createInMemoryDraftDb();
    const fileStore: OfflineFileStore = {
      persistPhoto: async (uri) => uri,
      removePhoto: async () => {},
    };
    const queue = new OfflineQueueService({
      openDb: async () => db,
      fileStore,
    });

    const draft = await queue.enqueueDraft({
      photoUri: 'file:///cache/offline-defect.jpg',
      lat: 12.9005,
      lng: 77.5176,
      locationSource: 'gps',
      note: 'Broken curb',
    });

    // 1. Failing storage upload must throw cleanly and transition draft to failed
    const failSummary = await queue.syncPendingDrafts(async (item: OfflineDraftRecord) => {
      await processOfflineDraft(item, {
        reverseGeocode: async () => ({ address: 'Mysore Rd, Bengaluru', pending: false }),
        updateDraftAddress: (id, addr, p) => queue.updateDraftAddress(id, addr, p),
        uploadMedia: async () => ({
          success: false,
          error: 'Storage upload failed: [403] unauthorized',
        }),
      });
    });

    expect(failSummary.syncedCount).toBe(0);
    expect(failSummary.failedCount).toBe(1);
    const failedRow = await queue.getDraftById(draft.id);
    expect(failedRow?.syncStatus).toBe('failed');
    expect(failedRow?.lastError).toContain('[403]');

    // 2. Subsequent sync recovery uploads photo, inserts issue, and marks draft synced
    const okCreateSpy = jest.fn(async () => ({
      success: true,
      issue: {
        id: 'synced-live-uuid',
        asset_id: 'b8000000-0000-0000-0000-000000000002',
        reported_by: 'citizen-uid-1',
        authority_id: 'a8000000-0000-0000-0000-000000000008',
        category: 'Broken Footpath Slab' as const,
        severity: 3,
        status: 'Reported' as const,
        ai_raw_json: null,
        human_final_json: null,
        sla_due_at: null,
        escalation_count: 0,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      },
    }));

    const okSummary = await queue.syncPendingDrafts(async (item: OfflineDraftRecord) => {
      await processOfflineDraft(item, {
        reverseGeocode: async () => ({ address: 'Mysore Rd, Bengaluru', pending: false }),
        updateDraftAddress: (id, addr, p) => queue.updateDraftAddress(id, addr, p),
        uploadMedia: async () => ({
          success: true,
          publicUrl: 'https://ncvuwbmetnazxbuorvjo.supabase.co/storage/v1/object/public/infrastructure-media/issues/recovered.jpg',
        }),
        analyzeDefect: async () => ({
          defect_category: 'Broken Footpath Slab',
          severity: 3,
          confidence: 0.92,
          technical_summary: 'Fractured curb near bus bay',
          suggested_action: 'Replace precast kerb.',
        }),
        routeAuthority: async () => BBMP_FALLBACK_AUTHORITIES[7],
        createIssueRecord: okCreateSpy,
        queueOutbox: async () => ({ success: true }),
      });
    });

    expect(okSummary.syncedCount).toBe(1);
    expect(okSummary.failedCount).toBe(0);
    expect(okCreateSpy).toHaveBeenCalledTimes(1);
    const syncedRow = await queue.getDraftById(draft.id);
    expect(syncedRow?.synced).toBe(true);
    expect(syncedRow?.syncStatus).toBe('synced');
  });

  it('reads back mobile issues and reaches public infrastructure-media assets when online', async () => {
    const mobileEnvPath = path.resolve(__dirname, '../.env');
    if (!fs.existsSync(mobileEnvPath)) return;
    const env = readEnvMap(mobileEnvPath);
    const sbUrl = env.EXPO_PUBLIC_SUPABASE_URL;
    const sbKey = env.EXPO_PUBLIC_SUPABASE_ANON_KEY;
    if (!sbUrl || !sbKey) return;

    try {
      const res = await httpsProbe(
        `${sbUrl}/rest/v1/issues?select=id,category,status,media(id,file_url,stage)&order=created_at.desc&limit=5`,
        'GET',
        { apikey: sbKey, Authorization: `Bearer ${sbKey}` }
      );
      expect(res.status).toBe(200);
      const rows = JSON.parse(res.body) as Array<{
        id: string;
        media?: Array<{ file_url: string }>;
      }>;
      expect(Array.isArray(rows)).toBe(true);
      expect(rows.length).toBeGreaterThan(0);

      const firstMediaUrl = rows
        .flatMap((r) => r.media || [])
        .map((m) => m.file_url)
        .find((u) => typeof u === 'string' && u.includes('/infrastructure-media/'));

      if (firstMediaUrl) {
        expect(firstMediaUrl).toMatch(
          /^https:\/\/[a-z0-9-]+\.supabase\.co\/storage\/v1\/object\/public\/infrastructure-media\//
        );
        const head = await httpsProbe(firstMediaUrl, 'HEAD');
        expect(head.status).toBe(200);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message.toLowerCase() : '';
      // Offline sandbox runs without network access are skipped cleanly while network runs enforce HTTP 200
      if (
        !msg.includes('enotfound') &&
        !msg.includes('eai_again') &&
        !msg.includes('etimedout') &&
        !msg.includes('econnrefused')
      ) {
        throw err;
      }
    }
  });
});
