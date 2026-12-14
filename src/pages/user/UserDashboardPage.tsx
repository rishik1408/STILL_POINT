import { useState, useEffect, useMemo } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Card, Button, StatusBadge, SeverityBadge, Spinner } from '@/components/ui/shared';
import { MapView } from '@/components/map/MapView';
import { AssetDetailSlideOver } from '@/components/map/AssetDetailSlideOver';
import { fetchAssets, fetchIssues, fetchAuthorities } from '@/lib/data-service';
import { applyRealtimeIssueEvent, subscribeToIssuesRealtime } from '@/lib/realtime-issues';
import { useAuth } from '@/lib/hooks/use-auth';
import { resolvePublicUrl } from '@/lib/utils';
import { DEFECT_CATEGORIES, MAP_DEFAULT_CENTER } from '@/lib/constants';
import { Asset, Authority, Issue } from '@/types';
import {
  Camera,
  Map as MapIcon,
  ArrowRight,
  ThumbsUp,
  CheckCircle2,
  AlertTriangle,
  Clock,
  Layers,
  Search,
  Share2,
  Eye,
  MapPin,
  Sparkles,
  Check,
} from 'lucide-react';

const UPVOTES_STORAGE_KEY = 'still_point_citizen_upvotes_v1';

function loadStoredUpvotes(): Record<string, boolean> {
  try {
    const raw = localStorage.getItem(UPVOTES_STORAGE_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

export function UserDashboardPage() {
  const navigate = useNavigate();
  const { user, profile, isDemo } = useAuth();
  const isAuthenticated = Boolean(user || isDemo);

  const [assets, setAssets] = useState<Asset[]>([]);
  const [issues, setIssues] = useState<Issue[]>([]);
  const [authorities, setAuthorities] = useState<Authority[]>([]);
  const [loading, setLoading] = useState(true);

  // Filters
  const [feedTab, setFeedTab] = useState<'all' | 'mine' | 'open' | 'resolved'>('all');
  const [zoneFilter, setZoneFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');

  // Citizen corroborations (upvotes) & copied toast
  const [upvotedIds, setUpvotedIds] = useState<Record<string, boolean>>(() => loadStoredUpvotes());
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Slide-over inspection
  const [selectedIssue, setSelectedIssue] = useState<Issue | null>(null);
  const [selectedAsset, setSelectedAsset] = useState<Asset | null>(null);
  const [isSlideOverOpen, setIsSlideOverOpen] = useState(false);

  useEffect(() => {
    async function load() {
      setLoading(true);
      try {
        const [a, i, auths] = await Promise.all([
          fetchAssets(),
          fetchIssues(),
          fetchAuthorities(),
        ]);
        setAssets(a);
        setIssues(i);
        setAuthorities(auths);
      } catch (err) {
        console.error('Failed to load citizen dashboard:', err);
      } finally {
        setLoading(false);
      }
    }
    load();

    const unsubscribe = subscribeToIssuesRealtime({
      channelName: 'citizen-dashboard-live',
      onPayload: (payload) => {
        setIssues((prev) => applyRealtimeIssueEvent(prev, payload).nextIssues);
      },
      onEnrichedIssue: (fullIssue) => {
        setIssues((prev) => prev.map((item) => (item.id === fullIssue.id ? fullIssue : item)));
      },
    });

    return unsubscribe;
  }, []);

  const toggleUpvote = (issueId: string) => {
    setUpvotedIds((prev) => {
      const next = { ...prev, [issueId]: !prev[issueId] };
      try {
        localStorage.setItem(UPVOTES_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // ignore storage quota errors
      }
      return next;
    });
  };

  const handleShareWhatsApp = (issue: Issue) => {
    const ticketCode = `STP-${issue.id.slice(0, 6).toUpperCase()}`;
    const ward = issue.authority?.ward_name?.split('(')[0]?.trim() || 'BBMP Bengaluru';
    const location = issue.asset?.name || `${issue.lat?.toFixed(4)}, ${issue.lng?.toFixed(4)}`;
    const text = `Civic Defect Alert [${ticketCode}]\nCategory: ${issue.category} (Severity S${issue.severity})\nLocation: ${location}\nZone: ${ward}\nStatus: ${issue.status}\nReported via STILL POINT`;

    if (navigator.clipboard) {
      navigator.clipboard.writeText(text).catch(() => {});
      setCopiedId(issue.id);
      setTimeout(() => setCopiedId(null), 2000);
    }

    const waUrl = `https://wa.me/?text=${encodeURIComponent(text)}`;
    window.open(waUrl, '_blank', 'noopener,noreferrer');
  };

  // KPI Metrics
  const metrics = useMemo(() => {
    const open = issues.filter((i) => i.status !== 'Verified Closed').length;
    const verified = issues.filter((i) => i.status === 'Verified Closed').length;
    const critical = issues.filter(
      (i) => i.status !== 'Verified Closed' && i.severity >= 3
    ).length;
    const mine = isAuthenticated
      ? issues.filter(
          (i) =>
            (user?.id && i.reported_by === user.id) ||
            i.id.startsWith('c-')
        ).length
      : 0;
    return { open, verified, critical, mine };
  }, [issues, isAuthenticated, user?.id]);

  // Filtered Feed
  const filteredIssues = useMemo(() => {
    return issues.filter((issue) => {
      if (feedTab === 'mine') {
        const isMine =
          (user?.id && issue.reported_by === user.id) || issue.id.startsWith('c-');
        if (!isMine) return false;
      } else if (feedTab === 'open') {
        if (issue.status === 'Verified Closed') return false;
      } else if (feedTab === 'resolved') {
        if (issue.status !== 'Verified Closed') return false;
      }

      if (zoneFilter !== 'all' && issue.authority_id !== zoneFilter) return false;

      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const hay = [
          issue.category,
          issue.asset?.name,
          issue.authority?.ward_name,
          issue.human_final_json?.technical_summary,
          issue.ai_raw_json?.technical_summary,
          `STP-${issue.id.slice(0, 6)}`,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }

      return true;
    });
  }, [issues, feedTab, zoneFilter, searchQuery, user?.id]);

  // Zone breakdown
  const zoneBreakdown = useMemo(() => {
    return authorities
      .map((auth) => {
        const zoneIssues = issues.filter((i) => i.authority_id === auth.id);
        const openCount = zoneIssues.filter((i) => i.status !== 'Verified Closed').length;
        const resolvedCount = zoneIssues.filter((i) => i.status === 'Verified Closed').length;
        return {
          id: auth.id,
          name: auth.ward_name.split('(')[0].trim(),
          openCount,
          resolvedCount,
          total: zoneIssues.length,
        };
      })
      .sort((a, b) => b.total - a.total)
      .slice(0, 5);
  }, [authorities, issues]);

  return (
    <div className="space-y-6 max-w-7xl mx-auto">
      {/* ==================== TOP COMMAND HERO ==================== */}
      <div className="bg-gradient-to-br from-[#EDE9E0] via-[#F6F4EF] to-[#EDE9E0] p-6 sm:p-8 rounded-2xl border border-[#E4E0D6] shadow-sm space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5">
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/80 border border-[#E4E0D6] text-[11px] font-semibold text-[#5E6F63]">
              <Sparkles className="w-3.5 h-3.5 text-[#C58A66]" />
              <span>
                {profile?.ward_area
                  ? profile.ward_area.split('(')[0].trim()
                  : 'Bengaluru BBMP · 8 Municipal Zones'}
              </span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-heading font-extrabold text-[#26302A]">
              {isAuthenticated && profile?.full_name
                ? `Welcome back, ${profile.full_name.split(' ')[0]}`
                : 'Citizen Civic Dashboard'}
            </h1>
            <p className="text-sm text-[#5E6F63] max-w-2xl">
              Spot a pothole, broken footpath, or damaged bus shelter? Snap a photo to auto-route it to the exact BBMP ward engineer, or track live repairs across Bengaluru.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <Link to="/user/map">
              <Button variant="outline" size="lg" className="gap-2 bg-white border-[#D5CFBE]">
                <MapIcon className="w-4 h-4 text-[#5E6F63]" />
                <span>Open Live Map</span>
              </Button>
            </Link>
            <Link to="/user/report">
              <Button variant="clay" size="lg" className="gap-2 shadow-md">
                <Camera className="w-4 h-4" />
                <span>Report a Defect</span>
                <ArrowRight className="w-4 h-4" />
              </Button>
            </Link>
          </div>
        </div>

        {/* Quick-Report Category Strip (FixMyBengaluru-style 1-tap launch) */}
        <div className="pt-4 border-t border-[#E4E0D6]/80 flex flex-wrap items-center gap-2">
          <span className="text-[11px] font-bold uppercase tracking-wider text-[#5E6F63] mr-1">
            Quick Report:
          </span>
          {DEFECT_CATEGORIES.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => navigate(`/user/report?category=${encodeURIComponent(cat)}`)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white border border-[#E4E0D6] text-xs font-semibold text-[#26302A] hover:border-[#C58A66] hover:bg-[#FAF4F0] transition-colors shadow-sm"
            >
              <span>+ {cat}</span>
            </button>
          ))}
        </div>
      </div>

      {/* ==================== 4 KPI CARDS ==================== */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Card className="p-5 bg-white border-[#E4E0D6] shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-[#5E6F63]">
              Active Defects
            </span>
            <div className="p-2 rounded-xl bg-[#C58A66]/15 text-[#C58A66]">
              <AlertTriangle className="w-4 h-4" />
            </div>
          </div>
          <p className="text-2xl sm:text-3xl font-heading font-extrabold text-[#26302A] mt-2">
            {metrics.open}
          </p>
          <span className="text-xs text-[#5E6F63] mt-0.5 block">Open across Bengaluru</span>
        </Card>

        <Card className="p-5 bg-white border-[#E4E0D6] shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-[#5E6F63]">
              Your Reports
            </span>
            <div className="p-2 rounded-xl bg-[#EDE9E0] text-[#26302A]">
              <Layers className="w-4 h-4" />
            </div>
          </div>
          <p className="text-2xl sm:text-3xl font-heading font-extrabold text-[#26302A] mt-2">
            {metrics.mine}
          </p>
          <span className="text-xs text-[#5E6F63] mt-0.5 block">
            {isAuthenticated ? 'Submitted by your account' : 'Sign in to track yours'}
          </span>
        </Card>

        <Card className="p-5 bg-white border-[#E4E0D6] shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-[#5E6F63]">
              Verified Repaired
            </span>
            <div className="p-2 rounded-xl bg-[#15803D]/15 text-[#15803D]">
              <CheckCircle2 className="w-4 h-4" />
            </div>
          </div>
          <p className="text-2xl sm:text-3xl font-heading font-extrabold text-[#15803D] mt-2">
            {metrics.verified}
          </p>
          <span className="text-xs text-[#5E6F63] mt-0.5 block">AI-audited before &amp; after</span>
        </Card>

        <Card className="p-5 bg-white border-[#E4E0D6] shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-[#5E6F63]">
              High Priority (S3–S4)
            </span>
            <div className="p-2 rounded-xl bg-[#A84835]/15 text-[#A84835]">
              <Clock className="w-4 h-4" />
            </div>
          </div>
          <p className="text-2xl sm:text-3xl font-heading font-extrabold text-[#A84835] mt-2">
            {metrics.critical}
          </p>
          <span className="text-xs text-[#5E6F63] mt-0.5 block">14-day statutory SLA</span>
        </Card>
      </div>

      {/* ==================== MAIN ERGONOMIC WORKSPACE ==================== */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left 7 Cols: Reported Defects Feed */}
        <div className="lg:col-span-7 space-y-4">
          <Card className="p-4 sm:p-5 bg-white border-[#E4E0D6] space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-lg font-heading font-bold text-[#26302A]">
                  Live Bengaluru Defect Feed
                </h2>
                <p className="text-xs text-[#5E6F63]">
                  Corroborate reports, inspect repair timelines, or escalate to BBMP.
                </p>
              </div>
              <div className="flex items-center gap-1 p-1 bg-[#EDE9E0] rounded-xl border border-[#E4E0D6] self-start">
                {[
                  { key: 'all', label: 'All' },
                  { key: 'mine', label: 'My Reports' },
                  { key: 'open', label: 'Open' },
                  { key: 'resolved', label: 'Repaired' },
                ].map((tab) => (
                  <button
                    key={tab.key}
                    type="button"
                    onClick={() => setFeedTab(tab.key as typeof feedTab)}
                    className={`px-3 py-1 rounded-lg text-xs font-semibold whitespace-nowrap transition-all ${
                      feedTab === tab.key
                        ? 'bg-white text-[#26302A] shadow-sm'
                        : 'text-[#5E6F63] hover:text-[#26302A]'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Search + Zone Filter */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-[#5E6F63] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search road, category, or STP ID..."
                  className="w-full pl-9 pr-3 py-2 text-xs rounded-xl border border-[#E4E0D6] bg-[#F6F4EF] text-[#26302A] focus:outline-none focus:ring-2 focus:ring-[#C58A66]/40"
                />
              </div>
              <select
                value={zoneFilter}
                onChange={(e) => setZoneFilter(e.target.value)}
                className="w-full px-3 py-2 text-xs font-medium rounded-xl border border-[#E4E0D6] bg-[#F6F4EF] text-[#26302A] focus:outline-none"
              >
                <option value="all">All 8 BBMP Zones</option>
                {authorities.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.ward_name.split('(')[0].trim()}
                  </option>
                ))}
              </select>
            </div>
          </Card>

          {loading ? (
            <Spinner />
          ) : filteredIssues.length === 0 ? (
            <Card className="p-10 text-center bg-white border-[#E4E0D6] space-y-3">
              <p className="text-sm font-semibold text-[#26302A]">
                No defect reports match this filter.
              </p>
              <p className="text-xs text-[#5E6F63]">
                {feedTab === 'mine'
                  ? 'You have not logged any reports in this session yet.'
                  : 'Try clearing your search or zone filter.'}
              </p>
              <Link to="/user/report" className="inline-block pt-1">
                <Button variant="clay" size="sm" className="gap-1.5">
                  <Camera className="w-3.5 h-3.5" />
                  <span>Report a Defect</span>
                </Button>
              </Link>
            </Card>
          ) : (
            <div className="space-y-3">
              {filteredIssues.slice(0, 12).map((issue) => {
                const beforePhoto =
                  issue.media?.find((m) => m.stage === 'before')?.file_url ||
                  '/images/bengaluru/bengaluru-road-potholes.jpg';
                const isUpvoted = Boolean(upvotedIds[issue.id]);
                const baseVotes = (issue.severity || 1) * 3 + (issue.escalation_count || 0);
                const voteCount = baseVotes + (isUpvoted ? 1 : 0);

                return (
                  <Card
                    key={issue.id}
                    className="p-4 bg-white border-[#E4E0D6] hover:border-[#C58A66]/60 transition-all"
                  >
                    <div className="flex flex-col sm:flex-row gap-4">
                      {/* Thumbnail */}
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedIssue(issue);
                          setSelectedAsset(issue.asset || null);
                          setIsSlideOverOpen(true);
                        }}
                        className="w-full sm:w-28 h-36 sm:h-28 rounded-xl overflow-hidden border border-[#E4E0D6] bg-[#EDE9E0] shrink-0 group relative"
                      >
                        <img
                          src={resolvePublicUrl(beforePhoto)}
                          alt={issue.category}
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform"
                        />
                        <span className="absolute bottom-1.5 left-1.5 px-1.5 py-0.5 rounded bg-black/70 text-white font-mono text-[10px]">
                          STP-{issue.id.slice(0, 6).toUpperCase()}
                        </span>
                      </button>

                      {/* Content */}
                      <div className="flex-1 min-w-0 flex flex-col justify-between gap-2.5">
                        <div className="space-y-1.5">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-heading font-bold text-sm text-[#26302A]">
                                {issue.category}
                              </span>
                              <SeverityBadge severity={issue.severity} />
                            </div>
                            <StatusBadge status={issue.status} />
                          </div>

                          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[#5E6F63]">
                            <span className="inline-flex items-center gap-1 font-medium text-[#26302A]">
                              <MapPin className="w-3 h-3 text-[#C58A66]" />
                              {issue.asset?.name || 'Bengaluru Corridor'}
                            </span>
                            <span>•</span>
                            <span>
                              {issue.authority?.ward_name?.split('(')[0]?.trim() || 'BBMP'}
                            </span>
                          </div>

                          <p className="text-xs text-[#5E6F63] line-clamp-2">
                            {issue.human_final_json?.technical_summary ||
                              issue.ai_raw_json?.technical_summary ||
                              'Geotagged field defect routed for municipal remediation.'}
                          </p>
                        </div>

                        {/* Ergonomic Action Row */}
                        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#E4E0D6]/70">
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => toggleUpvote(issue.id)}
                              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold border transition-colors ${
                                isUpvoted
                                  ? 'bg-[#C58A66]/15 border-[#C58A66] text-[#8A4E2D]'
                                  : 'bg-[#F6F4EF] border-[#E4E0D6] text-[#5E6F63] hover:text-[#26302A]'
                              }`}
                            >
                              <ThumbsUp className="w-3.5 h-3.5" />
                              <span>Confirm ({voteCount})</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => handleShareWhatsApp(issue)}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold border border-[#E4E0D6] bg-[#F6F4EF] text-[#5E6F63] hover:text-[#26302A] transition-colors"
                              title="Share or escalate via WhatsApp"
                            >
                              {copiedId === issue.id ? (
                                <>
                                  <Check className="w-3.5 h-3.5 text-[#15803D]" />
                                  <span className="text-[#15803D]">Copied</span>
                                </>
                              ) : (
                                <>
                                  <Share2 className="w-3.5 h-3.5" />
                                  <span>Share</span>
                                </>
                              )}
                            </button>
                          </div>

                          <button
                            type="button"
                            onClick={() => {
                              setSelectedIssue(issue);
                              setSelectedAsset(issue.asset || null);
                              setIsSlideOverOpen(true);
                            }}
                            className="inline-flex items-center gap-1 text-xs font-semibold text-[#26302A] hover:text-[#C58A66] transition-colors"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            <span>Inspect</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  </Card>
                );
              })}
            </div>
          )}
        </div>

        {/* Right 5 Cols: Live Mini-Map & Ward Breakdown */}
        <div className="lg:col-span-5 space-y-5 lg:sticky lg:top-6">
          <Card className="p-4 bg-white border-[#E4E0D6] space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-heading font-bold text-[#26302A]">
                  Live Spatial Map Preview
                </h3>
                <p className="text-[11px] text-[#5E6F63]">
                  Tap any pin to inspect or expand full map
                </p>
              </div>
              <Link to="/user/map">
                <Button variant="stone" size="sm" className="gap-1.5 text-xs">
                  <MapIcon className="w-3.5 h-3.5 text-[#C58A66]" />
                  <span>Full Map</span>
                </Button>
              </Link>
            </div>

            <div className="h-[320px] rounded-xl overflow-hidden">
              <MapView
                assets={assets}
                issues={issues}
                authorities={authorities}
                onSelectIssue={(issue) => {
                  setSelectedIssue(issue);
                  setSelectedAsset(issue.asset || null);
                  setIsSlideOverOpen(true);
                }}
                onSelectAsset={(asset) => {
                  setSelectedAsset(asset);
                  setSelectedIssue(null);
                  setIsSlideOverOpen(true);
                }}
                center={MAP_DEFAULT_CENTER}
                zoom={11}
              />
            </div>
          </Card>

          <Card className="p-5 bg-white border-[#E4E0D6] space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-heading font-bold text-[#26302A]">
                BBMP Zone Activity
              </h3>
              <Link
                to="/user/registry"
                className="text-xs font-semibold text-[#C58A66] hover:underline"
              >
                Asset Registry →
              </Link>
            </div>
            <div className="space-y-2.5">
              {zoneBreakdown.map((zone) => (
                <button
                  key={zone.id}
                  type="button"
                  onClick={() => setZoneFilter(zone.id === zoneFilter ? 'all' : zone.id)}
                  className={`w-full text-left p-3 rounded-xl border transition-colors flex items-center justify-between ${
                    zoneFilter === zone.id
                      ? 'bg-[#FAF4F0] border-[#C58A66]'
                      : 'bg-[#F6F4EF] border-[#E4E0D6] hover:bg-[#EDE9E0]'
                  }`}
                >
                  <span className="text-xs font-semibold text-[#26302A] truncate pr-2">
                    {zone.name}
                  </span>
                  <div className="flex items-center gap-2 shrink-0 text-[11px]">
                    <span className="px-2 py-0.5 rounded-md bg-[#C58A66]/15 text-[#8A4E2D] font-semibold">
                      {zone.openCount} open
                    </span>
                    <span className="px-2 py-0.5 rounded-md bg-[#15803D]/15 text-[#15803D] font-semibold">
                      {zone.resolvedCount} fixed
                    </span>
                  </div>
                </button>
              ))}
            </div>
          </Card>
        </div>
      </div>

      <AssetDetailSlideOver
        isOpen={isSlideOverOpen}
        onClose={() => setIsSlideOverOpen(false)}
        issue={selectedIssue}
        asset={selectedAsset}
      />
    </div>
  );
}
