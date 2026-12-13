import { describe, it, expect, vi } from 'vitest';
import {
  analyzeDefectPhoto,
  auditRepairPair,
  GEMINI_VISION_MODEL,
  GROQ_VISION_MODEL,
} from '@/lib/ai-service';
import { evaluateSubmissionLock, getAuditBadgeMeta } from '@/lib/submission-guard';

describe('Web AI Triage Cascade (Groq Primary -> Gemini Fallback -> Heuristics)', () => {
  it('uses Groq qwen/qwen3.8-27b as primary vision model when VITE_GROQ_API_KEY is valid', async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        choices: [
          {
            message: {
              content: JSON.stringify({
                defect_category: 'Pothole',
                severity: 4,
                confidence: 0.96,
                description: 'Deep asphalt crater along Whitefield Main Road.',
                repair_urgency: 'Immediate (SLA 14 Days)',
                suggested_action: 'Hot-mix DBM backfill and mechanical compaction.',
                detections: [{ label: 'pothole', confidence: 0.96, severity: 4 }],
              }),
            },
          },
        ],
      }),
    });

    const result = await analyzeDefectPhoto(
      {
        imageBase64: 'data:image/jpeg;base64,ZmFrZV9pbWFnZQ==',
        lat: 12.9698,
        lng: 77.75,
        userNotes: 'Deep pothole near ITPL',
      },
      {
        renderApiUrl: '',
        groqApiKey: 'gsk_test_primary_key',
        geminiApiKey: 'AQ.TestGeminiKey',
        fetchImpl: mockFetch as unknown as typeof fetch,
        skipSameOriginProxy: true,
      }
    );

    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(mockFetch.mock.calls[0][0]).toBe('https://api.groq.com/openai/v1/chat/completions');
    const body = JSON.parse(String(mockFetch.mock.calls[0][1]?.body));
    expect(body.model).toBe(GROQ_VISION_MODEL);
    expect(result.provider).toBe('groq');
    expect(result.vision_model).toBe('qwen/qwen3.8-27b');
    expect(result.defect_category).toBe('Pothole');
    expect(result.severity).toBe(4);
  });

  it('cascades automatically to Gemini Vision when Groq returns an HTTP error', async () => {
    const mockFetch = vi
      .fn()
      // 1st call: Groq fails with 503
      .mockResolvedValueOnce({
        ok: false,
        status: 503,
        json: async () => ({ error: 'Service unavailable' }),
      })
      // 2nd call: Gemini Vision succeeds
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      defect_category: 'Broken Footpath Slab',
                      severity: 3,
                      confidence: 0.92,
                      description: 'Displaced granite slab on Jayanagar 4th Block walkway.',
                      repair_urgency: 'High (SLA 14 Days)',
                      suggested_action: 'Reset interlocking granite slabs flush to grade.',
                      detections: [{ label: 'broken footpath', confidence: 0.92, severity: 3 }],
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
        imageBase64: 'data:image/jpeg;base64,ZmFrZV9pbWFnZQ==',
        lat: 12.9279,
        lng: 77.5838,
        userNotes: 'Broken footpath slab',
      },
      {
        renderApiUrl: '',
        groqApiKey: 'gsk_test_failing_key',
        geminiApiKey: 'AQ.TestGeminiFallbackKey',
        fetchImpl: mockFetch as unknown as typeof fetch,
        skipSameOriginProxy: true,
      }
    );

    expect(mockFetch).toHaveBeenCalledTimes(2);
    expect(String(mockFetch.mock.calls[1][0])).toContain(
      `generativelanguage.googleapis.com/v1beta/models/${GEMINI_VISION_MODEL}:generateContent`
    );
    expect(result.provider).toBe('gemini_vision');
    expect(result.vision_model).toBe(GEMINI_VISION_MODEL);
    expect(result.defect_category).toBe('Broken Footpath Slab');
    expect(result.severity).toBe(3);
  });

  it('handles network timeouts and falls back cleanly to deterministic engineering heuristics', async () => {
    const mockFetch = vi.fn().mockRejectedValue(new Error('Network offline'));

    const result = await analyzeDefectPhoto(
      {
        lat: 12.9077,
        lng: 77.482,
        userNotes: 'Clogged stormwater drain causing water flooding near Kengeri',
      },
      {
        renderApiUrl: '',
        groqApiKey: 'gsk_test_offline_key',
        geminiApiKey: 'AQ.TestOfflineKey',
        fetchImpl: mockFetch as unknown as typeof fetch,
        skipSameOriginProxy: true,
      }
    );

    expect(mockFetch).toHaveBeenCalledTimes(2);
    expect(result.provider).toBe('deterministic_engine');
    expect(result.defect_category).toBe('Drainage Blockage');
    expect(result.severity).toBe(3);
  });

  it('cascades auditRepairPair from Groq to Gemini Vision on primary failure', async () => {
    const mockFetch = vi
      .fn()
      .mockRejectedValueOnce(new Error('Groq timeout'))
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      verdict: 'Partially Patched',
                      confidence: 0.91,
                      reasoning: 'Asphalt patched but outer perimeter edges remain uncompacted.',
                      recommendations: 'Re-compact perimeter edges before ticket closure.',
                    }),
                  },
                ],
              },
            },
          ],
        }),
      });

    const audit = await auditRepairPair(
      'https://example.com/before.jpg',
      'https://example.com/after.jpg',
      'Pothole',
      {
        renderApiUrl: '',
        groqApiKey: 'gsk_test_key',
        geminiApiKey: 'AQ.TestGeminiKey',
        fetchImpl: mockFetch as unknown as typeof fetch,
        skipSameOriginProxy: true,
      }
    );

    expect(mockFetch).toHaveBeenCalledTimes(2);
    expect(audit.provider).toBe('gemini_vision');
    expect(audit.verdict).toBe('Partially Patched');
    expect(audit.confidence).toBe(0.91);
  });

  it('rejects non-infrastructure photos cleanly and flags unrelated after photos as Invalid Evidence', async () => {
    const mockFetch = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  is_public_infrastructure: false,
                  relevance_confidence: 0.97,
                  rejection_reason: 'Selfie inside an apartment does not depict outdoor public infrastructure.',
                  defect_category: 'Pothole',
                  severity: 1,
                  confidence: 0.97,
                  description: 'Indoor portrait photo.',
                }),
              },
            },
          ],
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  is_related: false,
                  verdict: 'Invalid Evidence',
                  confidence: 0.99,
                  rejection_reason: 'After image is a web dashboard chart rather than the pavement site.',
                  reasoning: 'Baseline street surface and submitted chart image are unrelated.',
                }),
              },
            },
          ],
        }),
      });

    const rejectedReport = await analyzeDefectPhoto(
      { imageBase64: 'data:image/jpeg;base64,ZmFrZQ==', lat: 12.97, lng: 77.59 },
      { groqApiKey: 'gsk_test_gatekeeper', fetchImpl: mockFetch as unknown as typeof fetch, skipSameOriginProxy: true }
    );
    expect(rejectedReport.is_public_infrastructure).toBe(false);
    expect(rejectedReport.detections).toEqual([]);
    expect(rejectedReport.rejection_reason).toContain('Selfie');

    const lockBefore = evaluateSubmissionLock(rejectedReport, false);
    expect(lockBefore.isBlockedByAi).toBe(true);
    expect(lockBefore.isSubmitDisabled).toBe(true);
    expect(evaluateSubmissionLock(rejectedReport, true).isSubmitDisabled).toBe(false);

    const invalidAudit = await auditRepairPair(
      'https://example.com/before.jpg',
      'https://example.com/chart.png',
      'Pothole',
      { groqApiKey: 'gsk_test_audit', fetchImpl: mockFetch as unknown as typeof fetch, skipSameOriginProxy: true }
    );
    expect(invalidAudit.is_related).toBe(false);
    expect(invalidAudit.verdict).toBe('Invalid Evidence');
    expect(evaluateSubmissionLock(invalidAudit, false).isSubmitDisabled).toBe(true);

    // Ensure "Standard Met" NEVER renders for Unresolved or Invalid Evidence
    expect(getAuditBadgeMeta('Resolved', true).label).toBe('Standard Met');
    expect(getAuditBadgeMeta('Unresolved', true).label).toBe('Unresolved');
    expect(getAuditBadgeMeta('Invalid Evidence', false).label).toBe('Invalid Evidence');
    expect(getAuditBadgeMeta('Resolved', false).label).toBe('Invalid Evidence');
  });
});
