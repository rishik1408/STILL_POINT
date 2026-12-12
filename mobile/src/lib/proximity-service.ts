// ============================================================
// STILL POINT Mobile 100-Metre Proximity Detection & Local Alerts
// - Computes Haversine distance against open civic defects
// - Strictly excludes defects reported by the signed-in user
// - Enforces a 24-hour SQLite cooldown per defect (piams-offline.db)
// - Runs foreground Location.watchPositionAsync (Expo Go compatible)
//   and registers up to 20 background geofences in standalone APKs
// ============================================================

import { Platform } from 'react-native';
import Constants from 'expo-constants';
import * as Location from 'expo-location';
import * as Notifications from 'expo-notifications';
import * as SQLite from 'expo-sqlite';
import * as TaskManager from 'expo-task-manager';
import { extractCoordinates, fetchIssues } from '@/lib/data-service';
import type { SQLiteDatabaseLike } from '@/lib/offline-queue';
import { Issue } from '@/types';

const DB_NAME = 'piams-offline.db';
const EARTH_RADIUS_METERS = 6371000;
const ISSUES_REFRESH_MS = 5 * 60 * 1000;

export const PROXIMITY_RADIUS_METERS = 100;
export const PROXIMITY_COOLDOWN_MS = 24 * 60 * 60 * 1000;
export const PROXIMITY_GEOFENCE_TASK = 'STILL_POINT_PROXIMITY_GEOFENCE';
export const MAX_GEOFENCE_REGIONS = 20;
export const PROXIMITY_NOTIFICATION_CHANNEL_ID = 'still-point-proximity';

export interface NearbyIssueMatch {
  issue: Issue;
  distanceMeters: number;
}

export type ScheduleProximityNotificationFn = (
  input: Notifications.NotificationRequestInput
) => Promise<unknown>;

interface CooldownRow {
  issue_id: string;
  notified_at: number;
}

interface GeofenceTaskPayload {
  eventType?: Location.GeofencingEventType;
  region?: {
    identifier?: string;
    latitude?: number;
    longitude?: number;
    radius?: number;
  };
}

function toRadians(deg: number): number {
  return (deg * Math.PI) / 180;
}

/**
 * Great-circle Haversine distance in metres between two WGS-84 coordinates.
 */
export function calculateHaversineMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const dLat = toRadians(lat2 - lat1);
  const dLng = toRadians(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRadians(lat1)) *
      Math.cos(toRadians(lat2)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return EARTH_RADIUS_METERS * c;
}

/**
 * Extracts lat/lng from an Issue or its linked Asset geometry.
 */
export function resolveIssueCoordinates(
  issue: Issue
): { lat: number; lng: number } | null {
  if (typeof issue.lat === 'number' && typeof issue.lng === 'number') {
    return { lat: issue.lat, lng: issue.lng };
  }
  if (
    issue.asset &&
    typeof issue.asset.lat === 'number' &&
    typeof issue.asset.lng === 'number'
  ) {
    return { lat: issue.asset.lat, lng: issue.asset.lng };
  }
  return extractCoordinates(issue.geom) || extractCoordinates(issue.asset?.geom);
}

/**
 * Filters open civic defects within `radiusMeters`, strictly excluding any defect
 * reported by `currentUserId`, and sorts nearest-first.
 */
export function findEligibleNearbyIssues(
  userLat: number,
  userLng: number,
  issues: Issue[],
  currentUserId?: string | null,
  radiusMeters = PROXIMITY_RADIUS_METERS
): NearbyIssueMatch[] {
  const normalizedUser = currentUserId ? currentUserId.trim().toLowerCase() : null;
  const matches: NearbyIssueMatch[] = [];

  for (const issue of issues) {
    if (issue.status === 'Verified Closed') continue;

    if (normalizedUser && issue.reported_by) {
      if (issue.reported_by.trim().toLowerCase() === normalizedUser) {
        continue;
      }
    }

    const coords = resolveIssueCoordinates(issue);
    if (!coords) continue;

    const distanceMeters = calculateHaversineMeters(
      userLat,
      userLng,
      coords.lat,
      coords.lng
    );

    if (distanceMeters <= radiusMeters) {
      matches.push({ issue, distanceMeters });
    }
  }

  return matches.sort((a, b) => a.distanceMeters - b.distanceMeters);
}

