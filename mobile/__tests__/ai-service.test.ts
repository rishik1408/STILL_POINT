// ============================================================
// Jest Unit Tests: Client-Side AI Service & Bengaluru BBMP Setup
// Mirrors main:src/lib/ai-service.ts & BBMP ward routing polygons
// ============================================================

import {
  analyzeDefectPhoto,
  auditRepairPair,
  draftAuthorityNotice,
} from '@/lib/ai-service';
import { BBMP_FALLBACK_AUTHORITIES } from '@/lib/bbmp-fallback';
import { isPointInPolygon } from '@/lib/data-service';
import { DEFAULT_COORDINATES, MAP_DEFAULT_CENTER } from '@/theme/tokens';

describe('STILL POINT Client-Side AI Service (Bengaluru BBMP)', () => {
  it('centers default map coordinates on Bengaluru (12.9716, 77.5946)', () => {
    expect(MAP_DEFAULT_CENTER).toEqual([12.9716, 77.5946]);
    expect(DEFAULT_COORDINATES).toEqual({ lat: 12.9716, lng: 77.5946 });
  });

  it('routes Bengaluru coordinates inside BBMP ward polygons via ray-casting', () => {
    const eastZone = BBMP_FALLBACK_AUTHORITIES[0]; // Indiranagar / MG Road
    const southZone = BBMP_FALLBACK_AUTHORITIES[1]; // Koramangala / HSR

    expect(isPointInPolygon(77.6408, 12.9784, eastZone.ward_polygon)).toBe(true);
    expect(isPointInPolygon(77.6245, 12.9279, southZone.ward_polygon)).toBe(true);
    expect(isPointInPolygon(77.6245, 12.9279, eastZone.ward_polygon)).toBe(false);
  });

  it('classifies defects deterministically when Groq key is absent', async () => {
    const footpath = await analyzeDefectPhoto(
      {
        photoUri: 'file:///cache/broken_footpath_slab.jpg',
        lat: 12.935,
        lng: 77.624,
        userNotes: 'Broken paver slab on pedestrian walkway',
      },
      { groqApiKey: '' }
    );

    expect(footpath.defect_category).toBe('Broken Footpath Slab');
    expect(footpath.severity).toBe(2);
    expect(footpath.provider).toBe('deterministic_engine');
    expect(footpath.suggested_action).toBeTruthy();

    const railing = await analyzeDefectPhoto(
      { userNotes: 'Missing bridge safety railing' },
      { groqApiKey: '' }
    );
    expect(railing.defect_category).toBe('Missing Railing');
    expect(railing.severity).toBe(4);
    expect(railing.repair_urgency).toContain('14 Days');
  });

  it('uses Groq llama-3.3-70b-versatile when EXPO_PUBLIC_GROQ_API_KEY is configured', async () => {
    const mockFetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        choices: [
          {
            message: {
              content: JSON.stringify({
                defect_category: 'Drainage Blockage',
                severity: 4,
                confidence: 0.96,
                description: 'Stormwater drain completely choked near ORR.',
                repair_urgency: 'Immediate (SLA 14 Days)',
                suggested_action: 'Deploy suction desilting truck immediately.',
              }),
            },
          },
        ],
      }),
    });

    const result = await analyzeDefectPhoto(
      { lat: 12.925, lng: 77.676, userNotes: 'Flooded ORR drain' },
      { groqApiKey: 'gsk_test_key_123', fetchImpl: mockFetch as unknown as typeof fetch }
    );

    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(mockFetch.mock.calls[0][0]).toBe('https://api.groq.com/openai/v1/chat/completions');
    expect(result.defect_category).toBe('Drainage Blockage');
    expect(result.severity).toBe(4);
    expect(result.provider).toBe('groq');
  });

  it('drafts formal Bengaluru BBMP SLA grievance notices', () => {
    const notice = draftAuthorityNotice({
      ticketId: 'c1000000-0000-0000-0000-000000000001',
      category: 'Pothole',
      severity: 4,
      lat: 12.9784,
      lng: 77.6408,
      technicalSummary: 'Deep asphalt depression on 100ft Road Indiranagar.',
      suggestedAction: 'Dense bituminous macadam patching.',
      authority: BBMP_FALLBACK_AUTHORITIES[0],
    });

    expect(notice.recipient).toBe('ee.east@bbmp.gov.in');
    expect(notice.subject).toContain('BBMP East');
    expect(notice.body).toContain('STP-C1000000');
    expect(notice.body).toContain('Bengaluru');
    expect(notice.body).toContain('BBMP Citizen Charter');
  });

  it('evaluates before/after repair pairs with client-side audit engine', async () => {
    const result = await auditRepairPair(
      {
        beforeUrl: 'https://example.com/before.jpg',
        afterUrl: 'https://example.com/after.jpg',
        defectCategory: 'Pothole',
      },
      { groqApiKey: '' }
    );

    expect(result.verdict).toBe('Resolved');
    expect(result.confidence).toBeGreaterThanOrEqual(0.85);
    expect(result.requires_human_review).toBe(false);
    expect(result.recommendations).toBeTruthy();
  });
});
