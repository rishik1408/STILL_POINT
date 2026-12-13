// ============================================================
// STILL POINT Mobile — Tab 3: Minimalist Asset Registry
// Scannable cards with search, unified filter pills, condition bar,
// and tap-through to AssetDetailSheet.
// ============================================================

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  FlatList,
  Image,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import { Search } from 'lucide-react-native';
import { AssetDetailSheet } from '@/components/AssetDetailSheet';
import { StillPointLogo } from '@/components/StillPointLogo';
import {
  Button,
  Card,
  EmptyState,
  LoadingState,
} from '@/components/ui';
import { resolveImageSource } from '@/lib/bengaluru-images';
import { fetchAssets, fetchIssues } from '@/lib/data-service';
import { openDefectNavigation } from '@/lib/navigation';
import {
  ASSET_TYPE_CONFIG,
  COLORS,
  FONT_FAMILIES,
  FONT_SIZES,
  FONT_WEIGHTS,
  RADII,
  SPACING,
} from '@/theme/tokens';
import { Asset, Issue } from '@/types';

type RegistryFilterKey =
  | 'all'
  | 'open'
  | 'fixed'
  | 'road'
  | 'footpath'
  | 'bus_stop'
  | 'overbridge';

const UNIFIED_FILTERS: Array<{ key: RegistryFilterKey; label: string }> = [
  { key: 'all', label: 'All' },
  { key: 'open', label: 'Open' },
  { key: 'fixed', label: 'Fixed' },
  { key: 'road', label: 'Roads' },
  { key: 'footpath', label: 'Footpaths' },
  { key: 'bus_stop', label: 'Stops' },
  { key: 'overbridge', label: 'Bridges' },
];