/**
 * Safely reads `issueId` from a local notification payload.
 */
export function extractIssueIdFromNotificationData(data: unknown): string | null {
  if (!data || typeof data !== 'object') return null;
  const raw = (data as Record<string, unknown>).issueId;
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : null;
}

/**
 * SQLite persistence tracking per-issue 24-hour notification cooldowns.
 */
export class ProximityCooldownStore {
  private dbPromise: Promise<SQLiteDatabaseLike> | null = null;
  private readonly openDb: () => Promise<SQLiteDatabaseLike>;
  private readonly cooldownMs: number;

  constructor(options?: {
    openDb?: () => Promise<SQLiteDatabaseLike>;
    cooldownMs?: number;
  }) {
    this.openDb =
      options?.openDb ??
      (async () => SQLite.openDatabaseAsync(DB_NAME) as unknown as SQLiteDatabaseLike);
    this.cooldownMs = options?.cooldownMs ?? PROXIMITY_COOLDOWN_MS;
  }

  private async getDb(): Promise<SQLiteDatabaseLike> {
    if (!this.dbPromise) {
      this.dbPromise = (async () => {
        const db = await this.openDb();
        await db.execAsync(`
          CREATE TABLE IF NOT EXISTS proximity_notifications (
            issue_id TEXT PRIMARY KEY,
            notified_at INTEGER NOT NULL
          );
        `);
        return db;
      })();
    }
    return this.dbPromise;
  }

  async canNotify(issueId: string, nowMs = Date.now()): Promise<boolean> {
    const db = await this.getDb();
    const row = await db.getFirstAsync<CooldownRow>(
      `SELECT issue_id, notified_at FROM proximity_notifications WHERE issue_id = ?`,
      issueId
    );
    if (!row) return true;
    return nowMs - Number(row.notified_at) >= this.cooldownMs;
  }

  async recordNotified(issueId: string, nowMs = Date.now()): Promise<void> {
    const db = await this.getDb();
    await db.runAsync(
      `INSERT OR REPLACE INTO proximity_notifications (issue_id, notified_at) VALUES (?, ?)`,
      issueId,
      nowMs
    );
  }

  async pruneExpired(nowMs = Date.now()): Promise<void> {
    const db = await this.getDb();
    const cutoff = nowMs - this.cooldownMs;
    await db.runAsync(
      `DELETE FROM proximity_notifications WHERE notified_at < ?`,
      cutoff
    );
  }
}

export const proximityCooldownStore = new ProximityCooldownStore();

function buildImmediateTrigger(): Notifications.NotificationTriggerInput {
  return Platform.OS === 'android'
    ? { channelId: PROXIMITY_NOTIFICATION_CHANNEL_ID }
    : null;
}

async function defaultScheduleNotification(
  input: Notifications.NotificationRequestInput
): Promise<unknown> {
  return Notifications.scheduleNotificationAsync(input);
}

/**
 * Evaluates all open issues around `(userLat, userLng)` and fires immediate local
 * notifications for un-cooled defects within 100 metres.
 */
export async function checkProximityAndNotify(params: {
  userLat: number;
  userLng: number;
  issues: Issue[];
  currentUserId?: string | null;
  radiusMeters?: number;
  nowMs?: number;
  cooldownStore?: ProximityCooldownStore;
  scheduleNotification?: ScheduleProximityNotificationFn;
}): Promise<NearbyIssueMatch[]> {
  const {
    userLat,
    userLng,
    issues,
    currentUserId,
    radiusMeters = PROXIMITY_RADIUS_METERS,
    nowMs = Date.now(),
    cooldownStore = proximityCooldownStore,
    scheduleNotification = defaultScheduleNotification,
  } = params;

  const matches = findEligibleNearbyIssues(
    userLat,
    userLng,
    issues,
    currentUserId,
    radiusMeters
  );

  const notified: NearbyIssueMatch[] = [];

  for (const match of matches) {
    const allowed = await cooldownStore.canNotify(match.issue.id, nowMs);
    if (!allowed) continue;

    const roundedDistance = Math.max(1, Math.round(match.distanceMeters));
    await scheduleNotification({
      content: {
        title: 'Nearby Civic Defect',
        body: `Nearby defect reported ~${roundedDistance}m away — tap to submit a photo update`,
        data: {
          issueId: match.issue.id,
          category: match.issue.category,
          distanceMeters: roundedDistance,
        },
        sound: 'default',
      },
      trigger: buildImmediateTrigger(),
    });

    await cooldownStore.recordNotified(match.issue.id, nowMs);
    notified.push(match);
  }

  return notified;
}

