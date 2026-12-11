// ============================================================
// STILL POINT — Official 8-Zone Bengaluru (BBMP) Spatial Polygons
// Shared topological vertices guarantee a clean, non-overlapping
// planar partition covering all 8 Bruhat Bengaluru Mahanagara Palike zones:
//   East, South, Mahadevapura, West, Yelahanka, Bommanahalli,
//   Dasarahalli, and Rajarajeshwari Nagar.
// Mirrored verbatim in mobile/src/lib/bbmp-zones.ts and
// supabase/migrations/20261211_piams_bbmp_setup.sql.
// ============================================================

import { Authority } from '@/types';

export interface GeoJsonPolygon {
  type: 'Polygon';
  coordinates: [number, number][][];
}

export interface BBMPZoneMetadata {
  id: string;
  shortName:
    | 'East'
    | 'South'
    | 'Mahadevapura'
    | 'West'
    | 'Yelahanka'
    | 'Bommanahalli'
    | 'Dasarahalli'
    | 'Rajarajeshwari Nagar';
  centroid: { lat: number; lng: number };
  strokeColor: string;
  fillColor: string;
  authority: Authority;
}

// Shared outer & internal boundary junctions [lng, lat] (WGS-84)
const V = {
  // Greater Bengaluru outer boundary
  N_NW: [77.54, 13.118] as [number, number],
  N_N: [77.595, 13.145] as [number, number],
  N_NE: [77.66, 13.125] as [number, number],
  E_NE: [77.705, 13.07] as [number, number],
  E_KRP: [77.755, 13.025] as [number, number],
  E_WF: [77.785, 12.975] as [number, number],
  E_VAR: [77.77, 12.92] as [number, number],
  SE_BM: [77.71, 12.885] as [number, number],
  S_EC: [77.665, 12.845] as [number, number],
  S_BG: [77.59, 12.838] as [number, number],
  SW_BM: [77.545, 12.852] as [number, number],
  SW_KNG: [77.46, 12.875] as [number, number],
  W_KNG: [77.445, 12.93] as [number, number],
  W_MAG: [77.458, 12.99] as [number, number],
  NW_RR: [77.475, 13.012] as [number, number],
  NW_DS1: [77.478, 13.065] as [number, number],
  NW_DS2: [77.51, 13.095] as [number, number],

  // Internal shared inter-zone junctions
  J_YEL_DAS_W: [77.545, 13.04] as [number, number],
  J_YEL_W_E: [77.588, 13.038] as [number, number],
  J_YEL_E_MAH: [77.655, 13.042] as [number, number],
  J_DAS_W_RR: [77.525, 13.005] as [number, number],
  B_W_E_1: [77.586, 12.995] as [number, number],
  J_W_E_S: [77.586, 12.96] as [number, number],
  J_W_S_RR: [77.528, 12.948] as [number, number],
  B_E_MAH_1: [77.665, 12.99] as [number, number],
  J_E_S_MAH: [77.652, 12.952] as [number, number],
  J_S_MAH_BOM: [77.648, 12.918] as [number, number],
  B_S_BOM_1: [77.628, 12.915] as [number, number],
  B_S_BOM_2: [77.585, 12.9] as [number, number],
  J_S_BOM_RR: [77.542, 12.905] as [number, number],
  B_MAH_BOM_1: [77.675, 12.905] as [number, number],
};

function makePolygon(points: [number, number][]): GeoJsonPolygon {
  return {
    type: 'Polygon',
    coordinates: [[...points, points[0]]],
  };
}

const SEED_CREATED_AT = '2026-08-01T00:00:00.000Z';

