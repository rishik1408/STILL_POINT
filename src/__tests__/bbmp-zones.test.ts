import { describe, it, expect } from 'vitest';
import {
  BBMP_8_AUTHORITIES,
  BBMP_ZONE_METADATA,
  isPointInZonePolygon,
  resolveBBMPZone,
} from '@/lib/bbmp-zones';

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
});
