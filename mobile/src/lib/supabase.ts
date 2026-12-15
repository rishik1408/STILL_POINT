// ============================================================
// STILL POINT Mobile Supabase Client with expo-secure-store
// Uses chunked SecureStore persistence so brief app switches
// preserve sessions, while supporting full token purge on
// sign-out or 5-minute inactivity expiration.
// ============================================================

import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import * as SecureStore from 'expo-secure-store';
import { getSupabaseAnonKey, getSupabaseUrl } from '@/lib/config';

const SECURE_STORE_CHUNK_SIZE = 1800;
const TRACKED_KEYS_INDEX = 'sp_auth_tracked_keys';
export const LAST_ACTIVE_AT_KEY = 'sp_auth_last_active_at';

export interface SecureStorageDriver {
  getItemAsync(key: string): Promise<string | null>;
  setItemAsync(key: string, value: string): Promise<void>;
  deleteItemAsync(key: string): Promise<void>;
}

const trackedKeysMemory = new Set<string>();

function sanitizeSecureStoreKey(key: string): string {
  return key.replace(/[^a-zA-Z0-9._-]/g, '_');
}

function deriveSupabaseStorageKey(url: string): string | null {
  try {
    const parsed = new URL(url);
    const ref = parsed.hostname.split('.')[0];
    if (ref) return `sb-${ref}-auth-token`;
  } catch {
    // ignore malformed URL
  }
  return null;
}

async function registerTrackedKey(
  safeKey: string,
  driver: SecureStorageDriver
): Promise<void> {
  if (!safeKey || safeKey === TRACKED_KEYS_INDEX) return;
  trackedKeysMemory.add(safeKey);
  try {
    const raw = await driver.getItemAsync(TRACKED_KEYS_INDEX);
    const list: string[] = raw ? (JSON.parse(raw) as string[]) : [];
    if (!list.includes(safeKey)) {
      list.push(safeKey);
      await driver.setItemAsync(TRACKED_KEYS_INDEX, JSON.stringify(list));
    }
  } catch {
    // Best-effort registry persistence
  }
}

export const ExpoSecureStoreAdapter = {
  async getItem(key: string): Promise<string | null> {
    const safeKey = sanitizeSecureStoreKey(key);
    trackedKeysMemory.add(safeKey);
    const countRaw = await SecureStore.getItemAsync(`${safeKey}__chunks`);
    if (countRaw) {
      const count = parseInt(countRaw, 10);
      if (!Number.isNaN(count) && count > 0) {
        const parts: string[] = [];
        for (let i = 0; i < count; i += 1) {
          const chunk = await SecureStore.getItemAsync(`${safeKey}__chunk_${i}`);
          if (chunk === null) return null;
          parts.push(chunk);
        }
        return parts.join('');
      }
    }
    return SecureStore.getItemAsync(safeKey);
  },

  async setItem(key: string, value: string): Promise<void> {
    const safeKey = sanitizeSecureStoreKey(key);
    await this.removeItem(key);
    await registerTrackedKey(safeKey, SecureStore);

    if (value.length <= SECURE_STORE_CHUNK_SIZE) {
      await SecureStore.setItemAsync(safeKey, value);
      return;
    }

    const totalChunks = Math.ceil(value.length / SECURE_STORE_CHUNK_SIZE);
    for (let i = 0; i < totalChunks; i += 1) {
      const slice = value.slice(
        i * SECURE_STORE_CHUNK_SIZE,
        (i + 1) * SECURE_STORE_CHUNK_SIZE
      );
      await SecureStore.setItemAsync(`${safeKey}__chunk_${i}`, slice);
    }
    await SecureStore.setItemAsync(`${safeKey}__chunks`, String(totalChunks));
  },

  async removeItem(key: string): Promise<void> {
    const safeKey = sanitizeSecureStoreKey(key);
    const countRaw = await SecureStore.getItemAsync(`${safeKey}__chunks`);
    if (countRaw) {
      const count = parseInt(countRaw, 10);
      if (!Number.isNaN(count) && count > 0) {
        for (let i = 0; i < count; i += 1) {
          await SecureStore.deleteItemAsync(`${safeKey}__chunk_${i}`);
        }
      }
      await SecureStore.deleteItemAsync(`${safeKey}__chunks`);
    }
    await SecureStore.deleteItemAsync(safeKey);
  },
};