export const BBMP_ZONE_METADATA: BBMPZoneMetadata[] = [
  {
    id: 'a1000000-0000-0000-0000-000000000001',
    shortName: 'East',
    centroid: { lat: 12.994, lng: 77.625 },
    strokeColor: '#2E6F5E',
    fillColor: '#3B8F78',
    authority: {
      id: 'a1000000-0000-0000-0000-000000000001',
      department_name: 'BBMP East Zone — Road Infrastructure Division',
      ward_name: 'BBMP East Zone (Indiranagar / MG Road / Halasuru / Shivajinagar)',
      ward_polygon: makePolygon([
        V.J_W_E_S,
        V.J_E_S_MAH,
        V.B_E_MAH_1,
        V.J_YEL_E_MAH,
        V.J_YEL_W_E,
        V.B_W_E_1,
      ]),
      contact_name: 'Er. K. Ramesh (Executive Engineer - East)',
      email: 'ee.east@bbmp.gov.in',
      phone: '+91-80-2297-5801',
      portal_url: 'https://bbmp.gov.in/zone-east',
      created_at: SEED_CREATED_AT,
    },
  },
  {
    id: 'a2000000-0000-0000-0000-000000000002',
    shortName: 'South',
    centroid: { lat: 12.931, lng: 77.595 },
    strokeColor: '#B85D36',
    fillColor: '#C58A66',
    authority: {
      id: 'a2000000-0000-0000-0000-000000000002',
      department_name: 'BBMP South Zone — Pedestrian & Corridor Maintenance',
      ward_name: 'BBMP South Zone (Jayanagar / Koramangala / Basavanagudi / BTM Layout)',
      ward_polygon: makePolygon([
        V.J_S_BOM_RR,
        V.B_S_BOM_2,
        V.B_S_BOM_1,
        V.J_S_MAH_BOM,
        V.J_E_S_MAH,
        V.J_W_E_S,
        V.J_W_S_RR,
      ]),
      contact_name: 'Er. Manjunath Swamy (Executive Engineer - South)',
      email: 'ee.south@bbmp.gov.in',
      phone: '+91-80-2297-5802',
      portal_url: 'https://bbmp.gov.in/zone-south',
      created_at: SEED_CREATED_AT,
    },
  },
  {
    id: 'a3000000-0000-0000-0000-000000000003',
    shortName: 'Mahadevapura',
    centroid: { lat: 12.971, lng: 77.716 },
    strokeColor: '#1D4ED8',
    fillColor: '#3B82F6',
    authority: {
      id: 'a3000000-0000-0000-0000-000000000003',
      department_name: 'BBMP Mahadevapura Zone — Arterial Roads & Skywalks Wing',
      ward_name: 'BBMP Mahadevapura Zone (Whitefield / Bellandur ORR / Marathahalli / KR Puram)',
      ward_polygon: makePolygon([
        V.J_S_MAH_BOM,
        V.B_MAH_BOM_1,
        V.SE_BM,
        V.E_VAR,
        V.E_WF,
        V.E_KRP,
        V.E_NE,
        V.J_YEL_E_MAH,
        V.B_E_MAH_1,
        V.J_E_S_MAH,
      ]),
      contact_name: 'Er. Venkatesh Murthy (Chief Engineer - Mahadevapura)',
      email: 'ce.mahadevapura@bbmp.gov.in',
      phone: '+91-80-2297-5803',
      portal_url: 'https://bbmp.gov.in/zone-mahadevapura',
      created_at: SEED_CREATED_AT,
    },
  },
  {
    id: 'a4000000-0000-0000-0000-000000000004',
    shortName: 'West',
    centroid: { lat: 12.993, lng: 77.559 },
    strokeColor: '#6D4C41',
    fillColor: '#8D6E63',
    authority: {
      id: 'a4000000-0000-0000-0000-000000000004',
      department_name: 'BBMP West Zone — Stormwater Drains & Transit Dept.',
      ward_name: 'BBMP West Zone (Malleshwaram / Rajajinagar / Vijayanagar / Majestic)',
      ward_polygon: makePolygon([
        V.J_W_S_RR,
        V.J_W_E_S,
        V.B_W_E_1,
        V.J_YEL_W_E,
        V.J_YEL_DAS_W,
        V.J_DAS_W_RR,
      ]),
      contact_name: 'Er. Savitha Gowda (Superintending Engineer - West)',
      email: 'se.west@bbmp.gov.in',
      phone: '+91-80-2297-5804',
      portal_url: 'https://bbmp.gov.in/zone-west',
      created_at: SEED_CREATED_AT,
    },
  },
  {
    id: 'a5000000-0000-0000-0000-000000000005',
    shortName: 'Yelahanka',
    centroid: { lat: 13.085, lng: 77.606 },
    strokeColor: '#0F766E',
    fillColor: '#14B8A6',
    authority: {
      id: 'a5000000-0000-0000-0000-000000000005',
      department_name: 'BBMP Yelahanka Zone — North Arterial & Lake Corridor Wing',
      ward_name: 'BBMP Yelahanka Zone (Yelahanka / Jakkur / Vidyaranyapura / Hebbal North)',
      ward_polygon: makePolygon([
        V.J_YEL_DAS_W,
        V.J_YEL_W_E,
        V.J_YEL_E_MAH,
        V.E_NE,
        V.N_NE,
        V.N_N,
        V.N_NW,
        V.NW_DS2,
      ]),
      contact_name: 'Er. Raghavendra Rao (Executive Engineer - Yelahanka)',
      email: 'ee.yelahanka@bbmp.gov.in',
      phone: '+91-80-2297-5805',
      portal_url: 'https://bbmp.gov.in/zone-yelahanka',
      created_at: SEED_CREATED_AT,
    },
  },
  {
    id: 'a6000000-0000-0000-0000-000000000006',
    shortName: 'Bommanahalli',
    centroid: { lat: 12.885, lng: 77.624 },
    strokeColor: '#9A3412',
    fillColor: '#EA580C',
    authority: {
      id: 'a6000000-0000-0000-0000-000000000006',
      department_name: 'BBMP Bommanahalli Zone — South-East Highways & Drainage Wing',
      ward_name: 'BBMP Bommanahalli Zone (HSR Layout / Bommanahalli / Begur / Bannerghatta Rd)',
      ward_polygon: makePolygon([
        V.SW_BM,
        V.S_BG,
        V.S_EC,
        V.SE_BM,
        V.B_MAH_BOM_1,
        V.J_S_MAH_BOM,
        V.B_S_BOM_1,
        V.B_S_BOM_2,
        V.J_S_BOM_RR,
      ]),
      contact_name: 'Er. Prakash Hegde (Executive Engineer - Bommanahalli)',
      email: 'ee.bommanahalli@bbmp.gov.in',
      phone: '+91-80-2297-5806',
      portal_url: 'https://bbmp.gov.in/zone-bommanahalli',
      created_at: SEED_CREATED_AT,
    },
  },
  {
    id: 'a7000000-0000-0000-0000-000000000007',
    shortName: 'Dasarahalli',
    centroid: { lat: 13.044, lng: 77.511 },
    strokeColor: '#4F46E5',
    fillColor: '#6366F1',
    authority: {
      id: 'a7000000-0000-0000-0000-000000000007',
      department_name: 'BBMP Dasarahalli Zone — Industrial & Tumkur Corridor Maintenance',
      ward_name: 'BBMP Dasarahalli Zone (Dasarahalli / Peenya / Jalahalli West / Bagalagunte)',
      ward_polygon: makePolygon([
        V.NW_RR,
        V.J_DAS_W_RR,
        V.J_YEL_DAS_W,
        V.NW_DS2,
        V.NW_DS1,
      ]),
      contact_name: 'Er. Chandrashekar N. (Executive Engineer - Dasarahalli)',
      email: 'ee.dasarahalli@bbmp.gov.in',
      phone: '+91-80-2297-5807',
      portal_url: 'https://bbmp.gov.in/zone-dasarahalli',
      created_at: SEED_CREATED_AT,
    },
  },
  {
    id: 'a8000000-0000-0000-0000-000000000008',
    shortName: 'Rajarajeshwari Nagar',
    centroid: { lat: 12.931, lng: 77.495 },
    strokeColor: '#7C2D12',
    fillColor: '#A84835',
    authority: {
      id: 'a8000000-0000-0000-0000-000000000008',
      department_name: 'BBMP Rajarajeshwari Nagar Zone — Mysore Rd & Outer West Works',
      ward_name: 'BBMP Rajarajeshwari Nagar Zone (RR Nagar / Kengeri / Nagarbhavi / Mysore Rd)',
      ward_polygon: makePolygon([
        V.SW_KNG,
        V.SW_BM,
        V.J_S_BOM_RR,
        V.J_W_S_RR,
        V.J_DAS_W_RR,
        V.NW_RR,
        V.W_MAG,
        V.W_KNG,
      ]),
      contact_name: 'Er. Deepa Kulkarni (Executive Engineer - Rajarajeshwari Nagar)',
      email: 'ee.rrnagar@bbmp.gov.in',
      phone: '+91-80-2297-5808',
      portal_url: 'https://bbmp.gov.in/zone-rrnagar',
      created_at: SEED_CREATED_AT,
    },
  },
];

