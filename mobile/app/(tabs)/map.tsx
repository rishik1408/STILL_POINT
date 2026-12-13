// ============================================================
// STILL POINT Mobile — Tab 1: Interactive Map
// Full-viewport Leaflet WebView with collapsible minimalist filters
// and postMessage -> native AssetDetailSheet.
// ============================================================

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';
import {
  Crosshair,
  Plus,
  RefreshCw,
  Search,
  SlidersHorizontal,
} from 'lucide-react-native';
import { AssetDetailSheet } from '@/components/AssetDetailSheet';
import {
  fetchAssets,
  fetchAuthorities,
  fetchIssues,
} from '@/lib/data-service';
import {
  buildLeafletMapHtml,
  serializeMapData,
} from '@/lib/leaflet-map-html';
import { openDefectNavigation } from '@/lib/navigation';
import {
  calculateHaversineMeters,
  PROXIMITY_RADIUS_METERS,
  proximityTracker,
  type UserGeoCoords,
} from '@/lib/proximity-service';
import {
  COLORS,
  FONT_FAMILIES,
  FONT_SIZES,
  FONT_WEIGHTS,
  MAP_DEFAULT_CENTER,
  RADII,
  SPACING,
} from '@/theme/tokens';
import { Asset, Authority, Issue } from '@/types';

const SEVERITY_PILLS = [
  { key: 'all', label: 'All' },
  { key: '4', label: 'S4' },
  { key: '3', label: 'S3' },
  { key: '2', label: 'S2' },
  { key: '1', label: 'S1' },
];

const ASSET_TYPE_PILLS = [
  { key: 'road', label: 'Roads' },
  { key: 'bus_stop', label: 'Stops' },
  { key: 'footpath', label: 'Footpaths' },
  { key: 'overbridge', label: 'Bridges' },
];