/**
 * Returns true when running inside Expo Go where background geofencing is unavailable.
 */
export function isExpoGoRuntime(): boolean {
  const execEnv = (Constants as unknown as { executionEnvironment?: string }).executionEnvironment;
  const ownership = (Constants as unknown as { appOwnership?: string | null }).appOwnership;
  return execEnv === 'storeClient' || ownership === 'expo';
}

/**
 * Configures foreground notification behavior and Android notification channel.
 */
export async function configureProximityNotifications(): Promise<void> {
  try {
    if (typeof Notifications?.setNotificationHandler === 'function') {
      Notifications.setNotificationHandler({
        handleNotification: async () => ({
          shouldShowBanner: true,
          shouldShowList: true,
          shouldPlaySound: true,
          shouldSetBadge: false,
        }),
      });
    }

    if (
      Platform.OS === 'android' &&
      typeof Notifications?.setNotificationChannelAsync === 'function'
    ) {
      await Notifications.setNotificationChannelAsync(PROXIMITY_NOTIFICATION_CHANNEL_ID, {
        name: 'Nearby Defect Alerts',
        importance: Notifications.AndroidImportance.HIGH,
        vibrationPattern: [0, 250, 150, 250],
        lightColor: '#5E6F63',
      });
    }
  } catch (err) {
    console.warn('[proximity] notification channel setup warning:', err);
  }
}

// Guarded top-level TaskManager registration for standalone background geofence events.
try {
  if (typeof TaskManager?.defineTask === 'function') {
    TaskManager.defineTask<GeofenceTaskPayload>(
      PROXIMITY_GEOFENCE_TASK,
      async ({ data, error }) => {
        if (error || !data) return;
        if (data.eventType !== Location.GeofencingEventType.Enter) return;

        const issueId = data.region?.identifier?.trim();
        if (!issueId) return;

        const nowMs = Date.now();
        const allowed = await proximityCooldownStore.canNotify(issueId, nowMs);
        if (!allowed) return;

        await configureProximityNotifications();
        await defaultScheduleNotification({
          content: {
            title: 'Nearby Civic Defect',
            body: 'Nearby defect reported ~100m away — tap to submit a photo update',
            data: { issueId },
            sound: 'default',
          },
          trigger: buildImmediateTrigger(),
        });
        await proximityCooldownStore.recordNotified(issueId, nowMs);
      }
    );
  }
} catch {
  // Background TaskManager unavailable in Jest or restricted runtimes
}

/**
 * Registers background geofences for the nearest 20 open non-self defects in
 * standalone builds; gracefully skipped in Expo Go.
 */
