import { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { Card, Button, Textarea, Spinner, Badge, SeverityBadge } from '@/components/ui/shared';
import { fetchIssues, updateIssueStatus, uploadMediaFile, addIssueMedia } from '@/lib/data-service';
import { auditRepairPair } from '@/lib/ai-service';
import { subscribeToIssuesRealtime, hydrateRealtimeIssueRow } from '@/lib/realtime-issues';
import { evaluateSubmissionLock, getAuditBadgeMeta } from '@/lib/submission-guard';
import { Issue, AIAuditResult } from '@/types';
import {
  AlertTriangle,
  ArrowLeft,
  Camera,
  CheckCircle2,
  Lock,
  ShieldCheck,
  Sparkles,
  Unlock,
  Upload,
  XCircle,
} from 'lucide-react';
import { fileToCompressedBase64, imageUrlToCompressedBase64, resolvePublicUrl } from '@/lib/utils';

const SAMPLE_REPAIR_PHOTOS = [
  {
    name: 'Restored Walkways & Transit Plaza (MG Road Metro)',
    url: '/images/bengaluru/mg-road-metro-repaired.jpg',
  },
  {
    name: 'Repaved Elevated Flyover Corridor (Jayanagar)',
    url: '/images/bengaluru/jayanagar-metro-flyover.jpg',
  },
  {
    name: 'Cleared & Resurfaced Arterial Highway (Hosur Road)',
    url: '/images/bengaluru/hosur-road-corridor.jpg',
  },
];

export function UpdateProgressPage() {
  const { issueId } = useParams<{ issueId: string }>();
  const navigate = useNavigate();

  const [issue, setIssue] = useState<Issue | null>(null);
  const [loading, setLoading] = useState(true);
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [imageBase64, setImageBase64] = useState<string | null>(null);
  const [workNotes, setWorkNotes] = useState('');
  const [isAuditing, setIsAuditing] = useState(false);
  const [auditResult, setAuditResult] = useState<AIAuditResult | null>(null);
  const [aiOverride, setAiOverride] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    async function load() {
      setLoading(true);
      try {
        const issues = await fetchIssues();
        const found = issues.find((i) => i.id === issueId) || issues[0];
        setIssue(found || null);
      } catch (err) {
        console.error('Failed to load issue:', err);
      } finally {
        setLoading(false);
      }
    }
    load();

    const unsubscribe = subscribeToIssuesRealtime({
      channelName: `official-update-${issueId || 'active'}`,
      onPayload: (payload) => {
        if (payload.eventType === 'UPDATE' && payload.new?.id === issueId) {
          setIssue((prev) =>
            prev
              ? hydrateRealtimeIssueRow(payload.new as Record<string, unknown>, {
                  existingIssue: prev,
                })
              : prev
          );
        }
      },
      onEnrichedIssue: (fullIssue) => {
        if (fullIssue.id === issueId) {
          setIssue(fullIssue);
        }
      },
    });

    return unsubscribe;
  }, [issueId]);

  const handlePhotoSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      setPhotoFile(file);
      setPhotoPreview(URL.createObjectURL(file));
      setAuditResult(null);
      setAiOverride(false);
      fileToCompressedBase64(file).then((b64) => setImageBase64(b64));
    }
  };

  const handleSelectSample = (sample: typeof SAMPLE_REPAIR_PHOTOS[0]) => {
    setPhotoPreview(sample.url);
    setPhotoFile(null);
    setImageBase64(null);
    setAuditResult(null);
    setAiOverride(false);
  };

  const handleRunAiVerification = async () => {
    if (!issue || !photoPreview) return;
    setIsAuditing(true);
    try {
      const beforeUrl =
        issue.media?.find((m) => m.stage === 'before')?.file_url ||
        '/images/bengaluru/bengaluru-road-potholes.jpg';

      const beforePayload =
        (beforeUrl.startsWith('/') ? await imageUrlToCompressedBase64(beforeUrl) : null) ||
        beforeUrl;

      let afterPayload = imageBase64 || photoPreview;
      if (!imageBase64 && photoFile) {
        afterPayload = await fileToCompressedBase64(photoFile);
        setImageBase64(afterPayload);
      } else if (!imageBase64 && photoPreview.startsWith('/')) {
        const b64 = await imageUrlToCompressedBase64(photoPreview);
        if (b64) {
          afterPayload = b64;
          setImageBase64(b64);
        }
      }

      const res = await auditRepairPair(beforePayload, afterPayload, issue.category);
      setAuditResult(res);
      setAiOverride(false);
    } catch (err) {
      console.error('Audit failed:', err);
    } finally {
      setIsAuditing(false);
    }
  };

  const handleFinalSignOff = async () => {
    if (!issue) return;
    setIsSubmitting(true);
    try {
      let mediaUrl = photoPreview;
      if (photoFile) {
        const uploaded = await uploadMediaFile(photoFile, 'after');
        mediaUrl = uploaded || imageBase64 || (await fileToCompressedBase64(photoFile)) || photoPreview;
      }

      if (mediaUrl) {
        await addIssueMedia(issue.id, mediaUrl, 'after', issue);
      }

      const newStatus =
        auditResult?.verdict === 'Resolved' && auditResult?.is_related !== false
          ? 'Verified Closed'
          : 'Repair Claimed';
      const dbVerdict =
        auditResult?.verdict && auditResult.verdict !== 'Invalid Evidence'
          ? auditResult.verdict
          : null;
      const overrideTag = aiOverride ? ' [ai_override: true]' : '';
      const invalidTag =
        auditResult?.verdict === 'Invalid Evidence' ? ' [AI Verdict: Invalid Evidence]' : '';
      await updateIssueStatus(
        issue.id,
        newStatus,
        `Official repair logged: ${workNotes || 'Restoration verified with photo evidence.'}${invalidTag}${overrideTag}`,
        dbVerdict,
        auditResult?.confidence ?? null,
        null,
        issue
      );
      navigate('/official');
    } catch (err) {
      console.error('Sign-off error:', err);
    } finally {
      setIsSubmitting(false);
    }
  };

  if (loading) return <Spinner />;
  if (!issue) return <div className="p-8 text-center">Ticket not found.</div>;

  const beforePhoto =
    issue.media?.find((m) => m.stage === 'before')?.file_url ||
    '/images/bengaluru/bengaluru-road-potholes.jpg';

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      {/* Header */}
      <div className="bg-[#EDE9E0] p-6 rounded-2xl border border-[#E4E0D6] flex items-center justify-between">
        <div className="flex items-center gap-3">
          <button
            onClick={() => navigate('/official')}
            className="p-2 rounded-xl bg-[#F6F4EF] border border-[#E4E0D6] text-[#26302A] hover:bg-[#E4E0D6]"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div>
            <span className="text-xs font-mono font-bold text-[#5E6F63]">
              STP-{issue.id.slice(0, 8).toUpperCase()}
            </span>
            <h1 className="text-xl font-heading font-bold text-[#26302A]">
              Log Repair Proof & AI Verification
            </h1>
          </div>
        </div>
        <SeverityBadge severity={issue.severity} />
      </div>

      {/* Baseline vs After Container */}
      <Card className="p-6 sm:p-8 space-y-6">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
          {/* Before Photo */}
          <div className="space-y-2">
            <span className="text-xs font-bold uppercase tracking-wider text-[#5E6F63]">
              1. Baseline Reported Defect
            </span>
            <div className="h-56 rounded-xl overflow-hidden border border-[#E4E0D6] bg-black/5">
              <img
                src={resolvePublicUrl(beforePhoto)}
                alt="Before repair"
                className="w-full h-full object-cover"
              />
            </div>
            <p className="text-xs text-[#5E6F63] line-clamp-2">
              {issue.human_final_json?.description || issue.ai_raw_json?.description}
            </p>
          </div>

          {/* After Photo Upload */}
          <div className="space-y-2">
            <span className="text-xs font-bold uppercase tracking-wider text-[#26302A]">
              2. Completed Repair Evidence ("After")
            </span>
            {photoPreview ? (
              <div className="h-56 rounded-xl overflow-hidden border border-[#26302A] bg-black/5 relative group">
                <img
                  src={resolvePublicUrl(photoPreview)}
                  alt="After repair"
                  className="w-full h-full object-cover"
                />
                <button
                  type="button"
                  onClick={() => setPhotoPreview(null)}
                  className="absolute bottom-2 right-2 px-3 py-1 bg-black/70 text-white rounded-lg text-xs"
                >
                  Change Photo
                </button>
              </div>
            ) : (
              <div className="h-56 rounded-xl border-2 border-dashed border-[#A3AD9C] flex flex-col items-center justify-center p-4 bg-[#F6F4EF]">
                <input
                  type="file"
                  id="after-photo"
                  onChange={handlePhotoSelect}
                  accept="image/*"
                  className="hidden"
                />
                <label
                  htmlFor="after-photo"
                  className="cursor-pointer flex flex-col items-center gap-2 text-center"
                >
                  <Upload className="w-6 h-6 text-[#5E6F63]" />
                  <span className="text-xs font-semibold text-[#26302A]">
                    Upload Contractor Repair Photo
                  </span>
                </label>
              </div>
            )}

            {/* Quick Sample Selector */}
            {!photoPreview && (
              <div className="pt-2">
                <span className="text-[11px] font-semibold text-[#5E6F63]">
                  Or choose verified repair photo:
                </span>
                <div className="grid grid-cols-2 gap-2 mt-1">
                  {SAMPLE_REPAIR_PHOTOS.map((s) => (
                    <button
                      key={s.name}
                      type="button"
                      onClick={() => handleSelectSample(s)}
                      className="text-left p-2.5 rounded-lg border border-[#E4E0D6] bg-[#EDE9E0] text-[11px] font-medium text-[#26302A] truncate hover:bg-[#E4E0D6]"
                    >
                      {s.name}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Work Log Notes */}
        <div>
          <label className="block text-xs font-semibold text-[#26302A] mb-1">
            Contractor Execution Notes & Materials Used
          </label>
          <Textarea
            value={workNotes}
            onChange={(e) => setWorkNotes(e.target.value)}
            placeholder="e.g. Applied bituminous emulsion tack coat and compacted 60mm dense asphalt..."
            rows={2}
          />
        </div>

        {/* AI Audit Action */}
        {photoPreview && !auditResult && (
          <div className="p-4 rounded-xl bg-[#EDE9E0] border border-[#E4E0D6] flex items-center justify-between">
            <div>
              <h4 className="text-xs font-bold text-[#26302A]">
                Run Pre-Closure AI Audit Verification
              </h4>
              <p className="text-xs text-[#5E6F63]">
                Evaluates surface continuity and structural resolution against baseline.
              </p>
            </div>
            <Button
              variant="clay"
              size="sm"
              loading={isAuditing}
              onClick={handleRunAiVerification}
              className="gap-1.5"
            >
              <Sparkles className="w-4 h-4" />
              <span>Verify Repair</span>
            </Button>
          </div>
        )}

        {/* AI Audit Result */}
        {auditResult && (() => {
          const badgeMeta = getAuditBadgeMeta(auditResult.verdict, auditResult.is_related);
          const lockState = evaluateSubmissionLock(auditResult, aiOverride);
          return (
            <div
              className={`p-6 rounded-2xl border space-y-3 ${
                badgeMeta.isPositive
                  ? 'bg-[#EDE9E0] border-[#E4E0D6]'
                  : 'bg-[#A84835]/10 border-[#A84835]/30'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  {auditResult.verdict === 'Resolved' && auditResult.is_related !== false ? (
                    <CheckCircle2 className="w-5 h-5 text-[#15803D]" />
                  ) : auditResult.verdict === 'Partially Patched' ? (
                    <AlertTriangle className="w-5 h-5 text-[#C58A66]" />
                  ) : (
                    <XCircle className="w-5 h-5 text-[#A84835]" />
                  )}
                  <span className="font-heading font-bold text-base text-[#26302A]">
                    AI Audit Verdict: {auditResult.verdict} ({(auditResult.confidence * 100).toFixed(0)}% Rigor)
                  </span>
                </div>
                <Badge variant={badgeMeta.variant}>{badgeMeta.label}</Badge>
              </div>
              <p className="text-xs text-[#26302A] leading-relaxed">
                {auditResult.reasoning}
              </p>
              {lockState.isBlockedByAi && !aiOverride && (
                <p className="text-xs font-semibold text-[#702115]">
                  Submission locked: {lockState.warningReason} Use the lock icon beside Submit to manually override.
                </p>
              )}
              {lockState.isBlockedByAi && aiOverride && (
                <p className="text-xs font-semibold text-[#8A4E2D]">
                  Manual override active (`ai_override: true`). Submission unlocked by official.
                </p>
              )}
            </div>
          );
        })()}

        {/* Final Sign-off Button */}
        {(() => {
          const lockState = evaluateSubmissionLock(auditResult, aiOverride);
          const handleToggleLock = () => {
            if (aiOverride) {
              setAiOverride(false);
              return;
            }
            if (window.confirm('Override AI check and submit anyway?')) {
              setAiOverride(true);
            }
          };

          return (
            <div className="pt-4 border-t border-[#E4E0D6] flex items-center justify-between gap-3">
              <Button variant="outline" onClick={() => navigate('/official')}>
                Cancel
              </Button>
              <div className="flex items-center gap-2">
                {lockState.isBlockedByAi && (
                  <button
                    type="button"
                    onClick={handleToggleLock}
                    title={
                      aiOverride
                        ? 'AI override active (click to re-lock)'
                        : 'Override AI check and submit anyway'
                    }
                    aria-label="Override AI submission lock"
                    className={`p-2.5 rounded-xl border transition-colors ${
                      aiOverride
                        ? 'bg-[#C58A66]/20 border-[#C58A66] text-[#8A4E2D]'
                        : 'bg-[#A84835]/10 border-[#A84835]/40 text-[#A84835] hover:bg-[#A84835]/20'
                    }`}
                  >
                    {aiOverride ? (
                      <Unlock className="w-4 h-4" />
                    ) : (
                      <Lock className="w-4 h-4" />
                    )}
                  </button>
                )}
                <Button
                  variant="clay"
                  size="lg"
                  disabled={!photoPreview || lockState.isSubmitDisabled}
                  loading={isSubmitting}
                  onClick={handleFinalSignOff}
                  className="gap-2"
                >
                  <ShieldCheck className="w-4 h-4" />
                  <span>Confirm & Close Ticket</span>
                </Button>
              </div>
            </div>
          );
        })()}
      </Card>
    </div>
  );
}
