import { useState, useEffect, useCallback, useRef } from 'react';
import { Card, Button, SeverityBadge, StatusBadge, Spinner } from '@/components/ui/shared';
import { AssetDetailSlideOver } from '@/components/map/AssetDetailSlideOver';
import { MapView } from '@/components/map/MapView';
import {
  fetchAssets,
  fetchAuthorities,
  fetchIssues,
  updateIssueStatus,
} from '@/lib/data-service';
import {
  applyRealtimeIssueEvent,
  computeStatsFromIssues,
  RealtimeConnectionStatus,
  subscribeToIssuesRealtime,
} from '@/lib/realtime-issues';
import { Asset, Authority, Issue, DashboardStats, IssueStatus } from '@/types';
import { MAP_DEFAULT_CENTER } from '@/lib/constants';
import { Link } from 'react-router-dom';
import {
  Layers,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Camera,
  Filter,
  RefreshCw,
  Mail,
  Radio,
  Search,
  Download,
  Navigation,
  Map as MapIcon,
} from 'lucide-react';
import { draftAuthorityNotice } from '@/lib/ai-service';

export function OfficialDashboardPage() {
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [issues, setIssues] = useState<Issue[]>([]);
  const [assets, setAssets] = useState<Asset[]>([]);
  const [authorities, setAuthorities] = useState<Authority[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState('all');
  const [zoneFilter, setZoneFilter] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [quickFilter, setQuickFilter] = useState<'all' | 'critical' | 'breached' | 'audit'>('all');
  const [showEmbeddedMap, setShowEmbeddedMap] = useState(true);
  const [selectedNotice, setSelectedNotice] = useState<{ subject: string; body: string } | null>(
    null
  );
  const [selectedIssue, setSelectedIssue] = useState<Issue | null>(null);
  const [isSlideOverOpen, setIsSlideOverOpen] = useState(false);
  const [realtimeStatus, setRealtimeStatus] =
    useState<RealtimeConnectionStatus>('CONNECTING');
  const [liveAlert, setLiveAlert] = useState<string | null>(null);

  const assetsRef = useRef<Asset[]>([]);
  const authoritiesRef = useRef<Authority[]>([]);

  useEffect(() => {
    assetsRef.current = assets;
  }, [assets]);

  useEffect(() => {
    authoritiesRef.current = authorities;
  }, [authorities]);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [fetchedAssets, fetchedIssues, fetchedAuthorities] = await Promise.all([
        fetchAssets(),
        fetchIssues(),
        fetchAuthorities(),
      ]);
      setAssets(fetchedAssets);
      setIssues(fetchedIssues);
      setAuthorities(fetchedAuthorities);
      setStats(computeStatsFromIssues(fetchedIssues, fetchedAssets.length));
    } catch (err) {
      console.error('Failed to load dashboard:', err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // Live Supabase Realtime subscription on public.issues (INSERT, UPDATE, DELETE)
  useEffect(() => {
    const unsubscribe = subscribeToIssuesRealtime({
      channelName: 'official-dashboard-issues',
      onStatusChange: setRealtimeStatus,
      onPayload: (payload) => {
        setIssues((prev) => {
          const { nextIssues, affectedIssue } = applyRealtimeIssueEvent(prev, payload, {
            assets: assetsRef.current,
            authorities: authoritiesRef.current,
          });
          setStats(computeStatsFromIssues(nextIssues, assetsRef.current.length || 16));

          if (payload.eventType === 'INSERT' && affectedIssue) {
            const zoneLabel =
              affectedIssue.authority?.ward_name?.split('(')[0]?.trim() || 'BBMP Bengaluru';
            setLiveAlert(
              `Live citizen intake: ${affectedIssue.category} (S${affectedIssue.severity}) routed to ${zoneLabel}`
            );
          } else if (payload.eventType === 'UPDATE' && affectedIssue) {
            setLiveAlert(
              `Ticket STP-${affectedIssue.id.slice(0, 6).toUpperCase()} updated to ${affectedIssue.status}`
            );
          }
          return nextIssues;
        });
      },
      onChildRecordInsert: ({ issueId }) => {
        setLiveAlert(
          `Citizen verification photo/update received on ticket STP-${issueId.slice(0, 6).toUpperCase()}`
        );
      },
      onEnrichedIssue: (fullIssue) => {
        setIssues((prev) => {
          const exists = prev.some((item) => item.id === fullIssue.id);
          const nextIssues = exists
            ? prev.map((item) => (item.id === fullIssue.id ? fullIssue : item))
            : [fullIssue, ...prev];
          setStats(computeStatsFromIssues(nextIssues, assetsRef.current.length || 16));
          return nextIssues;
        });
        setSelectedIssue((prev) => (prev?.id === fullIssue.id ? fullIssue : prev));
      },
    });

    // Also listen for cross-tab localStorage updates during offline/demo testing
    const handleStorage = (event: StorageEvent) => {
      if (event.key === 'still_point_custom_issues_v2') {
        loadData();
      }
    };
    window.addEventListener('storage', handleStorage);

    return () => {
      unsubscribe();
      window.removeEventListener('storage', handleStorage);
    };
  }, [loadData]);

  const handleStatusChange = async (issueId: string, newStatus: IssueStatus) => {
    try {
      await updateIssueStatus(issueId, newStatus, 'Status updated via Official Console');
      setIssues((prev) => {
        const nextIssues = prev.map((i) =>
          i.id === issueId ? { ...i, status: newStatus, updated_at: new Date().toISOString() } : i
        );
        setStats(computeStatsFromIssues(nextIssues, assets.length || 16));
        return nextIssues;
      });
      setSelectedIssue((prev) =>
        prev?.id === issueId ? { ...prev, status: newStatus, updated_at: new Date().toISOString() } : prev
      );
    } catch (err) {
      console.error('Failed to update status:', err);
    }
  };

  const handleDraftNotice = (issue: Issue) => {
    const notice = draftAuthorityNotice(issue, issue.authority, issue.asset);
    setSelectedNotice(notice);
  };

  const filteredIssues = issues.filter((issue) => {
    if (statusFilter !== 'all' && issue.status !== statusFilter) return false;
    if (zoneFilter !== 'all' && issue.authority_id !== zoneFilter) return false;
    if (quickFilter === 'critical' && issue.severity < 3) return false;
    if (
      quickFilter === 'breached' &&
      !(issue.status !== 'Verified Closed' && issue.sla_due_at && new Date(issue.sla_due_at) < new Date())
    ) {
      return false;
    }
    if (quickFilter === 'audit' && issue.status !== 'Repair Claimed') return false;
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      const hay = [
        `STP-${issue.id.slice(0, 6)}`,
        issue.category,
        issue.asset?.name,
        issue.authority?.ward_name,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const handleExportCsv = () => {
    const header = ['Ticket ID', 'Category', 'Severity', 'Status', 'BBMP Zone', 'Asset', 'Lat', 'Lng', 'SLA Due'];
    const rows = filteredIssues.map((i) => [
      `STP-${i.id.slice(0, 6).toUpperCase()}`,
      i.category,
      `S${i.severity}`,
      i.status,
      i.authority?.ward_name?.split('(')[0]?.trim() || 'BBMP',
      i.asset?.name || '',
      i.lat ?? i.asset?.lat ?? '',
      i.lng ?? i.asset?.lng ?? '',
      i.sla_due_at ? new Date(i.sla_due_at).toISOString().split('T')[0] : '',
    ]);
    const csv = [header, ...rows]
      .map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(','))
      .join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `bbmp-ward-tickets-${new Date().toISOString().split('T')[0]}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const computedStats = stats ?? computeStatsFromIssues(issues, assets.length);
  const slaCompliancePct =
    issues.length > 0
      ? Math.max(
          0,
          Math.round(((issues.length - computedStats.sla_breaches) / issues.length) * 1000) / 10
        )
      : 100;

  return (
    <div className="space-y-8">
      {/* Ward Operator Header */}
      <div className="bg-[#EDE9E0] p-6 rounded-2xl border border-[#E4E0D6] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2 mb-2">
            <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-md bg-[#26302A] text-white text-xs font-semibold">
              <span>BBMP Bengaluru (8 Official Municipal Zones)</span>
            </div>
            <div
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold border ${
                realtimeStatus === 'SUBSCRIBED'
                  ? 'bg-[#15803D]/10 text-[#15803D] border-[#15803D]/30'
                  : 'bg-[#F6F4EF] text-[#5E6F63] border-[#E4E0D6]'
              }`}
            >
              <Radio
                className={`w-3 h-3 ${realtimeStatus === 'SUBSCRIBED' ? 'animate-pulse' : ''}`}
              />
              <span>
                {realtimeStatus === 'SUBSCRIBED'
                  ? 'Realtime Sync Live'
                  : realtimeStatus === 'CONNECTING'
                    ? 'Connecting Realtime...'
                    : 'Realtime Standby'}
              </span>
            </div>
          </div>
          <h1 className="text-2xl font-heading font-bold text-[#26302A]">
            Municipal Works Command Console
          </h1>
          <p className="text-sm text-[#5E6F63] mt-0.5">
            Real-time field ticket intake from Web &amp; Mobile citizens, deterministic 8-zone BBMP SLA dispatch, and AI verified repair audits.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="stone"
            size="sm"
            onClick={loadData}
            loading={loading}
            className="border-[#E4E0D6]"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Sync Live</span>
          </Button>
          <Link to="/official/map">
            <Button variant="secondary" size="sm">
              Dispatch Map
            </Button>
          </Link>
        </div>
      </div>

      {/* Live Realtime Incoming Notification Banner */}
      {liveAlert && (
        <div className="p-3.5 px-5 rounded-xl bg-[#15803D]/10 border border-[#15803D]/30 flex items-center justify-between gap-3 text-xs font-semibold text-[#15803D]">
          <div className="flex items-center gap-2">
            <Radio className="w-4 h-4 animate-pulse shrink-0" />
            <span>{liveAlert}</span>
          </div>
          <button
            type="button"
            onClick={() => setLiveAlert(null)}
            className="text-[#15803D] hover:underline text-[11px]"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* 4 KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card className="p-6 bg-white border-[#E4E0D6] shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-[#5E6F63]">
              Monitored Assets
            </span>
            <div className="p-2 rounded-xl bg-[#EDE9E0] text-[#26302A]">
              <Layers className="w-4 h-4" />
            </div>
          </div>
          <p className="text-3xl font-heading font-bold text-[#26302A] mt-2">
            {computedStats.total_assets}
          </p>
          <span className="text-xs text-[#5E6F63] mt-1 block">
            Roads, footpaths, bridges under surveillance
          </span>
        </Card>

        <Card className="p-6 bg-white border-[#E4E0D6] shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-[#5E6F63]">
              Open Ward Tickets
            </span>
            <div className="p-2 rounded-xl bg-[#C58A66]/20 text-[#C58A66]">
              <AlertTriangle className="w-4 h-4" />
            </div>
          </div>
          <p className="text-3xl font-heading font-bold text-[#26302A] mt-2">
            {computedStats.open_issues}
          </p>
          <span className="text-xs text-[#C58A66] font-semibold mt-1 block">
            Requires engineering crew assignment
          </span>
        </Card>

        <Card className="p-6 bg-white border-[#E4E0D6] shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-[#5E6F63]">
              Verified Closed Repairs
            </span>
            <div className="p-2 rounded-xl bg-[#5E6F63]/20 text-[#15803D]">
              <CheckCircle2 className="w-4 h-4" />
            </div>
          </div>
          <p className="text-3xl font-heading font-bold text-[#15803D] mt-2">
            {computedStats.verified_repairs}
          </p>
          <span className="text-xs text-[#5E6F63] mt-1 block">
            Validated by AI paired photo audit
          </span>
        </Card>

        <Card className="p-6 bg-white border-[#E4E0D6] shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-[#5E6F63]">
              SLA Compliance
            </span>
            <div className="p-2 rounded-xl bg-[#EDE9E0] text-[#5E6F63]">
              <Clock className="w-4 h-4" />
            </div>
          </div>
          <p className="text-3xl font-heading font-bold text-[#26302A] mt-2">
            {slaCompliancePct}%
          </p>
          <span
            className={`text-xs font-medium mt-1 block ${
              computedStats.sla_breaches === 0 ? 'text-[#15803D]' : 'text-[#A84835]'
            }`}
          >
            {computedStats.sla_breaches === 0
              ? 'Zero critical breaches this period'
              : `${computedStats.sla_breaches} SLA breach(es) escalated`}
          </span>
        </Card>
      </div>

      {/* Live Embedded Ward Dispatch Map */}
      <Card className="p-4 sm:p-5 bg-white border-[#E4E0D6] space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <MapIcon className="w-4 h-4 text-[#C58A66]" />
            <h2 className="text-sm font-heading font-bold text-[#26302A]">
              Live Ward Dispatch Map ({filteredIssues.length} matching pins)
            </h2>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setShowEmbeddedMap(!showEmbeddedMap)}
              className="text-xs font-semibold text-[#5E6F63] hover:text-[#26302A] px-2.5 py-1 rounded-lg bg-[#F6F4EF] border border-[#E4E0D6]"
            >
              {showEmbeddedMap ? 'Collapse Map' : 'Show Map'}
            </button>
            <Link to="/official/map">
              <Button variant="stone" size="sm" className="text-xs">
                Full Dispatch Map →
              </Button>
            </Link>
          </div>
        </div>

        {showEmbeddedMap && (
          <div className="h-[340px] rounded-xl overflow-hidden border border-[#E4E0D6]">
            <MapView
              issues={filteredIssues}
              assets={assets}
              authorities={authorities}
              center={MAP_DEFAULT_CENTER}
              zoom={11}
              onSelectIssue={(issue) => {
                setSelectedIssue(issue);
                setIsSlideOverOpen(true);
              }}
              onSelectAsset={(asset) => {
                const related = issues.find((i) => i.asset_id === asset.id) || null;
                setSelectedIssue(related);
                setIsSlideOverOpen(Boolean(related));
              }}
            />
          </div>
        )}
      </Card>

      {/* Prioritized Ticket Queue */}
      <Card className="p-0 overflow-hidden border-[#E4E0D6]">
        <div className="p-6 bg-[#EDE9E0] border-b border-[#E4E0D6] space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h3 className="text-lg font-heading font-bold text-[#26302A]">
                Prioritized Ward Ticket Intake Queue
              </h3>
              <p className="text-xs text-[#5E6F63] mt-0.5">
                Click any ticket to inspect full evidence, get Google Maps directions, or upload an After repair photo.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={handleExportCsv}
                className="gap-1.5 bg-[#F6F4EF] border-[#D5CFBE] text-xs"
              >
                <Download className="w-3.5 h-3.5 text-[#5E6F63]" />
                <span>Export CSV</span>
              </Button>
              <Filter className="w-4 h-4 text-[#5E6F63] ml-1" />
              <select
                value={zoneFilter}
                onChange={(e) => setZoneFilter(e.target.value)}
                className="text-xs font-semibold bg-[#F6F4EF] border border-[#E4E0D6] px-3 py-1.5 rounded-xl text-[#26302A] focus:outline-none"
              >
                <option value="all">All 8 BBMP Zones</option>
                {authorities.map((auth) => (
                  <option key={auth.id} value={auth.id}>
                    {auth.ward_name.split('(')[0].trim()}
                  </option>
                ))}
              </select>

              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="text-xs font-semibold bg-[#F6F4EF] border border-[#E4E0D6] px-3 py-1.5 rounded-xl text-[#26302A] focus:outline-none"
              >
                <option value="all">All Ticket Statuses</option>
                <option value="Reported">Reported</option>
                <option value="In Progress">In Progress</option>
                <option value="Repair Claimed">Repair Claimed</option>
                <option value="Escalated">Escalated</option>
                <option value="Verified Closed">Verified Closed</option>
              </select>
            </div>
          </div>

          {/* Search + Quick Triage Pills */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="relative flex-1 max-w-sm">
              <Search className="w-3.5 h-3.5 text-[#5E6F63] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search STP ID, road, or category..."
                className="w-full pl-9 pr-3 py-1.5 text-xs rounded-xl border border-[#D5CFBE] bg-[#F6F4EF] text-[#26302A] focus:outline-none"
              />
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {[
                { key: 'all', label: 'All Queue' },
                { key: 'critical', label: 'Critical (S3–S4)' },
                { key: 'breached', label: 'SLA Breached' },
                { key: 'audit', label: 'Pending Audit' },
              ].map((pill) => (
                <button
                  key={pill.key}
                  type="button"
                  onClick={() => setQuickFilter(pill.key as typeof quickFilter)}
                  className={`px-3 py-1 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors ${
                    quickFilter === pill.key
                      ? 'bg-[#26302A] text-white'
                      : 'bg-[#F6F4EF] text-[#5E6F63] hover:text-[#26302A] border border-[#E4E0D6]'
                  }`}
                >
                  {pill.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {loading ? (
          <Spinner />
        ) : filteredIssues.length === 0 ? (
          <div className="py-16 text-center text-[#5E6F63]">
            No tickets currently pending in this queue.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-[#F6F4EF] border-b border-[#E4E0D6] text-xs font-bold uppercase tracking-wider text-[#5E6F63]">
                <tr>
                  <th className="py-3 px-6">ID &amp; Asset</th>
                  <th className="py-3 px-6">BBMP Zone</th>
                  <th className="py-3 px-6">Defect Category</th>
                  <th className="py-3 px-6">Severity</th>
                  <th className="py-3 px-6">Status</th>
                  <th className="py-3 px-6">Remediation SLA</th>
                  <th className="py-3 px-6 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E4E0D6] bg-white">
                {filteredIssues.map((issue) => {
                  const targetLat = issue.lat ?? issue.asset?.lat;
                  const targetLng = issue.lng ?? issue.asset?.lng;
                  const mapsUrl =
                    typeof targetLat === 'number' && typeof targetLng === 'number'
                      ? `https://www.google.com/maps/dir/?api=1&destination=${targetLat},${targetLng}&travelmode=driving`
                      : null;

                  return (
                  <tr
                    key={issue.id}
                    onClick={() => {
                      setSelectedIssue(issue);
                      setIsSlideOverOpen(true);
                    }}
                    className="hover:bg-[#F6F4EF]/70 transition-colors cursor-pointer"
                  >
                    <td className="py-4 px-6">
                      <div className="text-left group">
                        <div className="font-mono text-xs font-bold text-[#5E6F63] group-hover:underline">
                          STP-{issue.id.slice(0, 6).toUpperCase()}
                        </div>
                        <div className="font-semibold text-sm text-[#26302A] line-clamp-1 group-hover:text-[#5E6F63]">
                          {issue.asset?.name || 'Arterial Corridor'}
                        </div>
                      </div>
                    </td>
                    <td className="py-4 px-6 text-xs text-[#5E6F63] font-medium">
                      {issue.authority?.ward_name?.split('(')[0]?.trim() || 'BBMP Bengaluru'}
                    </td>
                    <td className="py-4 px-6 font-medium text-xs text-[#26302A]">
                      {issue.category}
                    </td>
                    <td className="py-4 px-6">
                      <SeverityBadge severity={issue.severity} />
                    </td>
                    <td className="py-4 px-6">
                      <StatusBadge status={issue.status} />
                    </td>
                    <td className="py-4 px-6 text-xs text-[#5E6F63]">
                      {issue.sla_due_at ? (
                        <span className="font-medium text-[#26302A]">
                          {new Date(issue.sla_due_at).toLocaleDateString()}
                        </span>
                      ) : (
                        '14 Days'
                      )}
                    </td>
                    <td className="py-4 px-6 text-right" onClick={(e) => e.stopPropagation()}>
                      <div className="flex items-center justify-end gap-2">
                        {mapsUrl && (
                          <a
                            href={mapsUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            title="Get Google Maps Directions"
                            className="p-1.5 rounded-lg border border-[#E4E0D6] text-[#5E6F63] hover:text-[#26302A] hover:bg-[#EDE9E0]"
                          >
                            <Navigation className="w-3.5 h-3.5 text-[#C58A66]" />
                          </a>
                        )}

                        <button
                          onClick={() => handleDraftNotice(issue)}
                          title="Generate Formal SLA Notice"
                          className="p-1.5 rounded-lg border border-[#E4E0D6] text-[#5E6F63] hover:text-[#26302A] hover:bg-[#EDE9E0]"
                        >
                          <Mail className="w-3.5 h-3.5" />
                        </button>

                        {issue.status === 'Reported' && (
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => handleStatusChange(issue.id, 'In Progress')}
                          >
                            Dispatch Crew
                          </Button>
                        )}

                        <Link to={`/official/update/${issue.id}`}>
                          <Button variant="clay" size="sm" className="gap-1.5">
                            <Camera className="w-3.5 h-3.5" />
                            <span>Log Repair Photo</span>
                          </Button>
                        </Link>
                      </div>
                    </td>
                  </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* Formal Notice Modal */}
      {selectedNotice && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-[#F6F4EF] rounded-2xl max-w-2xl w-full border border-[#E4E0D6] shadow-xl overflow-hidden">
            <div className="p-6 bg-[#EDE9E0] border-b border-[#E4E0D6] flex items-center justify-between">
              <h3 className="font-heading font-bold text-lg text-[#26302A]">
                Generated Statutory Ward Notice
              </h3>
              <button
                onClick={() => setSelectedNotice(null)}
                className="text-xs font-semibold text-[#5E6F63] hover:text-[#26302A]"
              >
                ✕ Close
              </button>
            </div>
            <div className="p-6 space-y-4 max-h-[70vh] overflow-y-auto">
              <div className="text-xs text-[#5E6F63]">
                <strong className="text-[#26302A]">Subject:</strong> {selectedNotice.subject}
              </div>
              <pre className="font-mono text-xs text-[#26302A] bg-[#EDE9E0]/50 p-4 rounded-xl border border-[#E4E0D6] whitespace-pre-wrap leading-relaxed">
                {selectedNotice.body}
              </pre>
            </div>
            <div className="p-4 bg-[#EDE9E0] border-t border-[#E4E0D6] flex justify-end gap-2">
              <Button
                variant="clay"
                size="sm"
                onClick={() => {
                  navigator.clipboard.writeText(selectedNotice.body);
                  alert('Statutory Notice copied to clipboard.');
                }}
              >
                Copy Text to Clipboard
              </Button>
              <Button variant="stone" size="sm" onClick={() => setSelectedNotice(null)}>
                Dismiss
              </Button>
            </div>
          </div>
        </div>
      )}

      <AssetDetailSlideOver
        isOpen={isSlideOverOpen}
        onClose={() => setIsSlideOverOpen(false)}
        issue={selectedIssue}
        asset={selectedIssue?.asset || null}
        mode="official"
        onStatusChange={handleStatusChange}
      />
    </div>
  );
}
