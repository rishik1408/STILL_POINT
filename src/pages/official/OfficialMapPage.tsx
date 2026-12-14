import { useState, useEffect, useCallback, useRef } from 'react';
import { MapView } from '@/components/map/MapView';
import { AssetDetailSlideOver } from '@/components/map/AssetDetailSlideOver';
import { fetchAssets, fetchIssues, fetchAuthorities } from '@/lib/data-service';
import {
  applyRealtimeIssueEvent,
  RealtimeConnectionStatus,
  subscribeToIssuesRealtime,
} from '@/lib/realtime-issues';
import { Asset, Issue, Authority } from '@/types';
import { Radio, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/shared';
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

  return (
    <div className="space-y-6">
      <div className="bg-[#EDE9E0] p-6 rounded-2xl border border-[#E4E0D6] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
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
            All 8 official BBMP Bengaluru spatial zones with real-time pins for reported and resolved citizen tickets.
          </p>
        </div>
        <Button
          variant="stone"
          size="sm"
          onClick={loadData}
          loading={loading}
          className="border-[#E4E0D6]"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          <span>Refresh Pins</span>
        </Button>
      </div>

      <div className="bg-[#EDE9E0] p-4 sm:p-6 rounded-2xl border border-[#E4E0D6]">
        <div className="h-[620px] rounded-xl overflow-hidden border border-[#E4E0D6]">
          <MapView
            issues={issues}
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

      <AssetDetailSlideOver
        isOpen={isSlideOverOpen}
        onClose={() => setIsSlideOverOpen(false)}
        issue={selectedIssue}
        asset={selectedAsset}
      />
    </div>
  );
}
