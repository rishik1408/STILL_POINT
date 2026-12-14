// ============================================================
// STILL POINT Mobile — Tab 4: Minimalist Audit & SLA Screen
// Clean 2-tab view: Audits (before/after verification) & SLA countdowns
// ============================================================

import React, { useCallback, useEffect, useState } from 'react';
import {
  Alert,
  Image,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import * as Location from 'expo-location';
import {
  AlertTriangle,
  Bot,
  Camera,
  CheckCircle2,
  ShieldCheck,
  XCircle,
} from 'lucide-react-native';
import { CameraCaptureModal } from '@/components/CameraCaptureModal';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  LoadingState,
  SeverityBadge,
  StatusBadge,
} from '@/components/ui';
import { auditRepairPair } from '@/lib/ai-service';
import { resolveImageSource } from '@/lib/bengaluru-images';
import {
  addIssueMedia,
  fetchIssues,
  updateIssueStatus,
  uploadMediaFromUri,
} from '@/lib/data-service';
import { getSLAStatus } from '@/lib/utils';
import {
  COLORS,
  FONT_FAMILIES,
  FONT_SIZES,
  FONT_WEIGHTS,
  RADII,
  SPACING,
} from '@/lib/theme';
import { AIAuditResult, Issue } from '@/types';

export default function AuditorScreen() {
  const [activeTab, setActiveTab] = useState<'auditor' | 'followup'>('auditor');
  const [issues, setIssues] = useState<Issue[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const [auditingIssueId, setAuditingIssueId] = useState<string | null>(null);
  const [auditResults, setAuditResults] = useState<Record<string, AIAuditResult>>({});

  const [captureTargetIssueId, setCaptureTargetIssueId] = useState<string | null>(null);
  const [capturedAfterUris, setCapturedAfterUris] = useState<Record<string, string>>({});

  const loadIssues = useCallback(async (isRefresh = false) => {
    try {
      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      const data = await fetchIssues();
      setIssues(data);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    loadIssues();
  }, [loadIssues]);

  const pendingAuditIssues = issues.filter(
    (i) => i.status === 'Repair Claimed' || i.status === 'Verified Closed'
  );

  const trackedIssues = issues.filter(
    (i) =>
      i.status === 'Reported' ||
      i.status === 'In Progress' ||
      i.status === 'Escalated'
  );

  const handleAfterPhotoCaptured = (result: { uri: string; width: number; height: number }) => {
    if (!captureTargetIssueId) return;
    setCapturedAfterUris((prev) => ({
      ...prev,
      [captureTargetIssueId]: result.uri,
    }));
    setCaptureTargetIssueId(null);
  };

  const triggerAudit = async (issue: Issue) => {
    setAuditingIssueId(issue.id);

    try {
      const beforeUrl =
        issue.media?.find((m) => m.stage === 'before')?.file_url || '';

      let afterUrl =
        issue.media?.find((m) => m.stage === 'after')?.file_url || '';

      const localAfterUri = capturedAfterUris[issue.id];
      if (localAfterUri) {
        const uploadRes = await uploadMediaFromUri(localAfterUri, 'audits');
        if (uploadRes.success && uploadRes.publicUrl) {
          afterUrl = uploadRes.publicUrl;

          let coords: { lat: number; lng: number } | null = null;
          try {
            const perm = await Location.getForegroundPermissionsAsync();
            if (perm.granted) {
              const pos = await Location.getCurrentPositionAsync({
                accuracy: Location.Accuracy.Balanced,
              });
              coords = { lat: pos.coords.latitude, lng: pos.coords.longitude };
            }
          } catch {
            // Optional GPS tag
          }
          await addIssueMedia(issue.id, afterUrl, 'after', coords);
        }
      }

      const result = await auditRepairPair({
        beforeUrl,
        afterUrl,
        defectCategory: issue.category,
      });

      setAuditResults((prev) => ({
        ...prev,
        [issue.id]: result,
      }));

      if (result.verdict === 'Resolved' && !result.requires_human_review) {
        await updateIssueStatus(
          issue.id,
          'Verified Closed',
          result.reasoning || 'Automated inspection verified repair.',
          result.verdict,
          result.confidence
        );

        setIssues((prev) =>
          prev.map((item) =>
            item.id === issue.id ? { ...item, status: 'Verified Closed' } : item
          )
        );
      }
    } catch (err) {
      Alert.alert(
        'Audit error',
        err instanceof Error ? err.message : 'Unable to run verification.'
      );
    } finally {
      setAuditingIssueId(null);
    }
  };

  return (
    <View style={styles.container}>
      <CameraCaptureModal
        visible={Boolean(captureTargetIssueId)}
        title="After Photo"
        onClose={() => setCaptureTargetIssueId(null)}
        onCaptured={handleAfterPhotoCaptured}
      />

      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => loadIssues(true)}
            tintColor={COLORS.clay}
            colors={[COLORS.clay]}
          />
        }
        showsVerticalScrollIndicator={false}
      >
        {/* Clean 2-Tab Segmented Switcher */}
        <View style={styles.segmentWrap}>
          <Pressable
            onPress={() => setActiveTab('auditor')}
            style={[
              styles.segmentBtn,
              activeTab === 'auditor' && styles.segmentBtnActive,
            ]}
          >
            <Text
              style={[
                styles.segmentText,
                activeTab === 'auditor' && styles.segmentTextActive,
              ]}
            >
              Audits ({pendingAuditIssues.length})
            </Text>
          </Pressable>

          <Pressable
            onPress={() => setActiveTab('followup')}
            style={[
              styles.segmentBtn,
              activeTab === 'followup' && styles.segmentBtnActive,
            ]}
          >
            <Text
              style={[
                styles.segmentText,
                activeTab === 'followup' && styles.segmentTextActive,
              ]}
            >
              SLA ({trackedIssues.length})
            </Text>
          </Pressable>
        </View>

        {loading ? (
          <LoadingState message="Loading..." />
        ) : activeTab === 'auditor' ? (
          <View style={styles.sectionStack}>
            {pendingAuditIssues.length === 0 ? (
              <EmptyState
                icon={<CheckCircle2 size={24} color={COLORS.moss} />}
                title="No repairs to verify"
              />
            ) : (
              pendingAuditIssues.map((issue) => {
                const audit = auditResults[issue.id];
                const isRunning = auditingIssueId === issue.id;
                const beforePhoto = issue.media?.find((m) => m.stage === 'before')?.file_url;
                const existingAfter = issue.media?.find((m) => m.stage === 'after')?.file_url;
                const localAfter = capturedAfterUris[issue.id];
                const displayAfter = localAfter || existingAfter;
                const beforeSource = resolveImageSource(beforePhoto);
                const afterSource = resolveImageSource(displayAfter);
                const shortZone =
                  issue.authority?.ward_name?.split('(')[0]?.trim() || 'BBMP';

                return (
                  <Card key={issue.id} variant="white" style={styles.issueCard}>
                    <View style={styles.issueHeader}>
                      <View style={styles.titleRow}>
                        <Text style={styles.issueTitle} numberOfLines={1}>
                          {issue.category}
                        </Text>
                        <StatusBadge status={issue.status} />
                      </View>
                      <Text style={styles.subLine} numberOfLines={1}>
                        {issue.asset?.name || 'Corridor'} · {shortZone}
                      </Text>
                    </View>

                    {/* Side-by-Side Photo Pair */}
                    <View style={styles.photoPair}>
                      <View style={styles.photoFrame}>
                        {beforeSource ? (
                          <Image
                            source={beforeSource}
                            style={styles.photoImg}
                            resizeMode="cover"
                          />
                        ) : (
                          <Text style={styles.noPhotoText}>No photo</Text>
                        )}
                        <View style={styles.photoPill}>
                          <Text style={styles.photoPillText}>Before</Text>
                        </View>
                      </View>

                      <View style={[styles.photoFrame, styles.photoFrameAfter]}>
                        {afterSource ? (
                          <Image
                            source={afterSource}
                            style={styles.photoImg}
                            resizeMode="cover"
                          />
                        ) : (
                          <Text style={styles.noPhotoText}>Tap After Photo</Text>
                        )}
                        <View style={styles.photoPill}>
                          <Text style={styles.photoPillText}>After</Text>
                        </View>
                      </View>
                    </View>

                    {/* Compact Verdict Box */}
                    {audit ? (
                      <View
                        style={[
                          styles.verdictBox,
                          audit.verdict === 'Resolved'
                            ? styles.verdictResolved
                            : audit.verdict === 'Partially Patched'
                              ? styles.verdictPartial
                              : styles.verdictUnresolved,
                        ]}
                      >
                        <View style={styles.verdictHeader}>
                          <View style={styles.verdictTitleRow}>
                            {audit.verdict === 'Resolved' ? (
                              <CheckCircle2 size={15} color={COLORS.moss} />
                            ) : audit.verdict === 'Partially Patched' ? (
                              <AlertTriangle size={15} color={COLORS.clay} />
                            ) : (
                              <XCircle size={15} color={COLORS.danger} />
                            )}
                            <Text style={styles.verdictTitle}>
                              {audit.verdict} · {((audit.confidence || 0.9) * 100).toFixed(0)}%
                            </Text>
                          </View>
                          {audit.requires_human_review ? (
                            <Badge label="Needs manual review" variant="amber" />
                          ) : null}
                        </View>

                        <Text style={styles.verdictReasoning}>{audit.reasoning}</Text>
                      </View>
                    ) : null}

                    {/* Action Row */}
                    {issue.status === 'Repair Claimed' ? (
                      <View style={styles.auditBtnRow}>
                        <Button
                          title="After Photo"
                          variant="outline"
                          size="sm"
                          leftIcon={<Camera size={14} color={COLORS.bark} />}
                          onPress={() => setCaptureTargetIssueId(issue.id)}
                          style={styles.flex}
                        />
                        <Button
                          title="Verify"
                          variant="primary"
                          size="sm"
                          loading={isRunning}
                          leftIcon={<Bot size={14} color={COLORS.clay} />}
                          onPress={() => triggerAudit(issue)}
                          style={styles.flex}
                        />
                      </View>
                    ) : (
                      <Badge
                        label="Verified"
                        variant="moss"
                        icon={<CheckCircle2 size={12} color={COLORS.stone} />}
                      />
                    )}
                  </Card>
                );
              })
            )}
          </View>
        ) : (
          <View style={styles.sectionStack}>
            {trackedIssues.length === 0 ? (
              <EmptyState
                icon={<ShieldCheck size={24} color={COLORS.moss} />}
                title="No active SLA tickets"
              />
            ) : (
              trackedIssues.map((issue) => {
                const slaInfo = getSLAStatus(issue.sla_due_at);
                const shortZone =
                  issue.authority?.ward_name?.split('(')[0]?.trim() || 'BBMP';

                return (
                  <Card key={issue.id} variant="white" style={styles.slaItemCard}>
                    <View style={styles.slaTopRow}>
                      <View style={styles.slaTitleLeft}>
                        <Text style={styles.slaTitle} numberOfLines={1}>
                          {issue.category}
                        </Text>
                        <SeverityBadge severity={issue.severity} compact />
                      </View>
                      <Text
                        style={[
                          styles.slaCountdown,
                          { color: slaInfo.isBreached ? COLORS.danger : COLORS.moss },
                        ]}
                      >
                        {slaInfo.label}
                      </Text>
                    </View>

                    <View style={styles.slaBottomRow}>
                      <Text style={styles.subLine} numberOfLines={1}>
                        {issue.asset?.name || 'Corridor'} · {shortZone}
                      </Text>
                      {issue.escalation_count > 0 ? (
                        <Badge label="Escalated" variant="red" />
                      ) : null}
                    </View>
                  </Card>
                );
              })
            )}
          </View>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.stone,
  },
  flex: {
    flex: 1,
  },
  content: {
    padding: SPACING.base,
    gap: 14,
    paddingBottom: 32,
  },
  segmentWrap: {
    flexDirection: 'row',
    backgroundColor: COLORS.chrome,
    borderWidth: 1,
    borderColor: COLORS.linen,
    borderRadius: RADII.md,
    padding: 3,
    gap: 4,
  },
  segmentBtn: {
    flex: 1,
    paddingVertical: 9,
    borderRadius: RADII.sm,
    alignItems: 'center',
  },
  segmentBtnActive: {
    backgroundColor: COLORS.bark,
  },
  segmentText: {
    fontFamily: FONT_FAMILIES.sansSemiBold,
    fontSize: FONT_SIZES.xs,
    fontWeight: FONT_WEIGHTS.semibold,
    color: COLORS.moss,
  },
  segmentTextActive: {
    color: COLORS.stone,
  },
  sectionStack: {
    gap: 12,
  },
  issueCard: {
    gap: 12,
  },
  issueHeader: {
    gap: 4,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  issueTitle: {
    flex: 1,
    fontFamily: FONT_FAMILIES.heading,
    fontSize: FONT_SIZES.base,
    fontWeight: FONT_WEIGHTS.bold,
    color: COLORS.bark,
  },
  subLine: {
    flex: 1,
    fontFamily: FONT_FAMILIES.sans,
    fontSize: FONT_SIZES.xs,
    color: COLORS.moss,
  },
  photoPair: {
    flexDirection: 'row',
    gap: 10,
  },
  photoFrame: {
    flex: 1,
    aspectRatio: 4 / 3,
    borderRadius: RADII.md,
    overflow: 'hidden',
    backgroundColor: COLORS.stone,
    borderWidth: 1,
    borderColor: COLORS.linen,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  photoFrameAfter: {
    borderColor: 'rgba(94, 111, 99, 0.35)',
  },
  photoImg: {
    width: '100%',
    height: '100%',
  },
  photoPill: {
    position: 'absolute',
    left: 6,
    bottom: 6,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: RADII.full,
    backgroundColor: 'rgba(38, 48, 42, 0.82)',
  },
  photoPillText: {
    fontFamily: FONT_FAMILIES.sans,
    fontSize: 10,
    fontWeight: FONT_WEIGHTS.semibold,
    color: COLORS.stone,
  },
  noPhotoText: {
    fontFamily: FONT_FAMILIES.sans,
    fontSize: FONT_SIZES.xs,
    color: COLORS.sage,
    textAlign: 'center',
    paddingHorizontal: 8,
  },
  verdictBox: {
    borderRadius: RADII.md,
    borderWidth: 1,
    padding: 11,
    gap: 6,
  },
  verdictResolved: {
    backgroundColor: 'rgba(94, 111, 99, 0.1)',
    borderColor: 'rgba(94, 111, 99, 0.3)',
  },
  verdictPartial: {
    backgroundColor: 'rgba(197, 138, 102, 0.14)',
    borderColor: 'rgba(197, 138, 102, 0.35)',
  },
  verdictUnresolved: {
    backgroundColor: 'rgba(168, 72, 53, 0.12)',
    borderColor: 'rgba(168, 72, 53, 0.35)',
  },
  verdictHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 6,
  },
  verdictTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  verdictTitle: {
    fontFamily: FONT_FAMILIES.serif,
    fontSize: FONT_SIZES.sm,
    fontWeight: FONT_WEIGHTS.bold,
    color: COLORS.bark,
  },
  verdictReasoning: {
    fontFamily: FONT_FAMILIES.sans,
    fontSize: FONT_SIZES.xs,
    color: COLORS.bark,
    lineHeight: 17,
  },
  auditBtnRow: {
    flexDirection: 'row',
    gap: 8,
  },
  slaItemCard: {
    gap: 6,
    paddingVertical: 12,
  },
  slaTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  slaTitleLeft: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  slaTitle: {
    fontFamily: FONT_FAMILIES.serif,
    fontSize: FONT_SIZES.md,
    fontWeight: FONT_WEIGHTS.bold,
    color: COLORS.bark,
    flexShrink: 1,
  },
  slaCountdown: {
    fontFamily: FONT_FAMILIES.mono,
    fontSize: FONT_SIZES.xs,
    fontWeight: FONT_WEIGHTS.bold,
  },
  slaBottomRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
});