export default function AssetRegistryScreen() {
  const router = useRouter();
  const [assets, setAssets] = useState<Asset[]>([]);
  const [issues, setIssues] = useState<Issue[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const [searchQuery, setSearchQuery] = useState('');
  const [activeFilter, setActiveFilter] = useState<RegistryFilterKey>('all');

  const [selectedAsset, setSelectedAsset] = useState<Asset | null>(null);
  const [selectedIssue, setSelectedIssue] = useState<Issue | null>(null);
  const [sheetVisible, setSheetVisible] = useState(false);

  const loadData = useCallback(async (isRefresh = false) => {
    try {
      if (isRefresh) setRefreshing(true);
      else setLoading(true);

      const [loadedAssets, loadedIssues] = await Promise.all([
        fetchAssets(),
        fetchIssues(),
      ]);
      setAssets(loadedAssets);
      setIssues(loadedIssues);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const assetStatsMap = useMemo(() => {
    const map: Record<string, { openCount: number; fixedCount: number; latestIssue?: Issue }> = {};
    for (const issue of issues) {
      if (!issue.asset_id) continue;
      if (!map[issue.asset_id]) {
        map[issue.asset_id] = { openCount: 0, fixedCount: 0, latestIssue: issue };
      }
      if (issue.status === 'Verified Closed') {
        map[issue.asset_id].fixedCount += 1;
      } else {
        map[issue.asset_id].openCount += 1;
      }
    }
    return map;
  }, [issues]);

  const filteredAssets = useMemo(() => {
    return assets.filter((asset) => {
      const stats = assetStatsMap[asset.id] || { openCount: 0, fixedCount: 0 };

      if (activeFilter === 'open' && stats.openCount === 0) return false;
      if (activeFilter === 'fixed' && stats.fixedCount === 0) return false;
      if (
        (activeFilter === 'road' ||
          activeFilter === 'footpath' ||
          activeFilter === 'bus_stop' ||
          activeFilter === 'overbridge') &&
        asset.asset_type !== activeFilter
      ) {
        return false;
      }

      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        return (
          asset.name.toLowerCase().includes(q) ||
          Boolean(asset.authority?.ward_name?.toLowerCase().includes(q)) ||
          asset.asset_type.toLowerCase().includes(q)
        );
      }

      return true;
    });
  }, [assets, assetStatsMap, activeFilter, searchQuery]);

  const openDetails = (asset: Asset) => {
    const linked = assetStatsMap[asset.id]?.latestIssue || null;
    setSelectedAsset(asset);
    setSelectedIssue(linked);
    setSheetVisible(true);
  };

  const renderAssetItem = ({ item: asset }: { item: Asset }) => {
    const stats = assetStatsMap[asset.id] || { openCount: 0, fixedCount: 0 };
    const score = asset.condition_score ?? 100;
    const scoreColor =
      score > 70 ? COLORS.moss : score > 40 ? COLORS.clay : COLORS.danger;
    const typeInfo = ASSET_TYPE_CONFIG[asset.asset_type] || {
      label: asset.asset_type,
      icon: '🏛️',
    };
    const shortZone =
      asset.authority?.ward_name?.split('(')[0]?.trim() || 'BBMP Zone';

    const statusCue =
      stats.openCount > 0
        ? { text: `${stats.openCount} open`, color: COLORS.clayText }
        : stats.fixedCount > 0
          ? { text: `${stats.fixedCount} fixed`, color: COLORS.moss }
          : { text: 'Healthy', color: COLORS.sage };

    const photoSource = resolveImageSource(asset.photo_url);

    return (
      <Card variant="white" style={styles.assetCard}>
        <Pressable
          onPress={() => openDetails(asset)}
          style={({ pressed }) => [styles.cardPressable, pressed && { opacity: 0.85 }]}
        >
          <View style={styles.topRow}>
            {photoSource ? (
              <Image
                source={photoSource}
                style={styles.thumbImage}
                resizeMode="cover"
              />
            ) : (
              <View style={styles.emojiTile}>
                <Text style={styles.emojiText}>{typeInfo.icon}</Text>
              </View>
            )}

            <View style={styles.assetInfo}>
              <Text style={styles.assetName} numberOfLines={2}>
                {asset.name}
              </Text>
              <View style={styles.subRow}>
                <Text style={styles.zoneText} numberOfLines={1}>
                  {shortZone}
                </Text>
                <Text style={styles.sepDot}>·</Text>
                <Text style={[styles.statusCue, { color: statusCue.color }]}>
                  {statusCue.text}
                </Text>
              </View>
            </View>

            <View style={styles.scorePill}>
              <Text style={[styles.scoreValue, { color: scoreColor }]}>{score}</Text>
            </View>
          </View>
        </Pressable>

        {/* Thin 3px Condition Bar along bottom edge */}
        <View style={styles.progressTrack}>
          <View
            style={[
              styles.progressFill,
              {
                width: `${Math.min(100, Math.max(0, score))}%`,
                backgroundColor: scoreColor,
              },
            ]}
          />
        </View>
      </Card>
    );
  };

  return (
    <View style={styles.container}>
      <AssetDetailSheet
        visible={sheetVisible}
        onClose={() => setSheetVisible(false)}
        asset={selectedAsset}
        issue={selectedIssue}
        onNavigateToDefect={(navLat, navLng) => openDefectNavigation(navLat, navLng)}
        onUpdateDefect={(issueToUpdate) =>
          router.push({
            pathname: '/verify-issue/[id]',
            params: { id: issueToUpdate.id },
          } as never)
        }
        onReportNearby={() => router.push('/(tabs)/report')}
      />

      <FlatList
        data={loading ? [] : filteredAssets}
        keyExtractor={(item) => item.id}
        renderItem={renderAssetItem}
        contentContainerStyle={styles.listContent}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => loadData(true)}
            tintColor={COLORS.clay}
            colors={[COLORS.clay]}
          />
        }
        ListHeaderComponent={
          <View style={styles.headerBlock}>
            <View style={styles.searchWrap}>
              <Search size={15} color={COLORS.moss} />
              <TextInput
                style={styles.searchInput}
                placeholder="Search assets..."
                placeholderTextColor={COLORS.sage}
                value={searchQuery}
                onChangeText={setSearchQuery}
              />
            </View>

            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.pillsRow}
            >
              {UNIFIED_FILTERS.map((f) => {
                const active = activeFilter === f.key;
                return (
                  <Pressable
                    key={f.key}
                    onPress={() => setActiveFilter(f.key)}
                    style={[styles.pill, active && styles.pillActive]}
                  >
                    <Text style={[styles.pillText, active && styles.pillTextActive]}>
                      {f.label}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>
        }
        ListEmptyComponent={
          loading ? (
            <LoadingState message="Loading..." />
          ) : (
            <EmptyState
              icon={
                <StillPointLogo
                  size={28}
                  variant="minimal"
                  color={COLORS.moss}
                  irisColor={COLORS.clay}
                />
              }
              title="No assets found"
              action={
                <Button
                  title="Report Issue"
                  variant="primary"
                  size="sm"
                  onPress={() => router.push('/(tabs)/report')}
                />
              }
            />
          )
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.stone,
  },
  listContent: {
    padding: SPACING.base,
    gap: 10,
    paddingBottom: 28,
  },
  headerBlock: {
    gap: 10,
    marginBottom: 4,
  },
  searchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: COLORS.white,
    borderWidth: 1,
    borderColor: COLORS.linen,
    borderRadius: RADII.md,
    paddingHorizontal: 12,
    height: 40,
  },
  searchInput: {
    flex: 1,
    fontFamily: FONT_FAMILIES.sans,
    fontSize: FONT_SIZES.sm,
    color: COLORS.bark,
    paddingVertical: 0,
  },
  pillsRow: {
    flexDirection: 'row',
    gap: 6,
  },
  pill: {
    paddingHorizontal: 12,
    paddingVertical: 6,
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
  assetCard: {
    padding: 0,
    overflow: 'hidden',
  },
  cardPressable: {
    padding: 14,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  thumbImage: {
    width: 48,
    height: 48,
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.linen,
    backgroundColor: COLORS.linen,
  },
  emojiTile: {
    width: 48,
    height: 48,
    borderRadius: RADII.sm,
    backgroundColor: COLORS.stone,
    borderWidth: 1,
    borderColor: COLORS.linen,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emojiText: {
    fontSize: 17,
  },
  assetInfo: {
    flex: 1,
    gap: 3,
  },
  assetName: {
    fontFamily: FONT_FAMILIES.serif,
    fontSize: FONT_SIZES.md,
    fontWeight: FONT_WEIGHTS.bold,
    color: COLORS.bark,
    lineHeight: 19,
  },
  subRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  zoneText: {
    fontFamily: FONT_FAMILIES.sans,
    fontSize: FONT_SIZES.xs,
    color: COLORS.moss,
    flexShrink: 1,
  },
  sepDot: {
    fontSize: FONT_SIZES.xs,
    color: COLORS.sage,
  },
  statusCue: {
    fontFamily: FONT_FAMILIES.sans,
    fontSize: FONT_SIZES.xs,
    fontWeight: FONT_WEIGHTS.semibold,
  },
  scorePill: {
    minWidth: 34,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: RADII.full,
    backgroundColor: COLORS.stone,
    borderWidth: 1,
    borderColor: COLORS.linen,
    alignItems: 'center',
  },
  scoreValue: {
    fontFamily: FONT_FAMILIES.mono,
    fontSize: FONT_SIZES.xs,
    fontWeight: FONT_WEIGHTS.bold,
  },
  progressTrack: {
    height: 3,
    backgroundColor: COLORS.linenLight,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
  },
});
