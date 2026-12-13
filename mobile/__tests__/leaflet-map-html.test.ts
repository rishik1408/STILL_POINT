// ============================================================
// Jest Unit Tests: CARTO Basemap Key Injection & OSM Fallback
// Verifies mobile/src/lib/leaflet-map-html.ts
// ============================================================

import {
  buildCartoTileUrl,
  buildLeafletMapHtml,
  buildStaticMiniMapTileUrls,
  OSM_FALLBACK_TILE_URL,
} from '@/lib/leaflet-map-html';

describe('CARTO Basemaps API Key & Leaflet Fallback', () => {
  it('appends ?key= to CARTO Voyager tile URL when API key is provided', () => {
    const url = buildCartoTileUrl('test_carto_key_123');
    expect(url).toBe(
      'https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}.png?key=test_carto_key_123'
    );
  });

  it('omits ?key= cleanly when API key is blank', () => {
    const url = buildCartoTileUrl('');
    expect(url).toBe(
      'https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}.png'
    );
  });

  it('generates Leaflet HTML with CARTO key, mandatory attribution, and OSM tileerror fallback', () => {
    const html = buildLeafletMapHtml([12.9716, 77.5946], 12, 'test_carto_key_456');

    expect(html).toContain('basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}.png?key=test_carto_key_456');
    expect(html).toContain('OpenStreetMap');
    expect(html).toContain('CARTO');
    expect(html).toContain("cartoLayer.on('tileerror'");
    expect(html).toContain(OSM_FALLBACK_TILE_URL);
    expect(html).toContain('12.9716, 77.5946');
  });

  it('builds static CARTO mini-map URL with ?key= and OSM fallback for Bengaluru coords', () => {
    const urls = buildStaticMiniMapTileUrls(12.9716, 77.5946, 16, 'mini_key_789');

    expect(urls.primaryUrl).toMatch(
      /^https:\/\/a\.basemaps\.cartocdn\.com\/rastertiles\/voyager\/16\/\d+\/\d+\.png\?key=mini_key_789$/
    );
    expect(urls.fallbackUrl).toMatch(
      /^https:\/\/tile\.openstreetmap\.org\/16\/\d+\/\d+\.png$/
    );
  });

  it('includes live pulsing blue user location marker and recenter handlers in Leaflet HTML', () => {
    const html = buildLeafletMapHtml([12.9716, 77.5946], 12, 'test_key');

    expect(html).toContain('window.updateUserLocation');
    expect(html).toContain('window.centerOnUser');
    expect(html).toContain('.sp-user-pulse');
    expect(html).toContain('#2563EB');
  });
});