export async function registerBackgroundGeofences(
  userLat: number,
  userLng: number,
  issues: Issue[],
  currentUserId?: string | null
): Promise<boolean> {
  try {
    if (isExpoGoRuntime()) return false;
    if (typeof TaskManager?.isAvailableAsync !== 'function') return false;

    const taskManagerAvailable = await TaskManager.isAvailableAsync();
    if (!taskManagerAvailable) return false;

    const currentBg = await Location.getBackgroundPermissionsAsync();
    let granted = currentBg.status === 'granted';
    if (!granted && currentBg.canAskAgain !== false) {
      const requestedBg = await Location.requestBackgroundPermissionsAsync();
      granted = requestedBg.status === 'granted';
    }
    if (!granted) return false;

    const normalizedUser = currentUserId ? currentUserId.trim().toLowerCase() : null;
    const candidates: Array<{ region: Location.LocationRegion; distanceMeters: number }> = [];

    for (const issue of issues) {
      if (issue.status === 'Verified Closed') continue;
      if (
        normalizedUser &&
        issue.reported_by &&
        issue.reported_by.trim().toLowerCase() === normalizedUser
      ) {
        continue;
      }
      const coords = resolveIssueCoordinates(issue);
      if (!coords) continue;

      const distanceMeters = calculateHaversineMeters(
        userLat,
        userLng,
        coords.lat,
        coords.lng
      );

      candidates.push({
        distanceMeters,
        region: {
          identifier: issue.id,
          latitude: coords.lat,
          longitude: coords.lng,
          radius: PROXIMITY_RADIUS_METERS,
          notifyOnEnter: true,
          notifyOnExit: false,
        },
      });
    }

    const nearestRegions = candidates
      .sort((a, b) => a.distanceMeters - b.distanceMeters)
      .slice(0, MAX_GEOFENCE_REGIONS)
      .map((item) => item.region);

    if (nearestRegions.length === 0) return false;

    await Location.startGeofencingAsync(PROXIMITY_GEOFENCE_TASK, nearestRegions);
    return true;
  } catch (err) {
    console.warn('[proximity] background geofence setup skipped:', err);
    return false;
  }
}

/**
 * Starts foreground 100m proximity monitoring (Expo Go compatible) and registers
 * standalone background geofences when permissions allow. Returns a cleanup handler.
 */
export function startProximityMonitoring(options: {
  currentUserId?: string | null;
}): () => void {
  let stopped = false;
  let locationSubscription: Location.LocationSubscription | null = null;
  let cachedIssues: Issue[] = [];
  let lastFetchMs = 0;

  const ensureIssuesFresh = async (): Promise<Issue[]> => {
    const now = Date.now();
    if (cachedIssues.length === 0 || now - lastFetchMs > ISSUES_REFRESH_MS) {
      cachedIssues = await fetchIssues();
      lastFetchMs = now;
    }
    return cachedIssues;
  };

  (async () => {
    try {
      await configureProximityNotifications();

      try {
        const perm = await Notifications.getPermissionsAsync();
        if (perm.status !== 'granted') {
          await Notifications.requestPermissionsAsync();
        }
      } catch {
        // Notification permission prompt unavailable
      }

      const fgPerm = await Location.requestForegroundPermissionsAsync();
      if (fgPerm.status !== 'granted' || stopped) {
        return;
      }

      const issues = await ensureIssuesFresh();
      await proximityCooldownStore.pruneExpired().catch(() => {});

      try {
        const currentPos = await Location.getCurrentPositionAsync({
          accuracy: Location.Accuracy.Balanced,
        });
        if (stopped) return;

        await checkProximityAndNotify({
          userLat: currentPos.coords.latitude,
          userLng: currentPos.coords.longitude,
          issues,
          currentUserId: options.currentUserId,
        });

        await registerBackgroundGeofences(
          currentPos.coords.latitude,
          currentPos.coords.longitude,
          issues,
          options.currentUserId
        );
      } catch {
        // Initial GPS fix unavailable; watchPositionAsync will retry on movement
      }

      if (stopped) return;

      locationSubscription = await Location.watchPositionAsync(
        {
          accuracy: Location.Accuracy.Balanced,
          distanceInterval: 20,
          timeInterval: 15000,
        },
        (position) => {
          if (stopped) return;
          ensureIssuesFresh()
            .then((latestIssues) => {
              if (stopped) return;
              return checkProximityAndNotify({
                userLat: position.coords.latitude,
                userLng: position.coords.longitude,
                issues: latestIssues,
                currentUserId: options.currentUserId,
              });
            })
            .catch(() => {});
        }
      );

      if (stopped && locationSubscription) {
        locationSubscription.remove();
        locationSubscription = null;
      }
    } catch (err) {
      console.warn('[proximity] monitoring startup warning:', err);
    }
  })();

  return () => {
    stopped = true;
    if (locationSubscription) {
      try {
        locationSubscription.remove();
      } catch {
        // Ignore cleanup errors
      }
      locationSubscription = null;
    }
  };
}
