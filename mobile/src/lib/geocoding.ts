// ============================================================
// STILL POINT Mobile Reverse Geocoding (OpenStreetMap Nominatim)
// Uses mandatory custom User-Agent header + rounded-coordinate cache.
// Fixes Nominatim `lon=` parameter and falls back to native OS geocoding
// when online so addresses resolve cleanly instead of staying pending.
// ============================================================

import * as Location from 'expo-location';

export const ADDRESS_PENDING_LABEL = 'Address pending sync';
export const NOMINATIM_USER_AGENT =
  'STILL-POINT-PIAMS-Mobile/1.0 (civic-infrastructure-monitoring)';

export interface ReverseGeocodeResult {
  address: string;
  pending: boolean;
  fromCache?: boolean;
}

const addressCache = new Map<string, string>();

function makeCacheKey(lat: number, lng: number): string {
  // ~11m grid precision prevents redundant Nominatim hits at the same defect site
  return `${lat.toFixed(4)},${lng.toFixed(4)}`;
}

export function clearGeocodeCache(): void {
  addressCache.clear();
}

/**
 * Formats a Nominatim JSON address payload into a concise street banner string.
 */
export function formatNominatimAddress(payload: Record<string, unknown>): string {
  const addr = payload.address as Record<string, unknown> | undefined;
  if (addr && typeof addr === 'object') {
    const road =
      (addr.road as string) ||
      (addr.pedestrian as string) ||
      (addr.footway as string) ||
      (addr.neighbourhood as string) ||
      '';
    const area =
      (addr.suburb as string) ||
      (addr.city_district as string) ||
      (addr.quarter as string) ||
      '';
    const city =
      (addr.city as string) ||
      (addr.town as string) ||
      (addr.state_district as string) ||
      'Bengaluru';
    const postcode = (addr.postcode as string) || '';

    const parts = [road, area, city, postcode].filter(
      (p) => typeof p === 'string' && p.trim().length > 0
    );
    if (parts.length > 0) {
      return parts.join(', ');
    }
  }

  if (typeof payload.display_name === 'string' && payload.display_name.trim()) {
    return payload.display_name
      .split(',')
      .slice(0, 3)
      .map((s) => s.trim())
      .join(', ');
  }

  return '';
}

async function fallbackNativeReverseGeocode(
  lat: number,
  lng: number
): Promise<string> {
  try {
    if (typeof Location?.reverseGeocodeAsync !== 'function') return '';
    const items = await Location.reverseGeocodeAsync({
      latitude: lat,
      longitude: lng,
    });
    const first = items?.[0];
    if (!first) return '';
    const parts = [
      first.street || first.name,
      first.district || first.subregion,
      first.city || first.region,
      first.postalCode,
    ].filter((p): p is string => typeof p === 'string' && p.trim().length > 0);
    return Array.from(new Set(parts.map((p) => p.trim()))).join(', ');
  } catch {
    return '';
  }
}

/**
 * Reverse-geocodes GPS coordinates via OpenStreetMap Nominatim (`lat` + `lon`)
 * with local caching and native OS fallback.
 * Returns { address: 'Address pending sync', pending: true } when offline or unreachable.
 */
export async function reverseGeocodeNominatim(
  lat: number,
  lng: number,
  options?: { isOnline?: boolean; fetchImpl?: typeof fetch }
): Promise<ReverseGeocodeResult> {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    return { address: ADDRESS_PENDING_LABEL, pending: true };
  }

  const key = makeCacheKey(lat, lng);
  const cached = addressCache.get(key);
  if (cached && cached !== ADDRESS_PENDING_LABEL) {
    return { address: cached, pending: false, fromCache: true };
  }

  if (options?.isOnline === false) {
    return { address: ADDRESS_PENDING_LABEL, pending: true };
  }

  const fetchFn = options?.fetchImpl ?? fetch;
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 5000);

  try {
    const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(
      String(lat)
    )}&lon=${encodeURIComponent(String(lng))}&zoom=18&addressdetails=1`;

    const response = await fetchFn(url, {
      method: 'GET',
      signal: controller.signal,
      headers: {
        'User-Agent': NOMINATIM_USER_AGENT,
        Accept: 'application/json',
      },
    });

    if (response.ok) {
      const json = (await response.json()) as Record<string, unknown>;
      const formatted = formatNominatimAddress(json);
      if (formatted && formatted !== ADDRESS_PENDING_LABEL) {
        addressCache.set(key, formatted);
        return { address: formatted, pending: false, fromCache: false };
      }
    }
  } catch {
    // Fall through to native fallback below
  } finally {
    clearTimeout(timeoutId);
  }

  // Only invoke native OS geocoder in runtime (never during fetchImpl unit tests)
  if (!options?.fetchImpl) {
    const nativeAddr = await fallbackNativeReverseGeocode(lat, lng);
    if (nativeAddr && nativeAddr !== ADDRESS_PENDING_LABEL) {
      addressCache.set(key, nativeAddr);
      return { address: nativeAddr, pending: false, fromCache: false };
    }
  }

  return { address: ADDRESS_PENDING_LABEL, pending: true };
}
