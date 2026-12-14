// ============================================================
// Jest Unit & Security Tests: STILL POINT Mobile Hardening
// Covers:
//   - Auto-logout & SecureStore purge on AppState -> 'background'
//   - WebView XSS payload escaping & navigation allowlists
//   - Raster image upload magic-byte & MIME validation
//   - Canonical UUID sanitization for deep links
//   - Nominatim reverse-geocoding 'lon=' parameter fix
// ============================================================

import { handleAppStateLogout } from '@/context/AuthContext';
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
import { purgeAllAuthSecureStore } from '@/lib/supabase';
import { buildWatermarkCanvasHtml } from '@/lib/watermark-canvas-html';
import { Asset, Authority, Issue } from '@/types';

describe('Mobile Security Hardening & Session Auto-Logout', () => {
  afterEach(() => {
    clearGeocodeCache();
  });

  it('triggers signOut, SecureStore purge, and nav callback on AppState -> background', async () => {
    const signOut = jest.fn(async () => {});
    const purgeSecureStore = jest.fn(async () => {});
    const onLoggedOut = jest.fn();

    const activeRes = await handleAppStateLogout('active', {
      signOut,
      purgeSecureStore,
      onLoggedOut,
    });
    expect(activeRes).toBe(false);
    expect(signOut).not.toHaveBeenCalled();

    const bgRes = await handleAppStateLogout('background', {
      signOut,
      purgeSecureStore,
      onLoggedOut,
    });
    expect(bgRes).toBe(true);
    expect(signOut).toHaveBeenCalledTimes(1);
    expect(purgeSecureStore).toHaveBeenCalledTimes(1);
    expect(onLoggedOut).toHaveBeenCalledTimes(1);
  });

  it('purges all tracked and chunked session tokens from SecureStore', async () => {
    const store = new Map<string, string>([
      ['sp_auth_tracked_keys', JSON.stringify(['sb-proj-auth-token'])],
      ['sb-proj-auth-token__chunks', '2'],
      ['sb-proj-auth-token__chunk_0', 'part0'],
      ['sb-proj-auth-token__chunk_1', 'part1'],
      ['sb-proj-auth-token', 'part0part1'],
    ]);

    await purgeAllAuthSecureStore({
      getItemAsync: async (k) => store.get(k) ?? null,
      setItemAsync: async (k, v) => {
        store.set(k, v);
      },
      deleteItemAsync: async (k) => {
        store.delete(k);
      },
    });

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
