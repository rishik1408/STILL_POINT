// ============================================================
// STILL POINT Mobile Reverse Geocoding (OpenStreetMap Nominatim)
// Uses mandatory custom User-Agent header + rounded-coordinate cache.
// Falls back cleanly to "Address pending sync" when offline.
// ============================================================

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

/**
 * Reverse-geocodes GPS coordinates via OpenStreetMap Nominatim with local caching.
 * Returns { address: 'Address pending sync', pending: true } when offline or unreachable.
 */
export async function reverseGeocodeNominatim(
  lat: number,
  lng: number,
  options?: { isOnline?: boolean; fetchImpl?: typeof fetch }
): Promise<ReverseGeocodeResult> {
  const key = makeCacheKey(lat, lng);
  const cached = addressCache.get(key);
  if (cached) {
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
    )}&lng=${encodeURIComponent(String(lng))}&zoom=18&addressdetails=1`;

    const response = await fetchFn(url, {
      method: 'GET',
      signal: controller.signal,
      headers: {
        'User-Agent': NOMINATIM_USER_AGENT,
        Accept: 'application/json',
      },
    });

    if (!response.ok) {
      return { address: ADDRESS_PENDING_LABEL, pending: true };
    }

    const json = (await response.json()) as Record<string, unknown>;
    const formatted = formatNominatimAddress(json);
    if (!formatted) {
      return { address: ADDRESS_PENDING_LABEL, pending: true };
    }

    addressCache.set(key, formatted);
    return { address: formatted, pending: false, fromCache: false };
  } catch {
    return { address: ADDRESS_PENDING_LABEL, pending: true };
  } finally {
    clearTimeout(timeoutId);
  }
}
