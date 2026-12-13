// ============================================================
// Jest Unit Tests: Vision Transformer Defect Detection, Gemini Fallback,
// Qwen3-VL Groq Integration & Bengaluru BBMP Setup
// ============================================================

import {
  analyzeDefectPhoto,
  auditRepairPair,
  draftAuthorityNotice,
  GROUNDING_DINO_ENDPOINT,
  parseGroundingDinoDetections,
  URBAN_DEFECT_LABELS,
} from '@/lib/ai-service';
import {
  BBMP_FALLBACK_ASSETS,
  BBMP_FALLBACK_AUTHORITIES,
  BBMP_FALLBACK_ISSUES,
} from '@/lib/bbmp-fallback';
import { BENGALURU_IMAGE_MAP, resolveImageSource } from '@/lib/bengaluru-images';
import { resolveBBMPZone } from '@/lib/bbmp-zones';
import { isPointInPolygon } from '@/lib/data-service';
import { DEFAULT_COORDINATES, MAP_DEFAULT_CENTER } from '@/theme/tokens';

describe('STILL POINT Vision Transformer & AI Service (Bengaluru BBMP)', () => {
  it('centers default map coordinates on Bengaluru and configures all 8 urban defect labels', () => {
    expect(MAP_DEFAULT_CENTER).toEqual([12.9716, 77.5946]);
    expect(DEFAULT_COORDINATES).toEqual({ lat: 12.9716, lng: 77.5946 });
    expect(URBAN_DEFECT_LABELS).toEqual([
      'pothole',
      'broken footpath',
      'damaged bench',
      'broken streetlight',
      'open drain',
      'fallen tree',
      'overflowing garbage',
      'damaged signage',
    ]);
  });

  it('routes representative Bengaluru coordinates deterministically across all 8 BBMP zones', () => {
    expect(BBMP_FALLBACK_AUTHORITIES).toHaveLength(8);
    expect(resolveBBMPZone(12.9077, 77.482).ward_name).toContain('Rajarajeshwari Nagar');
    expect(resolveBBMPZone(12.9698, 77.75).ward_name).toContain('Mahadevapura');
    expect(resolveBBMPZone(12.9719, 77.6412).ward_name).toContain('East');
    expect(resolveBBMPZone(12.9279, 77.5838).ward_name).toContain('South');
    expect(resolveBBMPZone(13.1007, 77.5963).ward_name).toContain('Yelahanka');
    expect(resolveBBMPZone(12.901, 77.6189).ward_name).toContain('Bommanahalli');
    expect(resolveBBMPZone(13.0448, 77.5126).ward_name).toContain('Dasarahalli');
    expect(resolveBBMPZone(13.0031, 77.5712).ward_name).toContain('West');

    const eastZone = BBMP_FALLBACK_AUTHORITIES[0];
    const southZone = BBMP_FALLBACK_AUTHORITIES[1];
    expect(isPointInPolygon(77.6408, 12.9784, eastZone.ward_polygon)).toBe(true);
    expect(isPointInPolygon(77.6245, 12.9279, southZone.ward_polygon)).toBe(true);
    expect(isPointInPolygon(77.6245, 12.9279, eastZone.ward_polygon)).toBe(false);
  });

  it('parses Grounding DINO Vision Transformer detections with bounding boxes and severity', () => {
    const detections = parseGroundingDinoDetections([
      {
        label: 'pothole',
        score: 0.912,
        box: { xmin: 120, ymin: 240, xmax: 460, ymax: 510 },
      },
      {
        label: 'open drain',
        score: 0.74,
        box: { xmin: 20, ymin: 300, xmax: 110, ymax: 490 },
      },
      {
        label: 'damaged signage',
        score: 0.11, // Below 0.2 threshold — filtered out
        box: { xmin: 0, ymin: 0, xmax: 10, ymax: 10 },
      },
    ]);

    expect(detections).toHaveLength(2);
    expect(detections[0]).toEqual({
      label: 'pothole',
      mapped_category: 'Pothole',
      confidence: 0.912,
      severity: 4,
      box: { xmin: 120, ymin: 240, xmax: 460, ymax: 510 },
      source: 'grounding_dino',
    });
    expect(detections[1].mapped_category).toBe('Drainage Blockage');
    expect(detections[1].severity).toBe(4);
  });

  it('runs Grounding DINO via Hugging Face Inference API when hfApiKey is configured', async () => {
    const mockFetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => [
        {
          label: 'broken footpath',
          score: 0.89,
          box: { xmin: 40, ymin: 90, xmax: 380, ymax: 410 },
        },
      ],
    });

    const result = await analyzeDefectPhoto(
      {
        imageBase64: 'ZmFrZV9qcGVnX2J5dGVz',
        lat: 12.9719,
        lng: 77.6412,
      },
      {
        hfApiKey: 'hf_test_token',
        groqApiKey: '',
        geminiApiKey: '',
        fetchImpl: mockFetch as unknown as typeof fetch,
      }
    );

    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(mockFetch.mock.calls[0][0]).toBe(GROUNDING_DINO_ENDPOINT);
    expect(result.provider).toBe('grounding_dino');
    expect(result.defect_category).toBe('Broken Footpath Slab');
    expect(result.severity).toBe(3);
    expect(result.detections?.[0].box).toEqual({
      xmin: 40,
      ymin: 90,
      xmax: 380,
      ymax: 410,
    });
  });

  it('falls back automatically to Gemini Vision when Vision Transformer keys are absent', async () => {
    const mockFetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        candidates: [
          {
            content: {
              parts: [
                {
                  text: JSON.stringify({
                    defect_category: 'Lighting Failure',
                    severity: 2,
                    confidence: 0.91,
                    description: 'Dark LED street luminaire along Malleshwaram footpath.',
                    repair_urgency: 'Standard (SLA 30 Days)',
                    suggested_action: 'Replace LED driver and verify MCB breaker.',
                    detections: [
                      { label: 'broken streetlight', confidence: 0.91, severity: 2 },
                    ],
                  }),
                },
              ],
            },
          },
        ],
      }),
    });

    const result = await analyzeDefectPhoto(
      {
        imageBase64: 'ZmFrZV9qcGVn',
        lat: 13.0031,
        lng: 77.5712,
        userNotes: 'Streetlight out',
      },
      {
        hfApiKey: '',
        groqApiKey: '',
        geminiApiKey: 'AIzaSyTestFallbackKey',
        fetchImpl: mockFetch as unknown as typeof fetch,
      }
    );

    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(String(mockFetch.mock.calls[0][0])).toContain(
      'generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent'
    );
    expect(result.provider).toBe('gemini_vision');
    expect(result.defect_category).toBe('Lighting Failure');
    expect(result.detections?.[0].label).toBe('broken streetlight');
    expect(result.detections?.[0].source).toBe('gemini_vision');
  });

  it('classifies defects deterministically when all remote AI keys are absent', async () => {
    const footpath = await analyzeDefectPhoto(
      {
        photoUri: 'file:///cache/broken_footpath_slab.jpg',
        lat: 12.935,
        lng: 77.624,
        userNotes: 'Broken paver slab on pedestrian walkway',
      },
      { hfApiKey: '', groqApiKey: '', geminiApiKey: '' }
    );

    expect(footpath.defect_category).toBe('Broken Footpath Slab');
    expect(footpath.provider).toBe('deterministic_engine');
    expect(footpath.detections?.[0].label).toBe('broken footpath');
  });

  it('drafts formal Bengaluru BBMP SLA grievance notices with street address', () => {
    const notice = draftAuthorityNotice({
      ticketId: 'c1000000-0000-0000-0000-000000000001',
      category: 'Pothole',
      severity: 4,
      lat: 12.9784,
      lng: 77.6408,
      address: '100 Feet Road, Indiranagar, Bengaluru',
      technicalSummary: 'Deep asphalt depression on 100ft Road Indiranagar.',
      suggestedAction: 'Dense bituminous macadam patching.',
      authority: BBMP_FALLBACK_AUTHORITIES[0],
    });

    expect(notice.recipient).toBe('ee.east@bbmp.gov.in');
    expect(notice.subject).toContain('BBMP East');
    expect(notice.body).toContain('STP-C1000000');
    expect(notice.body).toContain('100 Feet Road, Indiranagar, Bengaluru');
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

  it('populates 16 real Bengaluru places (2 per BBMP zone) with bundled images and dynamic notices', () => {
    expect(BBMP_FALLBACK_ASSETS).toHaveLength(16);

    const perZoneCounts: Record<string, number> = {};
    for (const asset of BBMP_FALLBACK_ASSETS) {
      expect(asset.photo_url).toMatch(/^local:\/\/bengaluru\/.+\.jpg$/);
      expect(BENGALURU_IMAGE_MAP[asset.photo_url!]).toBeDefined();
      expect(resolveImageSource(asset.photo_url)).toBeDefined();
      expect(asset.lat).toBeDefined();
      expect(asset.lng).toBeDefined();

      const matched = resolveBBMPZone(asset.lat!, asset.lng!, BBMP_FALLBACK_AUTHORITIES);
      expect(matched.id).toBe(asset.authority_id);
      expect(isPointInPolygon(asset.lng!, asset.lat!, matched.ward_polygon)).toBe(true);
      perZoneCounts[matched.id] = (perZoneCounts[matched.id] || 0) + 1;
    }

    expect(Object.keys(perZoneCounts)).toHaveLength(8);
    for (const count of Object.values(perZoneCounts)) {
      expect(count).toBe(2);
    }

    for (const issue of BBMP_FALLBACK_ISSUES) {
      for (const m of issue.media || []) {
        expect(m.file_url).not.toContain('unsplash.com');
        expect(m.file_url).toMatch(/^local:\/\/bengaluru\/.+\.jpg$/);
        expect(resolveImageSource(m.file_url)).toBeDefined();
      }
    }

    const busNotice = draftAuthorityNotice({
      ticketId: 'dyn-001',
      category: 'Missing Railing',
      severity: 4,
      lat: 13.0329,
      lng: 77.5194,
      technicalSummary: 'Guardrail missing along Peenya skywalk stairs.',
      userNote: 'Commuters forced to walk near open drop.',
      detectedLabels: ['damaged signage', 'missing railing'],
      authority: BBMP_FALLBACK_AUTHORITIES[6],
      asset: BBMP_FALLBACK_ASSETS[12],
    });
    expect(busNotice.subject).toContain('Missing Railing');
    expect(busNotice.subject).not.toContain('Broken Footpath Slab');
    expect(busNotice.body).toContain('Guardrail missing along Peenya skywalk stairs.');
    expect(busNotice.body).toContain('Commuters forced to walk near open drop.');
    expect(busNotice.body).toContain('Peenya Metro Foot Over Bridge');
  });

  it('rejects non-infrastructure photos via Step 1 Gatekeeper without forcing Pothole classification', async () => {
    const mockFetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        choices: [
          {
            message: {
              content: JSON.stringify({
                is_public_infrastructure: false,
                relevance_confidence: 0.96,
                rejection_reason: 'Image shows a brand logo screenshot rather than outdoor public infrastructure.',
                defect_category: 'Pothole',
                severity: 1,
                confidence: 0.96,
                description: 'Brand logo graphic on screen.',
                detections: [{ label: 'pothole', confidence: 0.2, severity: 1 }],
              }),
            },
          },
        ],
      }),
    });

    const result = await analyzeDefectPhoto(
      {
        imageBase64: 'bG9nbw==',
        lat: 12.9716,
        lng: 77.5946,
      },
      {
        hfApiKey: '',
        groqApiKey: 'gsk_test_gatekeeper',
        fetchImpl: mockFetch as unknown as typeof fetch,
      }
    );

    expect(result.is_public_infrastructure).toBe(false);
    expect(result.rejection_reason).toContain('brand logo');
    expect(result.detections).toEqual([]);
  });

  it('flags unrelated before/after audit photos as Invalid Evidence instead of Resolved', async () => {
    const mockFetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        choices: [
          {
            message: {
              content: JSON.stringify({
                is_related: false,
                verdict: 'Invalid Evidence',
                confidence: 0.98,
                rejection_reason: 'After image is a webpage screenshot unrelated to the road baseline.',
                reasoning: 'The submitted After image shows UI text rather than an outdoor roadway.',
                recommendations: 'Upload an on-site photograph matching the reported street.',
              }),
            },
          },
        ],
      }),
    });

    const audit = await auditRepairPair(
      {
        beforeUrl: 'https://example.com/road-before.jpg',
        afterUrl: 'https://example.com/webpage-screenshot.png',
        defectCategory: 'Pothole',
      },
      {
        groqApiKey: 'gsk_test_audit',
        fetchImpl: mockFetch as unknown as typeof fetch,
      }
    );

    expect(audit.is_related).toBe(false);
    expect(audit.verdict).toBe('Invalid Evidence');
    expect(audit.requires_human_review).toBe(true);
    expect(audit.rejection_reason).toContain('webpage screenshot');
  });
});
