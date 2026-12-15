// ============================================================
// Jest Unit & Security Tests: STILL POINT Mobile Hardening
// Covers:
//   - 5-minute foreground & background inactivity auto-logout
//   - Activity timer reset & short background return persistence
//   - WebView XSS payload escaping & navigation allowlists
//   - Raster image upload magic-byte & MIME validation
//   - Canonical UUID sanitization for deep links
//   - Nominatim reverse-geocoding 'lon=' parameter fix
// ============================================================

import {
  INACTIVITY_TIMEOUT_MS,
  InactivitySessionController,
  SESSION_EXPIRED_NOTICE,
} from '@/context/AuthContext';
import { clearGeocodeCache, reverseGeocodeNominatim } from '@/lib/geocoding';
import {
  buildLeafletMapHtml,
  serializeMapData,
} from '@/lib/leaflet-map-html';
import {
  escapeHtml,
  isAllowedWebViewUrl,
  MAX_IMAGE_UPLOAD_BYTES,
  sanitizeDeepLinkIssueId,
  sanitizeForInlineScriptJson,
  validateRasterImageUpload,
} from '@/lib/security';
import {
  clearLastActiveAt,
  LAST_ACTIVE_AT_KEY,
  loadLastActiveAt,
  purgeAllAuthSecureStore,
  saveLastActiveAt,
  type SecureStorageDriver,
} from '@/lib/supabase';
import { buildWatermarkCanvasHtml } from '@/lib/watermark-canvas-html';
import { Asset, Authority, Issue } from '@/types';

function createMemorySecureStore(
  initial: Array<[string, string]> = []
): { store: Map<string, string>; driver: SecureStorageDriver } {
  const store = new Map<string, string>(initial);
  const driver: SecureStorageDriver = {
    getItemAsync: async (k) => store.get(k) ?? null,
    setItemAsync: async (k, v) => {
      store.set(k, v);
    },
    deleteItemAsync: async (k) => {
      store.delete(k);
    },
  };
  return { store, driver };
}

