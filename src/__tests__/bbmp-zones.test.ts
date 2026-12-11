import { describe, it, expect } from 'vitest';
import {
  BBMP_8_AUTHORITIES,
  BBMP_ZONE_METADATA,
  isPointInZonePolygon,
  resolveBBMPZone,
} from '@/lib/bbmp-zones';
import { MOCK_ASSETS, MOCK_ISSUES } from '@/lib/mock-data';
import { draftAuthorityNotice } from '@/lib/ai-service';

describe('Bengaluru 8-Zone BBMP Spatial Mapping & Point-in-Polygon Routing', () => {
  it('defines all 8 official BBMP zones with closed, non-overlapping GeoJSON polygons', () => {
    const shortNames = BBMP_ZONE_METADATA.map((z) => z.shortName).sort();
    expect(shortNames).toEqual([
      'Bommanahalli',
      'Dasarahalli',
      'East',
      'Mahadevapura',
      'Rajarajeshwari Nagar',
      'South',
      'West',
      'Yelahanka',
    ]);

    // Every polygon ring must be closed and have strictly positive CCW area
    for (const zone of BBMP_ZONE_METADATA) {
      const poly = zone.authority.ward_polygon as { type: string; coordinates: number[][][] };
      expect(poly.type).toBe('Polygon');
      const ring = poly.coordinates[0];
      expect(ring.length).toBeGreaterThanOrEqual(4);
      expect(ring[0]).toEqual(ring[ring.length - 1]);

      let area = 0;
      for (let i = 0; i < ring.length - 1; i++) {
        area += ring[i][0] * ring[i + 1][1] - ring[i + 1][0] * ring[i][1];
      }
      expect(area / 2).toBeGreaterThan(0);
    }

    // Verify zero overlaps across a 60x60 grid over Greater Bengaluru
    let overlaps = 0;
    for (let r = 0; r <= 60; r++) {
      const lat = 12.835 + (13.145 - 12.835) * (r / 60);
      for (let c = 0; c <= 60; c++) {
        const lng = 77.445 + (77.785 - 77.445) * (c / 60);
        const hits = BBMP_8_AUTHORITIES.filter((auth) =>
          isPointInZonePolygon(lng, lat, auth.ward_polygon)
        );
        if (hits.length > 1) overlaps++;
      }
    }
    expect(overlaps).toBe(0);
  });

  it.each([
    ['Kengeri', 12.9077, 77.482, 'Rajarajeshwari Nagar'],
    ['Rajarajeshwari Nagar', 12.9279, 77.5194, 'Rajarajeshwari Nagar'],
    ['Nagarbhavi', 12.958, 77.505, 'Rajarajeshwari Nagar'],
    ['Whitefield', 12.9698, 77.75, 'Mahadevapura'],
    ['Marathahalli', 12.9569, 77.6983, 'Mahadevapura'],
    ['Bellandur ORR', 12.9304, 77.6784, 'Mahadevapura'],
    ['Indiranagar', 12.9719, 77.6412, 'East'],
    ['MG Road / Vidhana Soudha', 12.9716, 77.5946, 'East'],
    ['Jayanagar', 12.9279, 77.5838, 'South'],
    ['Koramangala', 12.9352, 77.6245, 'South'],
    ['Yelahanka', 13.1007, 77.5963, 'Yelahanka'],
    ['Jakkur', 13.0785, 77.606, 'Yelahanka'],
    ['Bommanahalli', 12.901, 77.6189, 'Bommanahalli'],
    ['HSR Layout', 12.9116, 77.6389, 'Bommanahalli'],
    ['Dasarahalli', 13.0448, 77.5126, 'Dasarahalli'],
    ['Peenya', 13.03, 77.52, 'Dasarahalli'],
    ['Malleshwaram', 13.0031, 77.5712, 'West'],
    ['Vijayanagar', 12.9719, 77.533, 'West'],
  ])(
    'routes %s (%f, %f) deterministically to BBMP %s Zone',
    (_landmark, lat, lng, expectedZone) => {
      const matched = resolveBBMPZone(lat, lng, BBMP_8_AUTHORITIES);
      expect(matched.ward_name).toContain(expectedZone);

      // Must match strictly inside the polygon (not merely centroid fallback)
      expect(isPointInZonePolygon(lng, lat, matched.ward_polygon)).toBe(true);
    }
  );

  it('populates 16 Bengaluru places (2 per BBMP zone) with verified local images and zero stock URLs', () => {
    expect(MOCK_ASSETS).toHaveLength(16);

    const perZoneCounts: Record<string, number> = {};
    for (const asset of MOCK_ASSETS) {
      expect(asset.photo_url).toMatch(/^\/images\/bengaluru\/.+\.jpg$/);
      expect(asset.lat).toBeDefined();
      expect(asset.lng).toBeDefined();

      const matched = resolveBBMPZone(asset.lat!, asset.lng!, BBMP_8_AUTHORITIES);
      expect(matched.id).toBe(asset.authority_id);
      expect(isPointInZonePolygon(asset.lng!, asset.lat!, matched.ward_polygon)).toBe(true);

      perZoneCounts[matched.id] = (perZoneCounts[matched.id] || 0) + 1;
    }

    expect(Object.keys(perZoneCounts)).toHaveLength(8);
    for (const count of Object.values(perZoneCounts)) {
      expect(count).toBe(2);
    }

    for (const issue of MOCK_ISSUES) {
      for (const m of issue.media || []) {
        expect(m.file_url).not.toContain('unsplash.com');
        expect(m.file_url).toMatch(/^\/images\/bengaluru\/.+\.jpg$/);
      }
    }
  });

  it('dynamically generates authority notices reflecting category, summary, and citizen notes', () => {
    const notice = draftAuthorityNotice(
      {
        id: 'test-notice-001',
        asset_id: MOCK_ASSETS[0].id,
        reported_by: null,
        authority_id: MOCK_ASSETS[0].authority_id,
        category: 'Damaged Bus Shelter',
        severity: 4,
        status: 'Reported',
        ai_raw_json: {
          defect_category: 'Damaged Bus Shelter',
          severity: 4,
          confidence: 0.94,
          technical_summary: 'Roof beam bent over main commuter waiting bench.',
          suggested_action: 'Replace polycarbonate canopy sheet.',
          detections: [{ label: 'damaged bench', mapped_category: 'Damaged Bus Shelter', confidence: 0.94, severity: 4, source: 'qwen3_vl' }],
        },
        human_final_json: null,
        sla_due_at: null,
        escalation_count: 0,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
        lat: 12.9857,
        lng: 77.6057,
      },
      BBMP_8_AUTHORITIES[0],
      MOCK_ASSETS[0],
      { userNote: 'Water leaking onto commuters near Bay 2.' }
    );

    expect(notice.subject).toContain('Damaged Bus Shelter');
    expect(notice.subject).not.toContain('Broken Footpath Slab');
    expect(notice.body).toContain('Roof beam bent over main commuter waiting bench.');
    expect(notice.body).toContain('Water leaking onto commuters near Bay 2.');
    expect(notice.body).toContain('Shivajinagar BMTC Bus Station');
    expect(notice.body).toContain('damaged bench');
  });
});