export default function CitizenMapScreen() {
  const router = useRouter();
  const webViewRef = useRef<WebView<Record<string, unknown>> | null>(null);
  const [mapReady, setMapReady] = useState(false);

  const [assets, setAssets] = useState<Asset[]>([]);
  const [issues, setIssues] = useState<Issue[]>([]);
  const [authorities, setAuthorities] = useState<Authority[]>([]);
  const [loading, setLoading] = useState(true);

  const [searchQuery, setSearchQuery] = useState('');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [selectedAssetType, setSelectedAssetType] = useState('all');
  const [selectedSeverity, setSelectedSeverity] = useState('all');

  const [selectedIssue, setSelectedIssue] = useState<Issue | null>(null);
  const [selectedAsset, setSelectedAsset] = useState<Asset | null>(null);
  const [sheetVisible, setSheetVisible] = useState(false);
  const [userCoords, setUserCoords] = useState<UserGeoCoords | null>(null);
  const [navigatedIssueId, setNavigatedIssueId] = useState<string | null>(null);
  const [returnedFromNavIssueId, setReturnedFromNavIssueId] = useState<string | null>(null);

  const mapHtml = useMemo(() => buildLeafletMapHtml(MAP_DEFAULT_CENTER, 11), []);

  const loadMapData = useCallback(async () => {
    try {
      setLoading(true);
      const [loadedAssets, loadedIssues, loadedAuths] = await Promise.all([
        fetchAssets(),
        fetchIssues(),
        fetchAuthorities(),
      ]);
      setAssets(loadedAssets);
      setIssues(loadedIssues);
      setAuthorities(loadedAuths);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadMapData();
  }, [loadMapData]);

  // Subscribe to live user GPS coordinates from proximity monitoring
  useEffect(() => {
    return proximityTracker.subscribe((state) => {
      setUserCoords(state.userCoords);
    });
  }, []);

  // Enable post-arrival "Update Defect" when returning from external Google Maps navigation
  useEffect(() => {
    if (!navigatedIssueId) return;
    let leftForeground = false;
    const sub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'background' || nextState === 'inactive') {
        leftForeground = true;
      } else if (nextState === 'active' && leftForeground) {
        setReturnedFromNavIssueId(navigatedIssueId);
      }
    });
    return () => sub.remove();
  }, [navigatedIssueId]);

  const filteredIssues = useMemo(() => {
    return issues.filter((issue) => {
      if (selectedSeverity !== 'all' && String(issue.severity) !== selectedSeverity) {
        return false;
      }
      if (selectedAssetType !== 'all' && issue.asset?.asset_type !== selectedAssetType) {
        return false;
      }
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchesName = issue.asset?.name.toLowerCase().includes(q);
        const matchesCategory = issue.category.toLowerCase().includes(q);
        const matchesWard = issue.authority?.ward_name.toLowerCase().includes(q);
        if (!matchesName && !matchesCategory && !matchesWard) return false;
      }
      return true;
    });
  }, [issues, selectedSeverity, selectedAssetType, searchQuery]);

  const filteredAssets = useMemo(() => {
    return assets.filter((asset) => {
      if (selectedAssetType !== 'all' && asset.asset_type !== selectedAssetType) {
        return false;
      }
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        return (
          asset.name.toLowerCase().includes(q) ||
          Boolean(asset.authority?.ward_name?.toLowerCase().includes(q))
        );
      }
      return true;
    });
  }, [assets, selectedAssetType, searchQuery]);

  useEffect(() => {
    if (!mapReady || !webViewRef.current) return;
    const payload = serializeMapData(filteredAssets, filteredIssues, authorities);
    const script = `window.updateStillPointMap && window.updateStillPointMap(${JSON.stringify(payload)}); true;`;
    webViewRef.current.injectJavaScript(script);
  }, [mapReady, filteredAssets, filteredIssues, authorities]);

  useEffect(() => {
    if (!mapReady || !webViewRef.current || !userCoords) return;
    const accuracy = userCoords.accuracy ?? 25;
    const script = `window.updateUserLocation && window.updateUserLocation(${userCoords.lat}, ${userCoords.lng}, ${accuracy}); true;`;
    webViewRef.current.injectJavaScript(script);
  }, [mapReady, userCoords]);

  const handleWebViewMessage = (event: WebViewMessageEvent) => {
    try {
      const msg = JSON.parse(event.nativeEvent.data) as {
        type: 'map_ready' | 'select_issue' | 'select_asset' | 'tile_fallback';
        id?: string;
        provider?: string;
      };

      if (msg.type === 'map_ready') {
        setMapReady(true);
        return;
      }

      if (msg.type === 'tile_fallback') {
        return;
      }

      if (msg.type === 'select_issue' && msg.id) {
        const found = issues.find((i) => i.id === msg.id) || null;
        if (found) {
          setSelectedIssue(found);
          setSelectedAsset(found.asset || null);
          setSheetVisible(true);
        }
        return;
      }

      if (msg.type === 'select_asset' && msg.id) {
        const foundAsset = assets.find((a) => a.id === msg.id) || null;
        if (foundAsset) {
          const matchingIssue = issues.find((i) => i.asset_id === foundAsset.id) || null;
          setSelectedAsset(foundAsset);
          setSelectedIssue(matchingIssue);
          setSheetVisible(true);
        }
      }
    } catch {
      // Ignore malformed bridge messages
    }
  };

  const hasFilters =
    selectedAssetType !== 'all' || selectedSeverity !== 'all' || Boolean(searchQuery.trim());

  const resetFilters = () => {
    setSelectedAssetType('all');
    setSelectedSeverity('all');
    setSearchQuery('');
  };

  const handleCenterOnUser = () => {
    if (!mapReady || !webViewRef.current || !userCoords) return;
    const script = `window.centerOnUser && window.centerOnUser(${userCoords.lat}, ${userCoords.lng}); true;`;
    webViewRef.current.injectJavaScript(script);
  };

  const selectedLat = selectedIssue?.lat ?? selectedAsset?.lat;
  const selectedLng = selectedIssue?.lng ?? selectedAsset?.lng;
  const selectedIssueDistance = useMemo(() => {
    if (
      !userCoords ||
      typeof selectedLat !== 'number' ||
      typeof selectedLng !== 'number'
    ) {
      return null;
    }
    return calculateHaversineMeters(
      userCoords.lat,
      userCoords.lng,
      selectedLat,
      selectedLng
    );
  }, [userCoords, selectedLat, selectedLng]);

  const canUpdateSelectedDefect = Boolean(
    selectedIssue &&
      selectedIssue.status !== 'Verified Closed' &&
      ((selectedIssueDistance !== null &&
        selectedIssueDistance <= PROXIMITY_RADIUS_METERS) ||
        returnedFromNavIssueId === selectedIssue.id)
  );

  return (
    <View style={styles.container}>
      {/* Sleek Single-Row Search & Action Bar */}
      <View style={styles.controlsPanel}>
        <View style={styles.searchRow}>
          <View style={styles.searchInputWrap}>
            <Search size={15} color={COLORS.moss} />
            <TextInput
              style={styles.searchInput}
              placeholder="Search map..."
              placeholderTextColor={COLORS.sage}
              value={searchQuery}
              onChangeText={setSearchQuery}
            />
          </View>

          <Pressable
            onPress={() => setFiltersOpen((prev) => !prev)}
            style={[styles.iconAction, filtersOpen && styles.iconActionActive]}
            accessibilityLabel="Toggle filters"
          >
            <SlidersHorizontal
              size={16}
              color={filtersOpen ? COLORS.stone : COLORS.bark}
            />
            {hasFilters ? <View style={styles.filterDot} /> : null}
          </Pressable>

          <Pressable
            onPress={loadMapData}
            style={styles.iconAction}
            accessibilityLabel="Refresh map data"
          >
            <RefreshCw size={16} color={COLORS.bark} />
          </Pressable>
        </View>

        {/* Expandable Minimal Filter Strip */}
        {filtersOpen ? (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.pillsRow}
          >
            {SEVERITY_PILLS.map((p) => {
              const active = selectedSeverity === p.key;
              const handleCenterOnUser = () => {
    if (!mapReady || !webViewRef.current || !userCoords) return;
    const script = `window.centerOnUser && window.centerOnUser(${userCoords.lat}, ${userCoords.lng}); true;`;
    webViewRef.current.injectJavaScript(script);
  };

  const selectedLat = selectedIssue?.lat ?? selectedAsset?.lat;
  const selectedLng = selectedIssue?.lng ?? selectedAsset?.lng;
  const selectedIssueDistance = useMemo(() => {
    if (
      !userCoords ||
      typeof selectedLat !== 'number' ||
      typeof selectedLng !== 'number'
    ) {
      return null;
    }
    return calculateHaversineMeters(
      userCoords.lat,
      userCoords.lng,
      selectedLat,
      selectedLng
    );
  }, [userCoords, selectedLat, selectedLng]);

  const canUpdateSelectedDefect = Boolean(
    selectedIssue &&
      selectedIssue.status !== 'Verified Closed' &&
      ((selectedIssueDistance !== null &&
        selectedIssueDistance <= PROXIMITY_RADIUS_METERS) ||
        returnedFromNavIssueId === selectedIssue.id)
  );

  return (
                <Pressable
                  key={p.key}
                  onPress={() => setSelectedSeverity(p.key)}
                  style={[styles.pill, active && styles.pillActive]}
                >
                  <Text style={[styles.pillText, active && styles.pillTextActive]}>
                    {p.label}
                  </Text>
                </Pressable>
              );
            })}
            <View style={styles.pillDivider} />
            {ASSET_TYPE_PILLS.map((p) => {
              const active = selectedAssetType === p.key;
              const handleCenterOnUser = () => {
    if (!mapReady || !webViewRef.current || !userCoords) return;
    const script = `window.centerOnUser && window.centerOnUser(${userCoords.lat}, ${userCoords.lng}); true;`;
    webViewRef.current.injectJavaScript(script);
  };

  const selectedLat = selectedIssue?.lat ?? selectedAsset?.lat;
  const selectedLng = selectedIssue?.lng ?? selectedAsset?.lng;
  const selectedIssueDistance = useMemo(() => {
    if (
      !userCoords ||
      typeof selectedLat !== 'number' ||
      typeof selectedLng !== 'number'
    ) {
      return null;
    }
    return calculateHaversineMeters(
      userCoords.lat,
      userCoords.lng,
      selectedLat,
      selectedLng
    );
  }, [userCoords, selectedLat, selectedLng]);

  const canUpdateSelectedDefect = Boolean(
    selectedIssue &&
      selectedIssue.status !== 'Verified Closed' &&
      ((selectedIssueDistance !== null &&
        selectedIssueDistance <= PROXIMITY_RADIUS_METERS) ||
        returnedFromNavIssueId === selectedIssue.id)
  );

  return (
                <Pressable
                  key={p.key}
                  onPress={() =>
                    setSelectedAssetType((prev) => (prev === p.key ? 'all' : p.key))
                  }
                  style={[styles.pill, active && styles.pillActive]}
                >
                  <Text style={[styles.pillText, active && styles.pillTextActive]}>
                    {p.label}
                  </Text>
                </Pressable>
              );
            })}
            {hasFilters ? (
              <Pressable onPress={resetFilters} style={styles.resetPill}>
                <Text style={styles.resetPillText}>Reset</Text>
              </Pressable>
            ) : null}
          </ScrollView>
        ) : null}
      </View>

      {/* Full-Viewport Leaflet Map WebView */}
      <View style={styles.mapContainer}>
        <WebView<Record<string, unknown>>
          ref={webViewRef}
          originWhitelist={['*']}
          source={{ html: mapHtml }}
          onMessage={handleWebViewMessage}
          javaScriptEnabled
          domStorageEnabled
          style={styles.webview}
        />

        {loading ? (
          <View pointerEvents="none" style={styles.loadingOverlay}>
            <View style={styles.loadingBadge}>
              <ActivityIndicator size="small" color={COLORS.clay} />
              <Text style={styles.loadingBadgeText}>Loading...</Text>
            </View>
          </View>
        ) : null}

        {userCoords ? (
          <Pressable
            onPress={handleCenterOnUser}
            style={({ pressed }) => [styles.recenterBtn, pressed && { opacity: 0.85 }]}
            accessibilityLabel="Center map on my location"
          >
            <Crosshair size={18} color={COLORS.bark} />
          </Pressable>
        ) : null}

        <Pressable
          onPress={() => router.push('/(tabs)/report')}
          style={({ pressed }) => [styles.fab, pressed && { opacity: 0.9 }]}
        >
          <Plus size={18} color={COLORS.clay} />
          <Text style={styles.fabText}>Report</Text>
        </Pressable>
      </View>

      <AssetDetailSheet
        visible={sheetVisible}
        onClose={() => setSheetVisible(false)}
        issue={selectedIssue}
        asset={selectedAsset}
        distanceMeters={selectedIssueDistance}
        canUpdateDefect={canUpdateSelectedDefect}
        onNavigateToDefect={(navLat, navLng, navIssue) => {
          if (navIssue?.id) {
            setNavigatedIssueId(navIssue.id);
          }
          openDefectNavigation(navLat, navLng);
        }}
        onUpdateDefect={(issueToUpdate) =>
          router.push({
            pathname: '/verify-issue/[id]',
            params: { id: issueToUpdate.id },
          } as never)
        }
        onReportNearby={() => router.push('/(tabs)/report')}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.stone,
  },
  controlsPanel: {
    backgroundColor: COLORS.stone,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.linen,
    paddingHorizontal: SPACING.md,
    paddingVertical: 10,
    gap: 8,
  },
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  searchInputWrap: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: COLORS.white,
    borderWidth: 1,
    borderColor: COLORS.linen,
    borderRadius: RADII.md,
    paddingHorizontal: 10,
    height: 38,
  },
  searchInput: {
    flex: 1,
    fontFamily: FONT_FAMILIES.sans,
    fontSize: FONT_SIZES.sm,
    color: COLORS.bark,
    paddingVertical: 0,
  },
  iconAction: {
    width: 38,
    height: 38,
    borderRadius: RADII.md,
    backgroundColor: COLORS.white,
    borderWidth: 1,
    borderColor: COLORS.linen,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  iconActionActive: {
    backgroundColor: COLORS.bark,
    borderColor: COLORS.bark,
  },
  filterDot: {
    position: 'absolute',
    top: 6,
    right: 6,
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: COLORS.clay,
  },
  pillsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingTop: 2,
  },
  pill: {
    paddingHorizontal: 11,
    paddingVertical: 5,
    borderRadius: RADII.full,
    backgroundColor: COLORS.white,
    borderWidth: 1,
    borderColor: COLORS.linen,
  },
  pillActive: {
    backgroundColor: COLORS.bark,
    borderColor: COLORS.bark,
  },
  pillText: {
    fontFamily: FONT_FAMILIES.sans,
    fontSize: FONT_SIZES.xs,
    fontWeight: FONT_WEIGHTS.medium,
    color: COLORS.moss,
  },
  pillTextActive: {
    color: COLORS.stone,
    fontWeight: FONT_WEIGHTS.semibold,
  },
  pillDivider: {
    width: 1,
    height: 16,
    backgroundColor: COLORS.linen,
    marginHorizontal: 2,
  },
  resetPill: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: RADII.full,
    backgroundColor: 'rgba(197, 138, 102, 0.16)',
  },
  resetPillText: {
    fontFamily: FONT_FAMILIES.sans,
    fontSize: FONT_SIZES.xs,
    fontWeight: FONT_WEIGHTS.semibold,
    color: COLORS.clayText,
  },
  mapContainer: {
    flex: 1,
    position: 'relative',
  },
  webview: {
    flex: 1,
    backgroundColor: COLORS.stone,
  },
  loadingOverlay: {
    position: 'absolute',
    top: 12,
    alignSelf: 'center',
  },
  loadingBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: 'rgba(246, 244, 239, 0.94)',
    borderWidth: 1,
    borderColor: COLORS.linen,
    borderRadius: RADII.full,
    paddingHorizontal: 14,
    paddingVertical: 6,
  },
  loadingBadgeText: {
    fontFamily: FONT_FAMILIES.sans,
    fontSize: FONT_SIZES.xs,
    fontWeight: FONT_WEIGHTS.semibold,
    color: COLORS.moss,
  },
  recenterBtn: {
    position: 'absolute',
    right: 16,
    bottom: 72,
    width: 44,
    height: 44,
    borderRadius: RADII.full,
    backgroundColor: COLORS.white,
    borderWidth: 1,
    borderColor: COLORS.linen,
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 4,
    shadowColor: COLORS.bark,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.16,
    shadowRadius: 4,
  },
  fab: {
    position: 'absolute',
    right: 16,
    bottom: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: COLORS.bark,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: RADII.full,
    borderWidth: 1,
    borderColor: COLORS.barkLight,
    elevation: 4,
    shadowColor: COLORS.bark,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.22,
    shadowRadius: 5,
  },
  fabText: {
    fontFamily: FONT_FAMILIES.sans,
    fontSize: FONT_SIZES.sm,
    fontWeight: FONT_WEIGHTS.semibold,
    color: COLORS.stone,
  },
});
