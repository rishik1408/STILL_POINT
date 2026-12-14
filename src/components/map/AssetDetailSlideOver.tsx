'use client';

import { motion, AnimatePresence } from 'framer-motion';
import {
  X,
  MapPin,
  Clock,
  Building2,
  FileText,
  History,
  CheckCircle2,
  Navigation,
  Camera,
  Copy,
  Check,
  Wrench,
  AlertTriangle,
} from 'lucide-react';
import { useState } from 'react';
import { Issue, Asset, IssueStatus } from '@/types';
import { SeverityBadge, StatusBadge, Button } from '@/components/ui/shared';
import { formatDate, formatDateTime, getSLAStatus, resolvePublicUrl } from '@/lib/utils';
import { Link } from 'react-router-dom';
import { useAuth } from '@/lib/hooks/use-auth';

interface AssetDetailSlideOverProps {
  isOpen: boolean;
  onClose: () => void;
  issue: Issue | null;
  asset: Asset | null;
  mode?: 'citizen' | 'official';
  onStatusChange?: (issueId: string, newStatus: IssueStatus) => Promise<void> | void;
}

export function AssetDetailSlideOver({
  isOpen,
  onClose,
  issue,
  asset,
  mode,
  onStatusChange,
}: AssetDetailSlideOverProps) {
  const { profile } = useAuth();
  const [copiedCoords, setCopiedCoords] = useState(false);
  const [updatingStatus, setUpdatingStatus] = useState(false);

  if (!isOpen || (!issue && !asset)) return null;

  const effectiveMode = mode || (profile?.role === 'official' ? 'official' : 'citizen');
  const currentAsset = issue?.asset || asset;
  const slaInfo = issue ? getSLAStatus(issue.sla_due_at) : null;

  const targetLat = issue?.lat ?? currentAsset?.lat;
  const targetLng = issue?.lng ?? currentAsset?.lng;
  const hasCoords = typeof targetLat === 'number' && typeof targetLng === 'number';
  const googleMapsDirectionsUrl = hasCoords
    ? `https://www.google.com/maps/dir/?api=1&destination=${targetLat},${targetLng}&travelmode=driving`
    : null;

  const handleCopyCoords = () => {
    if (!hasCoords) return;
    navigator.clipboard?.writeText(`${targetLat!.toFixed(6)}, ${targetLng!.toFixed(6)}`);
    setCopiedCoords(true);
    setTimeout(() => setCopiedCoords(false), 1800);
  };

  const handleQuickStatus = async (newStatus: IssueStatus) => {
    if (!issue || !onStatusChange) return;
    setUpdatingStatus(true);
    try {
      await onStatusChange(issue.id, newStatus);
    } finally {
      setUpdatingStatus(false);
    }
  };

  return (
    <AnimatePresence>
      <div className="fixed inset-y-0 right-0 z-50 w-full max-w-lg bg-[#F6F4EF] shadow-2xl border-l border-[#E4E0D6] flex flex-col antialiased text-[#26302A]">
        {/* Header */}
        <div className="p-4 sm:p-5 border-b border-[#E4E0D6] flex items-center justify-between bg-white/80 backdrop-blur-sm">
          <div className="flex items-center gap-2">
            <span className="text-[11px] font-mono font-bold text-[#5E6F63] uppercase">
              {issue ? `STP-${issue.id.slice(0, 6).toUpperCase()}` : `Asset #${currentAsset?.id.slice(0, 8)}`}
            </span>
            {issue && <StatusBadge status={issue.status} />}
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-xl text-[#5E6F63] hover:text-[#26302A] hover:bg-[#E4E0D6]/60 transition cursor-pointer"
            aria-label="Close details"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-5">
          {/* Photos */}
          {issue?.media && issue.media.length > 0 ? (
            <div className="space-y-2">
              <h4 className="text-[10px] font-mono uppercase font-bold text-[#5E6F63] tracking-wider">
                Field Evidence Photography
              </h4>
              <div className="grid grid-cols-2 gap-2.5">
                {issue.media.map((m) => (
                  <div
                    key={m.id}
                    className="relative aspect-video rounded-xl overflow-hidden bg-[#E4E0D6] border border-[#E4E0D6]"
                  >
                    <img
                      src={resolvePublicUrl(m.file_url)}
                      alt={m.stage}
                      className="w-full h-full object-cover"
                    />
                    <span className="absolute bottom-1.5 left-1.5 text-[9px] font-mono uppercase font-bold px-1.5 py-0.5 rounded bg-[#26302A]/80 text-[#F6F4EF]">
                      {m.stage}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          ) : currentAsset?.photo_url ? (
            <div className="space-y-2">
              <h4 className="text-[10px] font-mono uppercase font-bold text-[#5E6F63] tracking-wider">
                Infrastructure Site Reference
              </h4>
              <div className="relative aspect-video rounded-xl overflow-hidden bg-[#E4E0D6] border border-[#E4E0D6]">
                <img
                  src={resolvePublicUrl(currentAsset.photo_url)}
                  alt={currentAsset.name}
                  className="w-full h-full object-cover"
                />
              </div>
            </div>
          ) : null}

          {/* Main Title, Severity & Google Maps Directions */}
          <div className="space-y-2.5">
            <div className="flex items-center gap-2">
              {issue && <SeverityBadge severity={issue.severity} />}
              <span className="text-[11px] font-mono text-[#5E6F63] uppercase">
                {issue ? issue.category : currentAsset?.asset_type.replace('_', ' ')}
              </span>
            </div>
            <h3 className="text-lg font-heading font-bold text-[#26302A] leading-snug">
              {currentAsset?.name || 'Bengaluru Infrastructure Corridor'}
            </h3>

            {hasCoords && (
              <div className="flex flex-wrap items-center gap-2 pt-0.5">
                <span className="text-xs text-[#5E6F63] inline-flex items-center gap-1 font-mono bg-white px-2.5 py-1 rounded-lg border border-[#E4E0D6]">
                  <MapPin className="h-3.5 w-3.5 text-[#C58A66]" />
                  {targetLat!.toFixed(5)}° N, {targetLng!.toFixed(5)}° E
                </span>

                <button
                  type="button"
                  onClick={handleCopyCoords}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold px-2.5 py-1 rounded-lg bg-white border border-[#E4E0D6] text-[#5E6F63] hover:text-[#26302A]"
                >
                  {copiedCoords ? (
                    <>
                      <Check className="w-3 h-3 text-[#15803D]" />
                      <span className="text-[#15803D]">Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3 h-3" />
                      <span>Copy GPS</span>
                    </>
                  )}
                </button>

                {googleMapsDirectionsUrl && (
                  <a
                    href={googleMapsDirectionsUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 text-[11px] font-semibold px-3 py-1 rounded-lg bg-[#26302A] text-white hover:bg-[#34423A] transition-colors"
                  >
                    <Navigation className="w-3 h-3 text-[#C58A66]" />
                    <span>Get Directions (Google Maps)</span>
                  </a>
                )}
              </div>
            )}
          </div>

          {/* Technical Assessment Summary */}
          {issue && (
            <div className="p-4 rounded-2xl bg-white/80 border border-[#E4E0D6] space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-[#26302A] flex items-center gap-1.5">
                  <FileText className="h-3.5 w-3.5 text-[#5E6F63]" /> Engineering Assessment
                </span>
                <span className="text-[10px] text-[#5E6F63] font-mono font-bold">
                  Confidence:{' '}
                  {(
                    (issue.human_final_json?.confidence ||
                      issue.ai_raw_json?.confidence ||
                      0.9) * 100
                  ).toFixed(0)}
                  %
                </span>
              </div>
              <p className="text-xs text-[#26302A]/85 leading-relaxed font-sans">
                {issue.human_final_json?.technical_summary ||
                  issue.ai_raw_json?.technical_summary ||
                  'Assessment pending on-site evaluation.'}
              </p>
              {(issue.human_final_json?.suggested_action || issue.ai_raw_json?.suggested_action) && (
                <div className="pt-2 border-t border-[#E4E0D6] text-xs text-[#26302A]">
                  <span className="font-semibold text-[#5E6F63]">Recommended Action: </span>
                  {issue.human_final_json?.suggested_action || issue.ai_raw_json?.suggested_action}
                </div>
              )}
              {issue.human_final_json?.user_note && (
                <div className="pt-2 border-t border-[#E4E0D6] text-xs text-[#5E6F63]">
                  <span className="font-semibold text-[#26302A]">Citizen Note: </span>
                  {issue.human_final_json.user_note}
                </div>
              )}
            </div>
          )}

          {/* Official Quick Field Controls */}
          {effectiveMode === 'official' && issue && onStatusChange && issue.status !== 'Verified Closed' && (
            <div className="p-4 rounded-2xl bg-[#EDE9E0] border border-[#E4E0D6] space-y-2.5">
              <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-[#5E6F63] block">
                Quick Field Crew Actions
              </span>
              <div className="flex flex-wrap gap-2">
                {issue.status === 'Reported' && (
                  <Button
                    variant="secondary"
                    size="sm"
                    loading={updatingStatus}
                    onClick={() => handleQuickStatus('In Progress')}
                    className="gap-1.5 text-xs"
                  >
                    <Wrench className="w-3.5 h-3.5" />
                    <span>Dispatch Crew (In Progress)</span>
                  </Button>
                )}
                {issue.status !== 'Escalated' && (
                  <Button
                    variant="outline"
                    size="sm"
                    loading={updatingStatus}
                    onClick={() => handleQuickStatus('Escalated')}
                    className="gap-1.5 text-xs bg-white border-[#A84835]/40 text-[#A84835] hover:bg-[#A84835]/10"
                  >
                    <AlertTriangle className="w-3.5 h-3.5" />
                    <span>Escalate Ticket</span>
                  </Button>
                )}
              </div>
            </div>
          )}

          {/* SLA Status Card */}
          {issue && slaInfo && (
            <div
              className={`p-4 rounded-2xl border flex items-center justify-between ${
                slaInfo.isBreached
                  ? 'bg-[#A84835]/10 border-[#A84835]/30 text-[#702115]'
                  : 'bg-white/80 border-[#E4E0D6] text-[#26302A]'
              }`}
            >
              <div className="flex items-center gap-3">
                <Clock
                  className={`h-5 w-5 ${slaInfo.isBreached ? 'text-[#A84835]' : 'text-[#5E6F63]'}`}
                />
                <div>
                  <p className="text-xs font-heading font-bold">Municipal SLA Deadline</p>
                  <p className="text-xs font-mono opacity-80">
                    {formatDate(issue.sla_due_at || '')}
                  </p>
                </div>
              </div>
              <span
                className={`text-[10px] font-mono font-bold px-2 py-1 rounded-lg ${
                  slaInfo.isBreached
                    ? 'bg-[#A84835]/20 text-[#702115]'
                    : 'bg-[#E4E0D6] text-[#5E6F63]'
                }`}
              >
                {slaInfo.label}
              </span>
            </div>
          )}

          {/* Assigned Municipal Authority */}
          {issue?.authority && (
            <div className="p-4 rounded-2xl bg-white/80 border border-[#E4E0D6] space-y-2">
              <span className="text-xs font-semibold text-[#26302A] flex items-center gap-1.5">
                <Building2 className="h-3.5 w-3.5 text-[#5E6F63]" /> Mapped Municipal Ward
              </span>
              <div className="text-xs space-y-1">
                <p className="font-bold text-[#26302A]">{issue.authority.ward_name}</p>
                <p className="text-[#5E6F63]">{issue.authority.department_name}</p>
                <p className="text-[#5E6F63]">Official: {issue.authority.contact_name}</p>
                <a
                  href={`mailto:${issue.authority.email}`}
                  className="text-[#C58A66] hover:underline block pt-1 font-mono text-[11px]"
                >
                  {issue.authority.email}
                </a>
              </div>
            </div>
          )}

          {/* Chronological Audit Trail */}
          <div className="space-y-3">
            <span className="text-[10px] font-mono font-bold text-[#5E6F63] uppercase tracking-wider flex items-center gap-1.5">
              <History className="h-3.5 w-3.5 text-[#A3AD9C]" /> Chronological Audit Trail
            </span>

            <div className="border-l-2 border-[#E4E0D6] pl-4 space-y-4 ml-1">
              <div className="relative">
                <div className="absolute -left-[21px] top-1 h-2.5 w-2.5 rounded-full bg-[#26302A] ring-4 ring-[#F6F4EF]" />
                <p className="text-xs font-heading font-bold text-[#26302A]">
                  Defect Reported by Citizen
                </p>
                <p className="text-[10px] font-mono text-[#A3AD9C]">
                  {issue ? formatDateTime(issue.created_at) : 'Initial Entry'}
                </p>
              </div>

              {issue?.status_updates?.map((u) => (
                <div key={u.id} className="relative">
                  <div
                    className={`absolute -left-[21px] top-1 h-2.5 w-2.5 rounded-full ring-4 ring-[#F6F4EF] ${
                      u.new_status === 'Verified Closed'
                        ? 'bg-[#5E6F63]'
                        : u.new_status === 'Escalated'
                        ? 'bg-[#A84835]'
                        : 'bg-[#C58A66]'
                    }`}
                  />
                  <p className="text-xs font-heading font-bold text-[#26302A]">
                    Status: {u.new_status}
                  </p>
                  {u.notes && <p className="text-xs text-[#5E6F63] mt-0.5 font-sans">{u.notes}</p>}
                  {u.audit_verdict && (
                    <div className="mt-1 inline-flex items-center gap-1 text-[10px] font-mono px-2 py-0.5 rounded bg-[#5E6F63]/15 text-[#5E6F63] font-bold">
                      <CheckCircle2 className="h-3 w-3" />
                      <span>
                        AI Audit: {u.audit_verdict} ({((u.audit_confidence || 0.95) * 100).toFixed(0)}%)
                      </span>
                    </div>
                  )}
                  <p className="text-[10px] font-mono text-[#A3AD9C] mt-1">
                    {formatDateTime(u.created_at)}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Footer Actions */}
        <div className="p-4 border-t border-[#E4E0D6] bg-white/80 backdrop-blur-sm flex items-center justify-between gap-2.5">
          {effectiveMode === 'official' && issue ? (
            <Link to={`/official/update/${issue.id}`} className="flex-1">
              <Button variant="clay" className="w-full text-xs gap-1.5" size="sm">
                <Camera className="w-3.5 h-3.5" />
                <span>Upload After Photo &amp; Verify</span>
              </Button>
            </Link>
          ) : (
            <Link to="/user/report" className="flex-1">
              <Button variant="outline" className="w-full text-xs" size="sm">
                Report Nearby Defect
              </Button>
            </Link>
          )}
          <Button
            onClick={onClose}
            variant="secondary"
            className="text-xs bg-[#26302A] text-[#F6F4EF]"
            size="sm"
          >
            Close
          </Button>
        </div>
      </div>
    </AnimatePresence>
  );
}