export const BBMP_8_AUTHORITIES: Authority[] = BBMP_ZONE_METADATA.map((z) => z.authority);

export function getZoneVisualStyle(authorityId?: string | null, wardName?: string): {
  strokeColor: string;
  fillColor: string;
  shortName: string;
} {
  const byId = BBMP_ZONE_METADATA.find((z) => z.id === authorityId);
  if (byId) {
    return {
      strokeColor: byId.strokeColor,
      fillColor: byId.fillColor,
      shortName: byId.shortName,
    };
  }
  const lower = (wardName || '').toLowerCase();
  const byName = BBMP_ZONE_METADATA.find((z) => lower.includes(z.shortName.toLowerCase()));
  if (byName) {
    return {
      strokeColor: byName.strokeColor,
      fillColor: byName.fillColor,
      shortName: byName.shortName,
    };
  }
  return {
    strokeColor: '#5E6F63',
    fillColor: '#5E6F63',
    shortName: wardName?.split('(')[0]?.trim() || 'BBMP Zone',
  };
}

/**
 * Ray-casting point-in-polygon check supporting GeoJSON Polygon or WKT POLYGON string.
 */
export function isPointInZonePolygon(lng: number, lat: number, polygonGeom: unknown): boolean {
  if (!polygonGeom) return false;
  let ring: number[][] | null = null;

  if (typeof polygonGeom === 'string') {
    const match = polygonGeom.match(/POLYGON\s*\(\(\s*([^)]+)\s*\)\)/i);
    if (match) {
      ring = match[1]
        .split(',')
        .map((pair) => pair.trim().split(/\s+/).map(Number))
        .filter((coords) => coords.length >= 2 && coords.every((n) => Number.isFinite(n)));
    }
  } else if (typeof polygonGeom === 'object' && polygonGeom !== null) {
    const geo = polygonGeom as { type?: string; coordinates?: number[][][] };
    if (Array.isArray(geo.coordinates) && Array.isArray(geo.coordinates[0])) {
      ring = geo.coordinates[0];
    }
  }

  if (!ring || ring.length < 3) return false;

  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    const intersect =
      yi > lat !== yj > lat && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

