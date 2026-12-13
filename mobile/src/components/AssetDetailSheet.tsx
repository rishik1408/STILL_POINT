// ============================================================
// STILL POINT Mobile Asset & Issue Detail Bottom Sheet
// Minimalist presentation of issue photos, summary, Zone/SLA, and timeline
// ============================================================

import React from 'react';
import {
  Image,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Camera, MapPin, Navigation, X } from 'lucide-react-native';
import { Button, SeverityBadge, StatusBadge } from '@/components/ui';
import { resolveImageSource } from '@/lib/bengaluru-images';
import { formatDateTime, getSLAStatus } from '@/lib/utils';
import {
  COLORS,
  FONT_FAMILIES,
  FONT_SIZES,
  FONT_WEIGHTS,
  RADII,
  SPACING,
} from '@/theme/tokens';
import { Asset, Issue } from '@/types';

interface AssetDetailSheetProps {
  visible: boolean;
  onClose: () => void;
  issue: Issue | null;
  asset: Asset | null;
  onReportNearby?: () => void;
  onNavigateToDefect?: (lat: number, lng: number, issue?: Issue | null) => void;
  onUpdateDefect?: (issue: Issue) => void;
  canUpdateDefect?: boolean;
  distanceMeters?: number | null;
}

export function AssetDetailSheet({
  visible,
  onClose,
  issue,
  asset,
  onReportNearby,
  onNavigateToDefect,
  onUpdateDefect,
  canUpdateDefect = false,
  distanceMeters = null,
}: AssetDetailSheetProps) {
  if (!issue && !asset) return null;

  const currentAsset = issue?.asset || asset;
  const slaInfo = issue ? getSLAStatus(issue.sla_due_at) : null;
  const lat = issue?.lat ?? currentAsset?.lat;
  const lng = issue?.lng ?? currentAsset?.lng;
  const activeAuthority = issue?.authority || currentAsset?.authority;
  const shortZone = activeAuthority?.ward_name?.split('(')[0]?.trim() || 'Bengaluru';
  const summaryText =
    issue?.human_final_json?.technical_summary ||
    issue?.ai_raw_json?.technical_summary ||
    '';

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onClose}
    >
      <View style={styles.backdrop}>
        <Pressable style={styles.backdropTap} onPress={onClose} />
        <View style={styles.sheet}>
          <View style={styles.handleRow}>
            <View style={styles.handleBar} />
          </View>

          <View style={styles.header}>
            <View style={styles.headerMeta}>
              <Text style={styles.idText}>
                #{(issue?.id || currentAsset?.id || '').slice(0, 8).toUpperCase()}
              </Text>
              {issue ? <StatusBadge status={issue.status} /> : null}
            </View>
            <Pressable
              onPress={onClose}
              style={styles.closeBtn}
              accessibilityLabel="Close details"
            >
              <X size={18} color={COLORS.moss} />
            </Pressable>
          </View>

          <ScrollView
            style={styles.scroll}
            contentContainerStyle={styles.scrollContent}
            showsVerticalScrollIndicator={false}
          >
            {issue?.media && issue.media.length > 0 ? (
              <View style={styles.photoGrid}>
                {issue.media.map((m) => {
                  const src = resolveImageSource(m.file_url);
                  if (!src) return null;
                  return (
                    <View key={m.id} style={styles.photoBox}>
                      <Image
                        source={src}
                        style={styles.photoImg}
                        resizeMode="cover"
                      />
                      <View style={styles.stageTag}>
                        <Text style={styles.stageTagText}>
                          {m.stage.charAt(0).toUpperCase() + m.stage.slice(1)}
                        </Text>
                      </View>
                    </View>
                  );
                })}
              </View>
            ) : currentAsset?.photo_url && resolveImageSource(currentAsset.photo_url) ? (
              <View style={styles.assetBannerBox}>
                <Image
                  source={resolveImageSource(currentAsset.photo_url)!}
                  style={styles.photoImg}
                  resizeMode="cover"
                />
              </View>
            ) : null}

            <View style={styles.section}>
              <View style={styles.badgeRow}>
                {issue ? <SeverityBadge severity={issue.severity} compact /> : null}
                <Text style={styles.categoryTag}>
                  {issue
                    ? issue.category
                    : (currentAsset?.asset_type || '').replace('_', ' ')}
                </Text>
              </View>
              <Text style={styles.mainTitle}>
                {currentAsset?.name || issue?.category || 'Municipal Asset'}
              </Text>
              {lat !== undefined && lng !== undefined ? (
                <View style={styles.coordRow}>
                  <MapPin size={13} color={COLORS.clay} />
                  <Text style={styles.coordText}>
                    {lat.toFixed(4)}, {lng.toFixed(4)}
                  </Text>
                </View>
              ) : null}
            </View>

            {issue && summaryText ? (
              <View style={styles.summaryBox}>
                <Text style={styles.bodyText}>{summaryText}</Text>
                {issue.human_final_json?.user_note ? (
                  <Text style={styles.noteText}>
                    “{issue.human_final_json.user_note}”
                  </Text>
                ) : null}
              </View>
            ) : null}

            {/* Compact 2-Column Metadata Row */}
            <View style={styles.metaGrid}>
              <View style={styles.metaCell}>
                <Text style={styles.metaCellLabel}>Zone</Text>
                <Text style={styles.metaCellValue} numberOfLines={2}>
                  {shortZone}
                </Text>
              </View>

              <View
                style={[
                  styles.metaCell,
                  slaInfo?.isBreached ? styles.metaCellBreached : undefined,
                ]}
              >
                <Text style={styles.metaCellLabel}>
                  {issue && slaInfo ? 'SLA' : 'Condition'}
                </Text>
                <Text
                  style={[
                    styles.metaCellValue,
                    slaInfo?.isBreached ? { color: COLORS.dangerText } : undefined,
                  ]}
                >
                  {issue && slaInfo
                    ? slaInfo.label
                    : `${currentAsset?.condition_score ?? 100}/100`}
                </Text>
              </View>
            </View>

            {/* Minimal Activity Timeline */}
            {issue ? (
              <View style={styles.section}>
                <Text style={styles.sectionLabel}>Activity</Text>
                <View style={styles.timeline}>
                  <View style={styles.timelineItem}>
                    <View style={[styles.timelineDot, { backgroundColor: COLORS.bark }]} />
                    <View style={styles.timelineBody}>
                      <View style={styles.timelineRow}>
                        <Text style={styles.timelineTitle}>Reported</Text>
                        <Text style={styles.timelineDate}>
                          {formatDateTime(issue.created_at)}
                        </Text>
                      </View>
                    </View>
                  </View>

                  {issue.status_updates?.map((u) => (
                    <View key={u.id} style={styles.timelineItem}>
                      <View
                        style={[
                          styles.timelineDot,
                          {
                            backgroundColor:
                              u.new_status === 'Verified Closed'
                                ? COLORS.moss
                                : u.new_status === 'Escalated'
                                  ? COLORS.danger
                                  : COLORS.clay,
                          },
                        ]}
                      />
                      <View style={styles.timelineBody}>
                        <View style={styles.timelineRow}>
                          <Text style={styles.timelineTitle}>{u.new_status}</Text>
                          <Text style={styles.timelineDate}>
                            {formatDateTime(u.created_at)}
                          </Text>
                        </View>
                        {u.notes ? <Text style={styles.timelineNotes}>{u.notes}</Text> : null}
                        {u.audit_verdict ? (
                          <Text style={styles.auditInline}>Audit: {u.audit_verdict}</Text>
                        ) : null}
                      </View>
                    </View>
                  ))}
                </View>
              </View>
            ) : null}
          </ScrollView>

          {typeof lat === 'number' && typeof lng === 'number' ||
          onReportNearby ||
          (issue && issue.status !== 'Verified Closed' && canUpdateDefect && onUpdateDefect) ? (
            <View style={styles.footer}>
              {typeof distanceMeters === 'number' ? (
                <Text style={styles.distanceCaption}>
                  ~{Math.max(1, Math.round(distanceMeters))}m away
                </Text>
              ) : null}
              <View style={styles.footerActions}>
                {typeof lat === 'number' &&
                typeof lng === 'number' &&
                onNavigateToDefect ? (
                  <Button
                    title="Navigate to Defect"
                    variant="outline"
                    size="md"
                    leftIcon={<Navigation size={15} color={COLORS.bark} />}
                    onPress={() => onNavigateToDefect(lat, lng, issue)}
                    style={styles.footerBtn}
                  />
                ) : null}

                {issue &&
                issue.status !== 'Verified Closed' &&
                canUpdateDefect &&
                onUpdateDefect ? (
                  <Button
                    title="Update Defect"
                    variant="clay"
                    size="md"
                    leftIcon={<Camera size={15} color={COLORS.white} />}
                    onPress={() => {
                      onClose();
                      onUpdateDefect(issue);
                    }}
                    style={styles.footerBtn}
                  />
                ) : onReportNearby ? (
                  <Button
                    title="Report Nearby"
                    variant="primary"
                    size="md"
                    onPress={() => {
                      onClose();
                      onReportNearby();
                    }}
                    style={styles.footerBtn}
                  />
                ) : null}
              </View>
            </View>
          ) : null}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(38, 48, 42, 0.45)',
    justifyContent: 'flex-end',
  },
  backdropTap: {
    flex: 1,
  },
  sheet: {
    maxHeight: '82%',
    backgroundColor: COLORS.stone,
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    borderTopWidth: 1,
    borderColor: COLORS.linen,
    overflow: 'hidden',
  },
  handleRow: {
    alignItems: 'center',
    paddingTop: 10,
    paddingBottom: 2,
    backgroundColor: COLORS.white,
  },
  handleBar: {
    width: 36,
    height: 4,
    borderRadius: 2,
    backgroundColor: COLORS.linen,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: SPACING.base,
    paddingVertical: 10,
    backgroundColor: COLORS.white,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.linen,
  },
  headerMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  idText: {
    fontFamily: FONT_FAMILIES.mono,
    fontSize: FONT_SIZES.xs,
    fontWeight: FONT_WEIGHTS.bold,
    color: COLORS.moss,
  },
  closeBtn: {
    width: 30,
    height: 30,
    borderRadius: RADII.full,
    backgroundColor: COLORS.stone,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scroll: {
    flexGrow: 0,
  },
  scrollContent: {
    padding: SPACING.base,
    gap: 14,
  },
  photoGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  photoBox: {
    width: '48%',
    aspectRatio: 16 / 10,
    borderRadius: RADII.md,
    overflow: 'hidden',
    backgroundColor: COLORS.linen,
    borderWidth: 1,
    borderColor: COLORS.linen,
  },
  assetBannerBox: {
    width: '100%',
    aspectRatio: 16 / 9,
    borderRadius: RADII.md,
    overflow: 'hidden',
    backgroundColor: COLORS.linen,
    borderWidth: 1,
    borderColor: COLORS.linen,
  },
  photoImg: {
    width: '100%',
    height: '100%',
  },
  stageTag: {
    position: 'absolute',
    left: 6,
    bottom: 6,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: RADII.full,
    backgroundColor: 'rgba(38, 48, 42, 0.82)',
  },
  stageTagText: {
    fontFamily: FONT_FAMILIES.sans,
    fontSize: 10,
    fontWeight: FONT_WEIGHTS.semibold,
    color: COLORS.stone,
  },
  section: {
    gap: 6,
  },
  badgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
  },
  categoryTag: {
    fontFamily: FONT_FAMILIES.sans,
    fontSize: FONT_SIZES.xs,
    fontWeight: FONT_WEIGHTS.semibold,
    color: COLORS.moss,
    textTransform: 'capitalize',
  },
  mainTitle: {
    fontFamily: FONT_FAMILIES.serif,
    fontSize: FONT_SIZES.lg,
    fontWeight: FONT_WEIGHTS.bold,
    color: COLORS.bark,
    lineHeight: 24,
  },
  coordRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  coordText: {
    fontFamily: FONT_FAMILIES.mono,
    fontSize: FONT_SIZES.xs,
    color: COLORS.moss,
  },
  summaryBox: {
    backgroundColor: COLORS.white,
    borderRadius: RADII.md,
    borderWidth: 1,
    borderColor: COLORS.linen,
    padding: 12,
    gap: 6,
  },
  bodyText: {
    fontFamily: FONT_FAMILIES.sans,
    fontSize: FONT_SIZES.sm,
    color: COLORS.bark,
    lineHeight: 19,
  },
  noteText: {
    fontFamily: FONT_FAMILIES.sans,
    fontSize: FONT_SIZES.xs,
    fontStyle: 'italic',
    color: COLORS.moss,
  },
  metaGrid: {
    flexDirection: 'row',
    gap: 10,
  },
  metaCell: {
    flex: 1,
    backgroundColor: COLORS.white,
    borderRadius: RADII.md,
    borderWidth: 1,
    borderColor: COLORS.linen,
    padding: 12,
    gap: 3,
  },
  metaCellBreached: {
    backgroundColor: 'rgba(168, 72, 53, 0.08)',
    borderColor: 'rgba(168, 72, 53, 0.25)',
  },
  metaCellLabel: {
    fontFamily: FONT_FAMILIES.sans,
    fontSize: FONT_SIZES.xxs,
    fontWeight: FONT_WEIGHTS.semibold,
    color: COLORS.sage,
    textTransform: 'uppercase',
    letterSpacing: 0.8,
  },
  metaCellValue: {
    fontFamily: FONT_FAMILIES.serif,
    fontSize: FONT_SIZES.md,
    fontWeight: FONT_WEIGHTS.bold,
    color: COLORS.bark,
  },
  sectionLabel: {
    fontFamily: FONT_FAMILIES.sans,
    fontSize: FONT_SIZES.xs,
    fontWeight: FONT_WEIGHTS.semibold,
    color: COLORS.moss,
    marginBottom: 4,
  },
  timeline: {
    borderLeftWidth: 1.5,
    borderLeftColor: COLORS.linen,
    marginLeft: 5,
    paddingLeft: 14,
    gap: 12,
  },
  timelineItem: {
    position: 'relative',
  },
  timelineDot: {
    position: 'absolute',
    left: -19,
    top: 4,
    width: 9,
    height: 9,
    borderRadius: 5,
    borderWidth: 1.5,
    borderColor: COLORS.stone,
  },
  timelineBody: {
    gap: 2,
  },
  timelineRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  timelineTitle: {
    fontFamily: FONT_FAMILIES.sans,
    fontSize: FONT_SIZES.sm,
    fontWeight: FONT_WEIGHTS.semibold,
    color: COLORS.bark,
  },
  timelineDate: {
    fontFamily: FONT_FAMILIES.mono,
    fontSize: 10,
    color: COLORS.sage,
  },
  timelineNotes: {
    fontFamily: FONT_FAMILIES.sans,
    fontSize: FONT_SIZES.xs,
    color: COLORS.moss,
    lineHeight: 16,
  },
  auditInline: {
    fontFamily: FONT_FAMILIES.mono,
    fontSize: 10,
    fontWeight: FONT_WEIGHTS.semibold,
    color: COLORS.moss,
    marginTop: 2,
  },
  footer: {
    padding: SPACING.base,
    backgroundColor: COLORS.white,
    borderTopWidth: 1,
    borderTopColor: COLORS.linen,
    gap: 8,
  },
  distanceCaption: {
    fontFamily: FONT_FAMILIES.mono,
    fontSize: FONT_SIZES.xs,
    color: COLORS.moss,
  },
  footerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  footerBtn: {
    flex: 1,
  },
});
