import { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { Link } from 'react-router-dom';
import { MapView } from '@/components/map/MapView';
import { AssetDetailSlideOver } from '@/components/map/AssetDetailSlideOver';
import { fetchAssets, fetchIssues, fetchAuthorities, updateIssueStatus } from '@/lib/data-service';
import {
  applyRealtimeIssueEvent,
  RealtimeConnectionStatus,
  subscribeToIssuesRealtime,
} from '@/lib/realtime-issues';
import { Asset, Issue, Authority, IssueStatus } from '@/types';
import { Radio, RefreshCw, Navigation, Camera, Filter } from 'lucide-react';
import { Button, Card, SeverityBadge, StatusBadge } from '@/components/ui/shared';
import { MAP_DEFAULT_CENTER } from '@/lib/constants';

export function OfficialMapPage() {
  const [assets, setAssets] = useState<Asset[]>([]);
  const [issues, setIssues] = useState<Issue[]>([]);
  const [authorities, setAuthorities] = useState<Authority[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedIssue, setSelectedIssue] = useState<Issue | null>(null);
  const [selectedAsset, setSelectedAsset] = useState<Asset | null>(null);
  const [isSlideOverOpen, setIsSlideOverOpen] = useState(false);
  const [realtimeStatus, setRealtimeStatus] =
    useState<RealtimeConnectionStatus>('CONNECTING');

  const [zoneFilter, setZoneFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [severityFilter, setSeverityFilter] = useState('all');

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
      const [a, i, auths] = await Promise.all([
        fetchAssets(),
        fetchIssues(),
        fetchAuthorities(),
      ]);
      setAssets(a);
      setIssues(i);
      setAuthorities(auths);
    } catch (err) {
      console.error('Failed to load map data:', err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // Live Supabase Realtime sync for Official Dispatch Map
  useEffect(() => {
    const unsubscribe = subscribeToIssuesRealtime({
      channelName: 'official-map-issues',
      onStatusChange: setRealtimeStatus,
      onPayload: (payload) => {
        setIssues((prev) => {
          const { nextIssues } = applyRealtimeIssueEvent(prev, payload, {
            assets: assetsRef.current,
            authorities: authoritiesRef.current,
          });
          return nextIssues;
        });
      },
      onEnrichedIssue: (fullIssue) => {
        setIssues((prev) => prev.map((item) => (item.id === fullIssue.id ? fullIssue : item)));
        setSelectedIssue((prev) => (prev?.id === fullIssue.id ? fullIssue : prev));
      },
    });

    return unsubscribe;
  }, []);

  const handleStatusChange = async (issueId: string, newStatus: IssueStatus) => {
    await updateIssueStatus(issueId, newStatus, 'Status updated via Official Dispatch Map');
    setIssues((prev) =>
      prev.map((i) =>
        i.id === issueId ? { ...i, status: newStatus, updated_at: new Date().toISOString() } : i
      )
    );
    setSelectedIssue((prev) =>
      prev?.id === issueId ? { ...prev, status: newStatus, updated_at: new Date().toISOString() } : prev
    );
  };

  const filteredIssues = useMemo(() => {
    return issues.filter((issue) => {
      if (zoneFilter !== 'all' && issue.authority_id !== zoneFilter) return false;
      if (statusFilter !== 'all' && issue.status !== statusFilter) return false;
      if (severityFilter !== 'all' && String(issue.severity) !== severityFilter) return false;
      return true;
    });
  }, [issues, zoneFilter, statusFilter, severityFilter]);

  return (
    <div className="space-y-6">
      <div className="bg-[#EDE9E0] p-6 rounded-2xl border border-[#E4E0D6] space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 mb-1">
              <h1 className="text-2xl font-heading font-bold text-[#26302A]">
                Ward Dispatch &amp; Field Crew Map
              </h1>
              <span
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold border ${
                  realtimeStatus === 'SUBSCRIBED'
                    ? 'bg-[#15803D]/10 text-[#15803D] border-[#15803D]/30'
                    : 'bg-[#F6F4EF] text-[#5E6F63] border-[#E4E0D6]'
                }`}
              >
                <Radio
                  className={`w-3 h-3 ${realtimeStatus === 'SUBSCRIBED' ? 'animate-pulse' : ''}`}
                />
                {realtimeStatus === 'SUBSCRIBED' ? 'Live Sync' : 'Standby'}
              </span>
            </div>
            <p className="text-sm text-[#5E6F63] mt-1">
              Click any pin or ticket card to inspect full evidence, launch Google Maps directions, or upload an After repair photo.
            </p>
          </div>
          <Button
            variant="stone"
            size="sm"
            onClick={loadData}
            loading={loading}
            className="border-[#E4E0D6] self-start sm:self-auto"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Refresh Pins</span>
          </Button>
        </div>

        {/* Map Filter Bar */}
        <div className="flex flex-wrap items-center gap-2.5 pt-3 border-t border-[#E4E0D6]">
          <Filter className="w-4 h-4 text-[#5E6F63]" />
          <select
            value={zoneFilter}
            onChange={(e) => setZoneFilter(e.target.value)}
            className="text-xs font-semibold bg-[#F6F4EF] border border-[#D5CFBE] px-3 py-1.5 rounded-xl text-[#26302A] focus:outline-none"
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
            className="text-xs font-semibold bg-[#F6F4EF] border border-[#D5CFBE] px-3 py-1.5 rounded-xl text-[#26302A] focus:outline-none"
          >
            <option value="all">All Statuses</option>
            <option value="Reported">Reported</option>
            <option value="In Progress">In Progress</option>
            <option value="Repair Claimed">Repair Claimed</option>
            <option value="Escalated">Escalated</option>
            <option value="Verified Closed">Verified Closed</option>
          </select>

          <select
            value={severityFilter}
            onChange={(e) => setSeverityFilter(e.target.value)}
            className="text-xs font-semibold bg-[#F6F4EF] border border-[#D5CFBE] px-3 py-1.5 rounded-xl text-[#26302A] focus:outline-none"
          >
            <option value="all">All Severities</option>
            <option value="4">S4 Critical</option>
            <option value="3">S3 High</option>
            <option value="2">S2 Medium</option>
            <option value="1">S1 Low</option>
          </select>

          <span className="ml-auto text-xs font-mono text-[#5E6F63]">
            Showing {filteredIssues.length} of {issues.length} tickets
          </span>
        </div>
      </div>

      {/* Map + Field Ticket Drawer */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <div className="lg:col-span-8 bg-[#EDE9E0] p-4 rounded-2xl border border-[#E4E0D6]">
          <div className="h-[600px] rounded-xl overflow-hidden border border-[#E4E0D6]">
            <MapView
              issues={filteredIssues}
              assets={assets}
              authorities={authorities}
              center={MAP_DEFAULT_CENTER}
              zoom={11}
              onSelectIssue={(issue: Issue) => {
                setSelectedIssue(issue);
                setSelectedAsset(issue.asset || null);
                setIsSlideOverOpen(true);
              }}
              onSelectAsset={(asset: Asset) => {
                setSelectedAsset(asset);
                setSelectedIssue(null);
                setIsSlideOverOpen(true);
              }}
            />
          </div>
        </div>

        <div className="lg:col-span-4 space-y-3 max-h-[634px] overflow-y-auto pr-1">
          {filteredIssues.length === 0 ? (
            <Card className="p-6 text-center bg-white border-[#E4E0D6] text-xs text-[#5E6F63]">
              No tickets match the selected map filters.
            </Card>
          ) : (
            filteredIssues.map((issue) => {
              const tLat = issue.lat ?? issue.asset?.lat;
              const tLng = issue.lng ?? issue.asset?.lng;
              const mapsUrl =
                typeof tLat === 'number' && typeof tLng === 'number'
                  ? `https://www.google.com/maps/dir/?api=1&destination=${tLat},${tLng}&travelmode=driving`
                  : null;

              return (
                <Card
                  key={issue.id}
                  className="p-4 bg-white border-[#E4E0D6] hover:border-[#C58A66] transition-colors space-y-2.5 cursor-pointer"
                  onClick={() => {
                    setSelectedIssue(issue);
                    setSelectedAsset(issue.asset || null);
                    setIsSlideOverOpen(true);
                  }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[11px] font-bold text-[#5E6F63]">
                      STP-{issue.id.slice(0, 6).toUpperCase()}
                    </span>
                    <StatusBadge status={issue.status} />
                  </div>

                  <div>
                    <div className="flex items-center gap-2 mb-1">
                      <span className="font-heading font-bold text-sm text-[#26302A]">
                        {issue.category}
                      </span>
                      <SeverityBadge severity={issue.severity} />
                    </div>
                    <p className="text-xs text-[#5E6F63] line-clamp-1">
                      {issue.asset?.name || 'Bengaluru Corridor'}
                    </p>
                  </div>

                  <div
                    className="flex items-center justify-between gap-2 pt-2 border-t border-[#E4E0D6]/70"
                    onClick={(e) => e.stopPropagation()}
                  >
                    {mapsUrl ? (
                      <a
                        href={mapsUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#26302A] hover:text-[#C58A66]"
                      >
                        <Navigation className="w-3 h-3 text-[#C58A66]" />
                        <span>Directions</span>
                      </a>
                    ) : (
                      <span />
                    )}

                    <Link to={`/official/update/${issue.id}`}>
                      <Button variant="clay" size="sm" className="text-[11px] gap-1 py-1 px-2.5">
                        <Camera className="w-3 h-3" />
                        <span>Upload After</span>
                      </Button>
                    </Link>
                  </div>
                </Card>
              );
            })
          )}
        </div>
      </div>

      <AssetDetailSlideOver
        isOpen={isSlideOverOpen}
        onClose={() => setIsSlideOverOpen(false)}
        issue={selectedIssue}
        asset={selectedAsset}
        mode="official"
        onStatusChange={handleStatusChange}
      />
    </div>
  );
}