describe('Mobile Security Hardening & 5-Minute Inactivity Auto-Logout', () => {
  afterEach(() => {
    jest.useRealTimers();
    clearGeocodeCache();
  });

  it('keeps the user authenticated when returning from background within 5 minutes', async () => {
    jest.useFakeTimers();
    let currentTime = 1_700_000_000_000;
    const { store, driver } = createMemorySecureStore([
      ['sp_auth_tracked_keys', JSON.stringify(['sb-proj-auth-token'])],
      ['sb-proj-auth-token', 'active-jwt-token'],
    ]);
    const signOut = jest.fn(async () => {});
    const onSessionExpired = jest.fn();

    const controller = new InactivitySessionController({
      timeoutMs: INACTIVITY_TIMEOUT_MS,
      now: () => currentTime,
      persistLastActiveAt: (ts) => saveLastActiveAt(ts, driver),
      readLastActiveAt: () => loadLastActiveAt(driver),
      clearLastActiveAt: () => clearLastActiveAt(driver),
      signOut,
      purgeSecureStore: () => purgeAllAuthSecureStore(driver),
      onSessionExpired,
    });

    controller.start(currentTime);
    await controller.handleAppStateChange('background');
    expect(store.get(LAST_ACTIVE_AT_KEY)).toBe(String(currentTime));
    expect(signOut).not.toHaveBeenCalled();

    // Return after 2 minutes (< 5 minutes)
    currentTime += 2 * 60 * 1000;
    const expired = await controller.handleAppStateChange('active');
    expect(expired).toBe(false);
    expect(signOut).not.toHaveBeenCalled();
    expect(onSessionExpired).not.toHaveBeenCalled();
    expect(store.get('sb-proj-auth-token')).toBe('active-jwt-token');

    controller.stop();
  });

  it('signs out, clears SecureStore, and redirects after >= 5 minutes in background', async () => {
    jest.useFakeTimers();
    let currentTime = 1_700_000_000_000;
    const { store, driver } = createMemorySecureStore([
      ['sp_auth_tracked_keys', JSON.stringify(['sb-proj-auth-token'])],
      ['sb-proj-auth-token', 'stale-jwt-token'],
    ]);
    const signOut = jest.fn(async () => {});
    const onSessionExpired = jest.fn();

    const controller = new InactivitySessionController({
      timeoutMs: INACTIVITY_TIMEOUT_MS,
      now: () => currentTime,
      persistLastActiveAt: (ts) => saveLastActiveAt(ts, driver),
      readLastActiveAt: () => loadLastActiveAt(driver),
      clearLastActiveAt: () => clearLastActiveAt(driver),
      signOut,
      purgeSecureStore: () => purgeAllAuthSecureStore(driver),
      onSessionExpired,
    });

    controller.start(currentTime);
    await controller.handleAppStateChange('background');

    // Return after exactly 5 minutes (300,000 ms)
    currentTime += INACTIVITY_TIMEOUT_MS;
    const expired = await controller.handleAppStateChange('active');

    expect(expired).toBe(true);
    expect(signOut).toHaveBeenCalledTimes(1);
    expect(onSessionExpired).toHaveBeenCalledWith(SESSION_EXPIRED_NOTICE);
    expect(store.size).toBe(0);
  });

  it('expires foreground session after 5 minutes of inactivity and resets timer on user interaction', async () => {
    jest.useFakeTimers();
    let currentTime = 1_700_000_000_000;
    const { store, driver } = createMemorySecureStore([
      ['sp_auth_tracked_keys', JSON.stringify(['sb-proj-auth-token'])],
      ['sb-proj-auth-token', 'foreground-jwt'],
    ]);
    const signOut = jest.fn(async () => {});
    const onSessionExpired = jest.fn();

    const controller = new InactivitySessionController({
      timeoutMs: INACTIVITY_TIMEOUT_MS,
      now: () => currentTime,
      persistLastActiveAt: (ts) => saveLastActiveAt(ts, driver),
      readLastActiveAt: () => loadLastActiveAt(driver),
      clearLastActiveAt: () => clearLastActiveAt(driver),
      signOut,
      purgeSecureStore: () => purgeAllAuthSecureStore(driver),
      onSessionExpired,
    });

    controller.start(currentTime);

    // Advance 4 minutes and record user interaction -> resets countdown to full 5 min
    currentTime += 4 * 60 * 1000;
    await jest.advanceTimersByTimeAsync(4 * 60 * 1000);
    expect(signOut).not.toHaveBeenCalled();

    controller.recordActivity();

    // Advance another 4 minutes (8 minutes total, only 4 since interaction) -> still signed in
    currentTime += 4 * 60 * 1000;
    await jest.advanceTimersByTimeAsync(4 * 60 * 1000);
    expect(signOut).not.toHaveBeenCalled();
    expect(onSessionExpired).not.toHaveBeenCalled();

    // Advance final 1 minute (5 minutes since last interaction) -> triggers auto-logout
    currentTime += 60 * 1000;
    await jest.advanceTimersByTimeAsync(60 * 1000);

    expect(signOut).toHaveBeenCalledTimes(1);
    expect(onSessionExpired).toHaveBeenCalledWith(SESSION_EXPIRED_NOTICE);
    expect(store.size).toBe(0);
  });

  it('purges all tracked and chunked session tokens plus lastActiveAt from SecureStore', async () => {
    const { store, driver } = createMemorySecureStore([
      ['sp_auth_tracked_keys', JSON.stringify(['sb-proj-auth-token'])],
      ['sb-proj-auth-token__chunks', '2'],
      ['sb-proj-auth-token__chunk_0', 'part0'],
      ['sb-proj-auth-token__chunk_1', 'part1'],
      ['sb-proj-auth-token', 'part0part1'],
      [LAST_ACTIVE_AT_KEY, '1700000000000'],
    ]);

    await purgeAllAuthSecureStore(driver);

    expect(store.size).toBe(0);
  });

  it('escapes HTML & script breakout payloads in Leaflet map and Watermark canvas HTML', () => {
    const xssPayload = '</script><img src=x onerror=alert(1)>';
    expect(escapeHtml(xssPayload)).not.toContain('<');
    expect(escapeHtml(xssPayload)).not.toContain('>');

    const inlineSafe = sanitizeForInlineScriptJson({ text: xssPayload });
    expect(inlineSafe).not.toContain('</script>');
    expect(inlineSafe).toContain('\\u003c/script\\u003e');

    const assets: Asset[] = [
      {
        id: 'b1000000-0000-0000-0000-000000000001',
        name: xssPayload,
        asset_type: 'bus_stop',
        geom: { type: 'Point', coordinates: [77.5946, 12.9716] },
        condition_score: 55,
        status: 'Needs Repair',
        authority_id: 'a1000000-0000-0000-0000-000000000001',
        lat: 12.9716,
        lng: 77.5946,
        created_at: new Date().toISOString(),
      },
    ];
    const issues: Issue[] = [
      {
        id: 'c1000000-0000-0000-0000-000000000001',
        asset_id: assets[0].id,
        reported_by: null,
        authority_id: 'a1000000-0000-0000-0000-000000000001',
        category: xssPayload as Issue['category'],
        severity: 4,
        status: 'Reported',
        ai_raw_json: null,
        human_final_json: null,
        sla_due_at: null,
        escalation_count: 0,
        lat: 12.9716,
        lng: 77.5946,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      },
    ];
    const auths: Authority[] = [];

    const serialized = serializeMapData(assets, issues, auths);
    expect(serialized.assets[0].name).not.toContain('<script>');
    expect(serialized.issues[0].category).not.toContain('<img');

    const mapHtml = buildLeafletMapHtml([12.9716, 77.5946], 12, 'test"</script>');
    expect(mapHtml).not.toContain('"</script>');
    expect(mapHtml).toContain('function esc(');

    const watermarkHtml = buildWatermarkCanvasHtml({
      photoDataUri: 'data:image/jpeg;base64,/9j/4AAQ',
      miniMapUrl: 'https://a.basemaps.cartocdn.com/rastertiles/voyager/16/1/1.png',
      miniMapFallbackUrl: 'https://tile.openstreetmap.org/16/1/1.png',
      lat: 12.9716,
      lng: 77.5946,
      address: xssPayload,
      timestamp: '2026-12-14',
      isOffline: false,
    });
    expect(watermarkHtml).not.toContain('</script><img');
  });

  it('enforces WebView URL allowlists and blocks javascript:/file:/external schemes', () => {
    expect(isAllowedWebViewUrl('about:blank', 'map')).toBe(true);
    expect(isAllowedWebViewUrl('data:text/html;charset=utf-8,hello', 'map')).toBe(true);
    expect(
      isAllowedWebViewUrl('https://a.basemaps.cartocdn.com/rastertiles/voyager/12/1/1.png', 'map')
    ).toBe(true);
    expect(isAllowedWebViewUrl('https://tile.openstreetmap.org/12/1/1.png', 'watermark')).toBe(
      true
    );

    expect(isAllowedWebViewUrl('javascript:alert(1)', 'map')).toBe(false);
    expect(isAllowedWebViewUrl('file:///data/local/tmp/exploit.html', 'map')).toBe(false);
    expect(isAllowedWebViewUrl('http://tile.openstreetmap.org/12/1/1.png', 'map')).toBe(false);
    expect(isAllowedWebViewUrl('https://evil.example.com/phish', 'watermark')).toBe(false);
  });

  it('validates raster image uploads and rejects .svg, .xml, spoofed JPEG, and oversized files', () => {
    const validJpeg = validateRasterImageUpload({
      uri: 'file:///cache/photo.jpg',
      byteLength: 2048,
      headerBytes: new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]),
    });
    expect(validJpeg.valid).toBe(true);
    expect(validJpeg.mimeType).toBe('image/jpeg');

    const validPng = validateRasterImageUpload({
      uri: 'file:///cache/photo.png',
      byteLength: 4096,
      headerBytes: new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    });
    expect(validPng.valid).toBe(true);
    expect(validPng.mimeType).toBe('image/png');

    expect(validateRasterImageUpload({ uri: 'file:///cache/evil.svg' }).valid).toBe(false);
    expect(validateRasterImageUpload({ uri: 'file:///cache/config.xml' }).valid).toBe(false);
    expect(
      validateRasterImageUpload({
        uri: 'file:///cache/photo.jpg',
        mimeType: 'image/svg+xml',
      }).valid
    ).toBe(false);

    // SVG payload disguised with .jpg extension must fail magic-byte check
    const svgBytes = Uint8Array.from(
      Array.from('<svg onload="alert(1)">').map((c) => c.charCodeAt(0))
    );
    expect(
      validateRasterImageUpload({
        uri: 'file:///cache/spoof.jpg',
        byteLength: svgBytes.length,
        headerBytes: svgBytes,
      }).valid
    ).toBe(false);

    expect(
      validateRasterImageUpload({
        uri: 'file:///cache/huge.jpg',
        byteLength: MAX_IMAGE_UPLOAD_BYTES + 1,
        headerBytes: new Uint8Array([0xff, 0xd8, 0xff, 0xe0]),
      }).valid
    ).toBe(false);
  });

  it('sanitizes deep-link issue IDs strictly against canonical UUID format', () => {
    expect(sanitizeDeepLinkIssueId('c1000000-0000-0000-0000-000000000001')).toBe(
      'c1000000-0000-0000-0000-000000000001'
    );
    expect(sanitizeDeepLinkIssueId("'; DROP TABLE issues; --")).toBeNull();
    expect(sanitizeDeepLinkIssueId('../../etc/passwd')).toBeNull();
    expect(sanitizeDeepLinkIssueId('<script>alert(1)</script>')).toBeNull();
  });

  it('queries Nominatim using lon= (not lng=) so addresses resolve instead of staying pending', async () => {
    let requestedUrl = '';
    const mockFetch = jest.fn(async (url: RequestInfo | URL) => {
      requestedUrl = String(url);
      return {
        ok: true,
        json: async () => ({
          address: {
            road: 'MG Road',
            suburb: 'Shivajinagar',
            city: 'Bengaluru',
            postcode: '560001',
          },
        }),
      } as unknown as Response;
    });

    const result = await reverseGeocodeNominatim(12.9756, 77.6066, {
      isOnline: true,
      fetchImpl: mockFetch,
    });

    expect(requestedUrl).toContain('lat=12.9756');
    expect(requestedUrl).toContain('&lon=77.6066');
    expect(requestedUrl).not.toContain('&lng=');
    expect(result.pending).toBe(false);
    expect(result.address).toContain('MG Road');
  });
});
