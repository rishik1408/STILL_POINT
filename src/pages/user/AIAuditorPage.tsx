import { useState, useEffect, useCallback } from 'react';
import { Card, Button, Badge, Spinner } from '@/components/ui/shared';
import { fetchIssues } from '@/lib/data-service';
import { auditRepairPair } from '@/lib/ai-service';
import { applyRealtimeIssueEvent, subscribeToIssuesRealtime } from '@/lib/realtime-issues';
import { imageUrlToCompressedBase64, resolvePublicUrl } from '@/lib/utils';
import { Issue, AIAuditResult } from '@/types';
import { CheckCircle2, AlertTriangle, XCircle, Sparkles, Lock, Clock, RefreshCw } from 'lucide-react';

export function AIAuditorPage() {
  const [issues, setIssues] = useState<Issue[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedIssue, setSelectedIssue] = useState<Issue | null>(null);
  const [auditing, setAuditing] = useState(false);
  const [auditResult, setAuditResult] = useState<AIAuditResult | null>(null);

  const loadIssues = useCallback(async () => {
    setLoading(true);
    try {
      const data = await fetchIssues();
      const sorted = [...data].sort((a, b) => {
        const aHasAfter = a.media?.some((m) => m.stage === 'after' && m.file_url) ? 1 : 0;
        const bHasAfter = b.media?.some((m) => m.stage === 'after' && m.file_url) ? 1 : 0;
        return bHasAfter - aHasAfter;
      });
      setIssues(sorted);
      if (sorted.length > 0) {
        setSelectedIssue((prev) => {
          if (prev) {
            return sorted.find((i) => i.id === prev.id) || sorted[0];
          }
          return (
            sorted.find((i) => i.media?.some((m) => m.stage === 'after' && m.file_url)) ||
            sorted.find((i) => i.status === 'Repair Claimed' || i.status === 'Verified Closed') ||
            sorted[0]
          );
        });
      }
    } catch (err) {
      console.error('Failed to load issues for audit:', err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadIssues();

    const unsubscribe = subscribeToIssuesRealtime({
      channelName: 'citizen-ai-auditor-live',
      onPayload: (payload) => {
        setIssues((prev) => applyRealtimeIssueEvent(prev, payload).nextIssues);
      },
      onChildRecordInsert: () => {
        loadIssues();
      },
      onEnrichedIssue: (fullIssue) => {
        setIssues((prev) => {
          const exists = prev.some((item) => item.id === fullIssue.id);
          return exists
            ? prev.map((item) => (item.id === fullIssue.id ? fullIssue : item))
            : [fullIssue, ...prev];
        });
        setSelectedIssue((prev) => (prev?.id === fullIssue.id ? fullIssue : prev));
      },
    });

    const handleStorage = (event: StorageEvent) => {
      if (event.key === 'still_point_custom_issues_v2') {
        loadIssues();
      }
    };
    window.addEventListener('storage', handleStorage);

    return () => {
      unsubscribe();
      window.removeEventListener('storage', handleStorage);
    };
  }, [loadIssues]);

  const handleRunAudit = async () => {
    if (!selectedIssue) return;
    const afterMedia = selectedIssue.media?.find((m) => m.stage === 'after');
    if (!afterMedia?.file_url) return;

    setAuditing(true);
    try {
      const beforeUrl =
        selectedIssue.media?.find((m) => m.stage === 'before')?.file_url ||
        '/images/bengaluru/bengaluru-sidewalk-footpath.jpg';
      const afterUrl = afterMedia.file_url;

      const beforePayload =
        (beforeUrl.startsWith('/') ? await imageUrlToCompressedBase64(beforeUrl) : null) ||
        beforeUrl;
      const afterPayload =
        (afterUrl.startsWith('/') ? await imageUrlToCompressedBase64(afterUrl) : null) ||
        afterUrl;

      const res = await auditRepairPair(beforePayload, afterPayload, selectedIssue.category);
      setAuditResult(res);
    } catch (err) {
      console.error('Audit run failed:', err);
    } finally {
      setAuditing(false);
    }
  };

  const beforePhoto =
    selectedIssue?.media?.find((m) => m.stage === 'before')?.file_url ||
    '/images/bengaluru/bengaluru-sidewalk-footpath.jpg';

  const afterPhoto = selectedIssue?.media?.find((m) => m.stage === 'after')?.file_url || null;
  const hasAfterPhoto = Boolean(afterPhoto);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="bg-[#EDE9E0] p-6 rounded-2xl border border-[#E4E0D6] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-heading font-bold text-[#26302A]">
            AI Repair Auditor & Closed-Loop Verification
          </h1>
          <p className="text-sm text-[#5E6F63] mt-1">
            Paired before-and-after photographic verification ensuring contractors fulfill municipal repair standards.
          </p>
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={loadIssues}
          loading={loading}
          className="gap-1.5 bg-[#F6F4EF] border-[#D5CFBE] self-start sm:self-auto"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          <span>Sync Live</span>
        </Button>
      </div>

      {loading ? (
        <Spinner />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Issue Selector Sidebar */}
          <div className="lg:col-span-1 space-y-3">
            <h3 className="text-xs font-bold uppercase tracking-wider text-[#5E6F63] px-1">
              Select Repair Claim to Audit
            </h3>
            <div className="space-y-2">
              {issues.map((issue) => {
                const issueHasAfter = Boolean(issue.media?.some((m) => m.stage === 'after' && m.file_url));
                return (
                <div
                  key={issue.id}
                  onClick={() => {
                    setSelectedIssue(issue);
                    setAuditResult(null);
                  }}
                  className={`p-4 rounded-xl border cursor-pointer transition-all ${
                    selectedIssue?.id === issue.id
                      ? 'bg-[#EDE9E0] border-[#26302A] shadow-sm'
                      : 'bg-[#F6F4EF] border-[#E4E0D6] hover:bg-[#EDE9E0]/50'
                  }`}
                >
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-xs font-mono font-bold text-[#5E6F63]">
                      STP-{issue.id.slice(0, 6).toUpperCase()}
                    </span>
                    <Badge variant={issue.status === 'Verified Closed' ? 'moss' : 'amber'}>
                      {issue.status}
                    </Badge>
                  </div>
                  <h4 className="text-sm font-bold text-[#26302A] line-clamp-1">
                    {issue.category} — {issue.asset?.name || 'Arterial Corridor'}
                  </h4>
                  <p className="text-xs text-[#5E6F63] line-clamp-2 mt-1">
                    {issue.human_final_json?.description || issue.ai_raw_json?.description || 'Structural repair claim submitted.'}
                  </p>
                  <div className="mt-2 pt-2 border-t border-[#E4E0D6]/70 flex items-center gap-1.5 text-[11px] font-semibold">
                    {issueHasAfter ? (
                      <span className="text-[#15803D] inline-flex items-center gap-1">
                        <CheckCircle2 className="w-3 h-3" /> After Photo Uploaded
                      </span>
                    ) : (
                      <span className="text-[#A84835] inline-flex items-center gap-1">
                        <Clock className="w-3 h-3" /> Awaiting Official After Photo
                      </span>
                    )}
                  </div>
                </div>
                );
              })}
            </div>
          </div>

          {/* Side-by-Side Audit Arena */}
          <div className="lg:col-span-2 space-y-6">
            <Card className="p-6 sm:p-8 space-y-6">
              <div className="flex items-center justify-between pb-4 border-b border-[#E4E0D6]">
                <div>
                  <span className="text-xs font-bold text-[#5E6F63] uppercase tracking-wider">
                    Paired Photo Evaluation
                  </span>
                  <h3 className="text-lg font-heading font-bold text-[#26302A] mt-0.5">
                    {selectedIssue?.category} — {selectedIssue?.asset?.name || 'Ward Asset'}
                  </h3>
                </div>
                <Button
                  variant="clay"
                  size="sm"
                  disabled={!hasAfterPhoto}
                  loading={auditing}
                  onClick={handleRunAudit}
                  className="gap-2"
                >
                  {hasAfterPhoto ? (
                    <Sparkles className="w-4 h-4" />
                  ) : (
                    <Lock className="w-4 h-4" />
                  )}
                  <span>{hasAfterPhoto ? 'Execute AI Audit' : 'Awaiting After Photo'}</span>
                </Button>
              </div>

              {/* Photos Comparison */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold text-[#26302A]">1. Before Repair (Initial Report)</span>
                    <span className="text-[#A84835] font-semibold">Defect Active</span>
                  </div>
                  <div className="h-64 rounded-xl overflow-hidden border border-[#E4E0D6] bg-black/5">
                    <img
                      src={resolvePublicUrl(beforePhoto)}
                      alt="Before Repair"
                      className="w-full h-full object-cover"
                    />
                  </div>
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold text-[#26302A]">2. After Repair (Official Proof)</span>
                    {hasAfterPhoto ? (
                      <span className="text-[#15803D] font-semibold">Uploaded</span>
                    ) : (
                      <span className="text-[#A84835] font-semibold">Pending Official Proof</span>
                    )}
                  </div>
                  {hasAfterPhoto && afterPhoto ? (
                    <div className="h-64 rounded-xl overflow-hidden border border-[#E4E0D6] bg-black/5">
                      <img
                        src={resolvePublicUrl(afterPhoto)}
                        alt="After Repair"
                        className="w-full h-full object-cover"
                      />
                    </div>
                  ) : (
                    <div className="h-64 rounded-xl border-2 border-dashed border-[#D5CFBE] bg-[#F6F4EF] flex flex-col items-center justify-center p-6 text-center space-y-2">
                      <div className="w-11 h-11 rounded-2xl bg-white border border-[#E4E0D6] flex items-center justify-center text-[#A84835]">
                        <Lock className="w-5 h-5" />
                      </div>
                      <p className="text-xs font-bold text-[#26302A]">
                        AI Verification Locked
                      </p>
                      <p className="text-[11px] text-[#5E6F63] max-w-xs leading-relaxed">
                        No &ldquo;After&rdquo; repair photo has been uploaded by the BBMP ward official yet. AI Audit unlocks once official repair proof is submitted.
                      </p>
                    </div>
                  )}
                </div>
              </div>

              {/* Saved Official Closure Audit (if already verified by Official) */}
              {!auditResult && (() => {
                const latestAudit = selectedIssue?.status_updates?.find((u) => u.audit_verdict);
                if (!latestAudit) return null;
                return (
                  <div className="p-5 rounded-2xl bg-[#EDE9E0] border border-[#E4E0D6] space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold uppercase tracking-wider text-[#5E6F63]">
                        Official Closure AI Audit
                      </span>
                      <span className="text-xs font-mono font-bold text-[#15803D]">
                        {latestAudit.audit_verdict} ({((latestAudit.audit_confidence || 0.95) * 100).toFixed(0)}% Rigor)
                      </span>
                    </div>
                    {latestAudit.notes && (
                      <p className="text-xs text-[#26302A] leading-relaxed">{latestAudit.notes}</p>
                    )}
                  </div>
                );
              })()}

              {/* Audit Result Display */}
              {auditResult && (
                <div className="p-6 rounded-2xl bg-[#EDE9E0] border border-[#E4E0D6] space-y-4 animate-fade-in">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      {auditResult.verdict === 'Resolved' ? (
                        <CheckCircle2 className="w-6 h-6 text-[#15803D]" />
                      ) : auditResult.verdict === 'Partially Patched' ? (
                        <AlertTriangle className="w-6 h-6 text-[#C58A66]" />
                      ) : (
                        <XCircle className="w-6 h-6 text-[#A84835]" />
                      )}
                      <div>
                        <span className="text-xs uppercase font-bold tracking-wider text-[#5E6F63]">
                          Audit Verdict
                        </span>
                        <h4 className="text-xl font-heading font-bold text-[#26302A]">
                          {auditResult.verdict}
                        </h4>
                      </div>
                    </div>
                    <div className="text-right">
                      <span className="text-xs uppercase font-bold tracking-wider text-[#5E6F63]">
                        Confidence
                      </span>
                      <p className="text-lg font-bold text-[#5E6F63]">
                        {(auditResult.confidence * 100).toFixed(0)}% Rigor
                      </p>
                    </div>
                  </div>

                  <div className="space-y-2 pt-2 border-t border-[#E4E0D6]">
                    <h5 className="text-xs font-bold uppercase tracking-wider text-[#26302A]">
                      Engineering Audit Rationale
                    </h5>
                    <p className="text-sm text-[#26302A] leading-relaxed">
                      {auditResult.reasoning}
                    </p>
                  </div>

                  <div className="space-y-1 pt-2 border-t border-[#E4E0D6]">
                    <h5 className="text-xs font-bold uppercase tracking-wider text-[#26302A]">
                      Closure Recommendation
                    </h5>
                    <p className="text-xs text-[#5E6F63] leading-relaxed">
                      {auditResult.recommendations}
                    </p>
                  </div>
                </div>
              )}
            </Card>
          </div>
        </div>
      )}
    </div>
  );
}