/**
 * Purges every auth/session token written to expo-secure-store (including chunked JWTs).
 */
export async function purgeAllAuthSecureStore(
  driver: SecureStorageDriver = SecureStore
): Promise<void> {
  const keysToClear = new Set<string>(trackedKeysMemory);
  const derivedKey = deriveSupabaseStorageKey(getSupabaseUrl());
  if (derivedKey) {
    keysToClear.add(sanitizeSecureStoreKey(derivedKey));
  }
  keysToClear.add('sb-placeholder-piams-auth-token');

  try {
    const raw = await driver.getItemAsync(TRACKED_KEYS_INDEX);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        for (const k of parsed) {
          if (typeof k === 'string' && k.trim()) {
            keysToClear.add(sanitizeSecureStoreKey(k));
          }
        }
      }
    }
  } catch {
    // Ignore malformed index
  }

  for (const safeKey of keysToClear) {
    try {
      const countRaw = await driver.getItemAsync(`${safeKey}__chunks`);
      if (countRaw) {
        const count = parseInt(countRaw, 10);
        if (!Number.isNaN(count) && count > 0) {
          for (let i = 0; i < count; i += 1) {
            await driver.deleteItemAsync(`${safeKey}__chunk_${i}`).catch(() => {});
          }
        }
        await driver.deleteItemAsync(`${safeKey}__chunks`).catch(() => {});
      }
      await driver.deleteItemAsync(safeKey).catch(() => {});
    } catch {
      // Continue deleting remaining auth keys
    }
  }

  trackedKeysMemory.clear();
  try {
    await driver.deleteItemAsync(TRACKED_KEYS_INDEX);
  } catch {
    // Ignore cleanup errors
  }
  try {
    await driver.deleteItemAsync(LAST_ACTIVE_AT_KEY);
  } catch {
    // Ignore cleanup errors
  }
}

export async function saveLastActiveAt(
  timestampMs: number,
  driver: SecureStorageDriver = SecureStore
): Promise<void> {
  if (!Number.isFinite(timestampMs) || timestampMs <= 0) return;
  try {
    await driver.setItemAsync(LAST_ACTIVE_AT_KEY, String(Math.floor(timestampMs)));
  } catch {
    // Best-effort persistence
  }
}

export async function loadLastActiveAt(
  driver: SecureStorageDriver = SecureStore
): Promise<number | null> {
  try {
    const raw = await driver.getItemAsync(LAST_ACTIVE_AT_KEY);
    if (!raw) return null;
    const parsed = Number(raw);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
  } catch {
    return null;
  }
}

export async function clearLastActiveAt(
  driver: SecureStorageDriver = SecureStore
): Promise<void> {
  try {
    await driver.deleteItemAsync(LAST_ACTIVE_AT_KEY);
  } catch {
    // Best-effort cleanup
  }
}

let clientInstance: SupabaseClient | null = null;

export function getSupabaseClient(): SupabaseClient {
  if (clientInstance) return clientInstance;

  const url = getSupabaseUrl();
  const anonKey = getSupabaseAnonKey();

  const validUrl =
    url && url.startsWith('http') ? url : 'https://placeholder-piams.supabase.co';
  const validKey =
    anonKey && anonKey !== 'your-supabase-anon-key' ? anonKey : 'placeholder-anon-key';

  clientInstance = createClient(validUrl, validKey, {
    auth: {
      storage: ExpoSecureStoreAdapter,
      autoRefreshToken: true,
      persistSession: true,
      detectSessionInUrl: false,
    },
  });

  return clientInstance;
}
