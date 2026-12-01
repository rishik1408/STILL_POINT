// ============================================================
// STILL POINT Bengaluru BBMP Fallback Authorities
// Extracted verbatim from main:src/lib/mock-data.ts
// Used only when Supabase authorities table is empty or unreachable.
// ============================================================

import { Authority } from '@/types';

export const BBMP_FALLBACK_AUTHORITIES: Authority[] = [
  {
    id: 'a1000000-0000-0000-0000-000000000001',
    department_name: 'BBMP East Zone — Road Infrastructure Division',
    ward_name: 'BBMP East (Indiranagar / MG Road / Halasuru)',
    ward_polygon: {
      type: 'Polygon',
      coordinates: [
        [
          [77.6, 12.955],
          [77.655, 12.955],
          [77.655, 12.99],
          [77.6, 12.99],
          [77.6, 12.955],
        ],
      ],
    },
    contact_name: 'Er. K. Ramesh (Executive Engineer - East)',
    email: 'ee.east@bbmp.gov.in',
    phone: '+91-80-2297-5801',
    portal_url: 'https://bbmp.gov.in/zone-east',
    created_at: '2026-08-01T00:00:00.000Z',
  },
  {
    id: 'a2000000-0000-0000-0000-000000000002',
    department_name: 'BBMP South Zone — Pedestrian & Corridor Maintenance',
    ward_name: 'BBMP South (Koramangala / HSR Layout / Jayanagar)',
    ward_polygon: {
      type: 'Polygon',
      coordinates: [
        [
          [77.58, 12.9],
          [77.65, 12.9],
          [77.65, 12.945],
          [77.58, 12.945],
          [77.58, 12.9],
        ],
      ],
    },
    contact_name: 'Er. Manjunath Swamy (Executive Engineer - South)',
    email: 'ee.south@bbmp.gov.in',
    phone: '+91-80-2297-5802',
    portal_url: 'https://bbmp.gov.in/zone-south',
    created_at: '2026-08-01T00:00:00.000Z',
  },
  {
    id: 'a3000000-0000-0000-0000-000000000003',
    department_name: 'BBMP Mahadevapura Zone — Arterial Roads & Skywalks Wing',
    ward_name: 'BBMP Mahadevapura (Bellandur ORR / Whitefield / Marathahalli)',
    ward_polygon: {
      type: 'Polygon',
      coordinates: [
        [
          [77.65, 12.915],
          [77.75, 12.915],
          [77.75, 12.99],
          [77.65, 12.99],
          [77.65, 12.915],
        ],
      ],
    },
    contact_name: 'Er. Venkatesh Murthy (Chief Engineer - Mahadevapura)',
    email: 'ce.mahadevapura@bbmp.gov.in',
    phone: '+91-80-2297-5803',
    portal_url: 'https://bbmp.gov.in/zone-mahadevapura',
    created_at: '2026-08-01T00:00:00.000Z',
  },
  {
    id: 'a4000000-0000-0000-0000-000000000004',
    department_name: 'BBMP West Zone — Stormwater Drains & Transit Dept.',
    ward_name: 'BBMP West (Malleshwaram / Rajajinagar)',
    ward_polygon: {
      type: 'Polygon',
      coordinates: [
        [
          [77.53, 12.975],
          [77.59, 12.975],
          [77.59, 13.025],
          [77.53, 13.025],
          [77.53, 12.975],
        ],
      ],
    },
    contact_name: 'Er. Savitha Gowda (Superintending Engineer - West)',
    email: 'se.west@bbmp.gov.in',
    phone: '+91-80-2297-5804',
    portal_url: 'https://bbmp.gov.in/zone-west',
    created_at: '2026-08-01T00:00:00.000Z',
  },
];