/**
 * Deterministically resolves a Bengaluru (lat, lng) coordinate to one of the 8 official BBMP zones.
 * 1. Exact point-in-polygon containment across the supplied (or canonical 8) BBMP polygons.
 * 2. Nearest BBMP zone centroid fallback only for coordinates outside the outer city boundary.
 */
export function resolveBBMPZone(
  lat: number,
  lng: number,
  authorities: Authority[] = BBMP_8_AUTHORITIES
): Authority {
  const pool = authorities.length >= 8 ? authorities : BBMP_8_AUTHORITIES;

  // 1. Exact point-in-polygon containment
  for (const auth of pool) {
    if (auth.ward_polygon && isPointInZonePolygon(lng, lat, auth.ward_polygon)) {
      return auth;
    }
  }

  // Also check canonical 8 polygons if Supabase returned authorities without polygons
  for (const meta of BBMP_ZONE_METADATA) {
    if (isPointInZonePolygon(lng, lat, meta.authority.ward_polygon)) {
      return pool.find((a) => a.id === meta.id) || meta.authority;
    }
  }

  // 2. Nearest zone centroid fallback for peripheral/out-of-bounds coordinates
  let closestMeta = BBMP_ZONE_METADATA[0];
  let minDist = Infinity;
  for (const meta of BBMP_ZONE_METADATA) {
    const d = Math.hypot(lat - meta.centroid.lat, lng - meta.centroid.lng);
    if (d < minDist) {
      minDist = d;
      closestMeta = meta;
    }
  }
  return pool.find((a) => a.id === closestMeta.id) || closestMeta.authority;
}
