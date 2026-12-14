// ============================================================
// STILL POINT Mobile — Pre-Existing Defect Photo Verification
// Opened from a 100m proximity local notification tap (/verify-issue/[id]).
// Strictly attaches media + status_update to an existing public.issues row;
// NEVER inserts a duplicate issue row.
// ============================================================

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Image,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import NetInfo from '@react-native-community/netinfo';
import {
  AlertCircle,
  ArrowLeft,
  Camera,
  CheckCircle2,
  Lock,
  MapPin,
  RefreshCw,
  Unlock,
  WifiOff,
} from 'lucide-react-native';
import {
  CameraCaptureModal,
  type GeotaggedCaptureResult,
} from '@/components/CameraCaptureModal';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  LoadingState,
  SeverityBadge,
  StatusBadge,
} from '@/components/ui';
import { analyzeDefectPhoto } from '@/lib/ai-service';
import { BBMP_FALLBACK_ISSUES } from '@/lib/bbmp-fallback';
import { resolveImageSource } from '@/lib/bengaluru-images';
import {
  fetchIssueById,
  submitExistingIssueVerificationUpdate,
} from '@/lib/data-service';
import {
  checkIsOnline,
  isNetStateOnline,
  offlineQueue,
} from '@/lib/offline-queue';
import { proximityTracker } from '@/lib/proximity-service';
import { sanitizeDeepLinkIssueId } from '@/lib/security';
import { evaluateSubmissionLock } from '@/lib/submission-guard';
import {
  COLORS,
  FONT_FAMILIES,
  FONT_SIZES,
  FONT_WEIGHTS,
  RADII,
  SPACING,
} from '@/theme/tokens';
import { AIReportResult, Issue, ProximityAssessment } from '@/types';

const ASSESSMENT_OPTIONS: ProximityAssessment[] = [
  'Still unresolved',
  'Work in progress',
  'Repaired',
];

export default function VerifyIssueScreen() {
  const params = useLocalSearchParams<{ id?: string | string[] }>();
  const rawIssueId = Array.isArray(params.id) ? params.id[0] : params.id;
  const issueId = useMemo(
    () => sanitizeDeepLinkIssueId(rawIssueId),
    [rawIssueId]
  );
  const invalidLink = Boolean(rawIssueId && !issueId);
  const router = useRouter();

  const [issue, setIssue] = useState<Issue | null>(null);
  const [loading, setLoading] = useState(true);
  const [isOnline, setIsOnline] = useState(true);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [capture, setCapture] = useState<GeotaggedCaptureResult | null>(null);
  const [aiCheck, setAiCheck] = useState<AIReportResult | null>(null);
  const [checkingAi, setCheckingAi] = useState(false);
  const [aiOverride, setAiOverride] = useState(false);
  const [assessment, setAssessment] =
    useState<ProximityAssessment>('Still unresolved');
  const [comment, setComment] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submittedMode, setSubmittedMode] = useState<'online' | 'offline' | null>(
    null
  );

  useEffect(() => {
    checkIsOnline().then(setIsOnline).catch(() => setIsOnline(true));
    const unsubscribe = NetInfo.addEventListener((state) => {
      setIsOnline(isNetStateOnline(state));
    });
    return unsubscribe;
  }, []);

  const loadIssue = useCallback(async () => {
    if (!issueId) {
      setIssue(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const live = await fetchIssueById(issueId);
      if (live) {
        setIssue(live);
      } else {
        const fallback =
          BBMP_FALLBACK_ISSUES.find((item) => item.id === issueId) || null;
        setIssue(fallback);
      }
    } catch {
      const fallback =
        BBMP_FALLBACK_ISSUES.find((item) => item.id === issueId) || null;
      setIssue(fallback);
    } finally {
      setLoading(false);
    }
  }, [issueId]);

  useEffect(() => {
    loadIssue();
  }, [loadIssue]);

  const referenceImageSource = useMemo(() => {
    if (!issue) return undefined;
    const beforeUri = issue.media?.find((m) => m.stage === 'before')?.file_url;
    const firstMediaUri = issue.media?.[0]?.file_url;
    return resolveImageSource(beforeUri || firstMediaUri || issue.asset?.photo_url);
  }, [issue]);

  const handleBack = () => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/(tabs)/map');
    }
  };

  const handlePhotoCaptured = async (res: GeotaggedCaptureResult) => {
    setCapture(res);
    setCameraOpen(false);
    setAiCheck(null);
    setAiOverride(false);

    if (!isOnline) return;
    setCheckingAi(true);
    try {
      const checked = await analyzeDefectPhoto({
        photoUri: res.uri,
        lat: res.lat,
        lng: res.lng,
        userNotes: comment.trim() || undefined,
      });
      setAiCheck(checked);
    } catch {
      // Non-fatal offline/network issue during pre-check
    } finally {
      setCheckingAi(false);
    }
  };

  const handleSubmit = async () => {
    if (!issue || !capture) {
      Alert.alert('Photo Required', 'Capture a geotagged photo before submitting.');
      return;
    }

    setSubmitting(true);
    try {
      const online = await checkIsOnline();
      if (!online) {
        await offlineQueue.enqueueIssueUpdate({
          issueId: issue.id,
          currentStatus: issue.status,
          assessment,
          comment: comment.trim(),
          aiOverride,
          photoUri: capture.uri,
          lat: capture.lat,
          lng: capture.lng,
          timestamp: capture.timestamp,
        });
        proximityTracker.markIssueUpdated(issue.id);
        setSubmittedMode('offline');
        return;
      }

      const res = await submitExistingIssueVerificationUpdate({
        issueId: issue.id,
        currentStatus: issue.status,
        assessment,
        comment: comment.trim(),
        aiOverride,
        photoUri: capture.uri,
        lat: capture.lat,
        lng: capture.lng,
      });

      if (!res.success) {
        Alert.alert('Update Failed', res.error || 'Could not submit update.');
        return;
      }

      proximityTracker.markIssueUpdated(issue.id);
      setSubmittedMode('online');
    } catch {
      await offlineQueue.enqueueIssueUpdate({
        issueId: issue.id,
        currentStatus: issue.status,
        assessment,
        comment: comment.trim(),
        aiOverride,
        photoUri: capture.uri,
        lat: capture.lat,
        lng: capture.lng,
        timestamp: capture.timestamp,
      });
      proximityTracker.markIssueUpdated(issue.id);
      setSubmittedMode('offline');
    } finally {
      setSubmitting(false);
    }
  };

  const ticketCode = issueId
    ? `STP-${issueId.slice(0, 6).toUpperCase()}`
    : 'DEFECT UPDATE';

  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
      <View style={styles.topBar}>
        <Pressable
          onPress={handleBack}
          style={styles.backBtn}
          accessibilityLabel="Go back"
        >
          <ArrowLeft size={18} color={COLORS.bark} />
        </Pressable>
        <View style={styles.topBarCenter}>
          <Text style={styles.topBarEyebrow}>PROXIMITY UPDATE</Text>
          <Text style={styles.topBarTitle}>{ticketCode}</Text>
        </View>
        {!isOnline ? (
          <Badge
            label="Offline"
            variant="amber"
            icon={<WifiOff size={11} color={COLORS.clayText} />}
          />
        ) : (
          <View style={styles.topBarSpacer} />
        )}
      </View>

      {loading ? (
        <LoadingState message="Loading defect..." />
      ) : !issue ? (
        <View style={styles.emptyWrap}>
          <EmptyState
            icon={<MapPin size={26} color={COLORS.moss} />}
            title={invalidLink ? 'Invalid defect link' : 'Defect not found'}
            action={<Button title="Back to Map" onPress={handleBack} />}
          />
        </View>
      ) : submittedMode ? (
        <View style={styles.successWrap}>
          <Card variant="white" style={styles.successCard}>
            <View style={styles.successIconWrap}>
              <CheckCircle2 size={32} color={COLORS.mapClosed} />
            </View>
            <Text style={styles.successTitle}>
              {submittedMode === 'online' ? 'Update Submitted' : 'Queued Offline'}
            </Text>
            <Text style={styles.successMeta}>
              {submittedMode === 'online'
                ? `${ticketCode} · ${assessment}`
                : `${ticketCode} will sync automatically when online`}
            </Text>
            <Button
              title="Back to Map"
              variant="clay"
              onPress={() => router.replace('/(tabs)/map')}
              style={styles.successBtn}
            />
          </Card>
        </View>
      ) : (
        <KeyboardAvoidingView
          style={styles.flex}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <ScrollView
            style={styles.flex}
            contentContainerStyle={styles.scrollContent}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            {/* Pre-Existing Defect Summary Card */}
            <Card variant="white" style={styles.card}>
              {referenceImageSource ? (
                <View style={styles.refPhotoBox}>
                  <Image
                    source={referenceImageSource}
                    style={styles.refPhoto}
                    resizeMode="cover"
                  />
                </View>
              ) : null}

              <View style={styles.badgeRow}>
                <SeverityBadge severity={issue.severity} />
                <StatusBadge status={issue.status} />
              </View>

              <Text style={styles.issueTitle}>
                {issue.asset?.name || issue.category}
              </Text>
              <Text style={styles.issueCategory}>{issue.category}</Text>

              <View style={styles.locRow}>
                <MapPin size={13} color={COLORS.clay} />
                <Text style={styles.locText} numberOfLines={1}>
                  {issue.authority?.ward_name?.split('(')[0]?.trim() || 'Bengaluru'}
                  {typeof issue.lat === 'number' && typeof issue.lng === 'number'
                    ? ` · ${issue.lat.toFixed(4)}° N, ${issue.lng.toFixed(4)}° E`
                    : ''}
                </Text>
              </View>
            </Card>

            {/* Geotagged Photo Capture Card */}
            <Card variant="white" style={styles.card}>
              <Text style={styles.sectionLabel}>Photo Evidence</Text>

              {capture ? (
                <View style={styles.capturedWrap}>
                  <View style={styles.capturedPhotoBox}>
                    <Image
                      source={{ uri: capture.uri }}
                      style={styles.capturedPhoto}
                      resizeMode="cover"
                    />
                  </View>
                  <View style={styles.captureMetaRow}>
                    <Text style={styles.captureMetaText} numberOfLines={1}>
                      {capture.lat.toFixed(4)}° N, {capture.lng.toFixed(4)}° E
                    </Text>
                    <Pressable
                      onPress={() => setCameraOpen(true)}
                      style={styles.retakeBtn}
                    >
                      <RefreshCw size={13} color={COLORS.bark} />
                      <Text style={styles.retakeText}>Retake</Text>
                    </Pressable>
                  </View>
                </View>
              ) : (
                <Pressable
                  onPress={() => setCameraOpen(true)}
                  style={styles.capturePrompt}
                >
                  <View style={styles.captureIconCircle}>
                    <Camera size={24} color={COLORS.clay} />
                  </View>
                  <Text style={styles.capturePromptText}>Take Geotagged Photo</Text>
                </Pressable>
              )}
            </Card>

            {/* Status Assessment Selector */}
            <Card variant="white" style={styles.card}>
              <Text style={styles.sectionLabel}>Site Status</Text>
              <View style={styles.pillList}>
                {ASSESSMENT_OPTIONS.map((option) => {
                  const selected = assessment === option;
                  return (
                    <Pressable
                      key={option}
                      onPress={() => setAssessment(option)}
                      style={[
                        styles.pillOption,
                        selected && styles.pillOptionSelected,
                      ]}
                    >
                      <Text
                        style={[
                          styles.pillOptionText,
                          selected && styles.pillOptionTextSelected,
                        ]}
                      >
                        {option}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              <Text style={[styles.sectionLabel, styles.noteLabel]}>
                Comment
              </Text>
              <TextInput
                value={comment}
                onChangeText={setComment}
                placeholder="Add a brief note (optional)"
                placeholderTextColor={COLORS.sage}
                multiline
                maxLength={280}
                style={styles.commentInput}
              />
            </Card>

            {(() => {
              const lockState = evaluateSubmissionLock(aiCheck, aiOverride);
              const handleToggleLock = () => {
                if (aiOverride) {
                  setAiOverride(false);
                  return;
                }
                Alert.alert(
                  'Override AI Check',
                  'Override AI check and submit anyway?',
                  [
                    { text: 'Cancel', style: 'cancel' },
                    {
                      text: 'Override',
                      style: 'destructive',
                      onPress: () => setAiOverride(true),
                    },
                  ]
                );
              };

              return (
                <>
                  {lockState.isBlockedByAi ? (
                    <View style={styles.aiBlockBanner}>
                      <AlertCircle size={16} color={COLORS.danger} />
                      <Text style={styles.aiBlockText}>{lockState.warningReason}</Text>
                    </View>
                  ) : null}

                  <View style={styles.submitRow}>
                    {lockState.isBlockedByAi ? (
                      <Pressable
                        onPress={handleToggleLock}
                        accessibilityLabel="Override AI submission lock"
                        style={[
                          styles.lockBtn,
                          aiOverride && styles.lockBtnUnlocked,
                        ]}
                      >
                        {aiOverride ? (
                          <Unlock size={18} color={COLORS.clayText} />
                        ) : (
                          <Lock size={18} color={COLORS.danger} />
                        )}
                      </Pressable>
                    ) : null}
                    <Button
                      title={
                        checkingAi
                          ? 'Checking photo...'
                          : isOnline
                            ? 'Submit Update'
                            : 'Save Offline Update'
                      }
                      variant="clay"
                      size="lg"
                      disabled={!capture || checkingAi || lockState.isSubmitDisabled}
                      loading={submitting || checkingAi}
                      onPress={handleSubmit}
                      style={styles.flex}
                    />
                  </View>
                </>
              );
            })()}
          </ScrollView>
        </KeyboardAvoidingView>
      )}

      <CameraCaptureModal
        visible={cameraOpen}
        title="Verification Photo"
        onClose={() => setCameraOpen(false)}
        onCaptured={handlePhotoCaptured}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: COLORS.stone,
  },
  flex: {
    flex: 1,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: SPACING.base,
    paddingVertical: SPACING.sm,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.linen,
    backgroundColor: COLORS.stone,
  },
  backBtn: {
    width: 38,
    height: 38,
    borderRadius: RADII.full,
    backgroundColor: COLORS.linenLight,
    alignItems: 'center',
    justifyContent: 'center',
  },
  topBarCenter: {
    alignItems: 'center',
  },
  topBarEyebrow: {
    fontFamily: FONT_FAMILIES.mono,
    fontSize: 9,
    fontWeight: FONT_WEIGHTS.bold,
    color: COLORS.moss,
    letterSpacing: 1,
  },
  topBarTitle: {
    fontFamily: FONT_FAMILIES.serif,
    fontSize: FONT_SIZES.base,
    fontWeight: FONT_WEIGHTS.bold,
    color: COLORS.bark,
  },
  topBarSpacer: {
    width: 38,
  },
  scrollContent: {
    padding: SPACING.base,
    gap: SPACING.md,
    paddingBottom: SPACING['2xl'],
  },
  card: {
    gap: SPACING.sm,
  },
  refPhotoBox: {
    height: 165,
    borderRadius: RADII.md,
    overflow: 'hidden',
    backgroundColor: COLORS.linen,
    marginBottom: 4,
  },
  refPhoto: {
    width: '100%',
    height: '100%',
  },
  badgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
    flexWrap: 'wrap',
  },
  issueTitle: {
    fontFamily: FONT_FAMILIES.serif,
    fontSize: FONT_SIZES.lg,
    fontWeight: FONT_WEIGHTS.bold,
    color: COLORS.bark,
  },
  issueCategory: {
    fontFamily: FONT_FAMILIES.mono,
    fontSize: FONT_SIZES.xs,
    fontWeight: FONT_WEIGHTS.bold,
    color: COLORS.moss,
    textTransform: 'uppercase',
  },
  locRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  locText: {
    fontFamily: FONT_FAMILIES.mono,
    fontSize: FONT_SIZES.xs,
    color: COLORS.moss,
    flex: 1,
  },
  sectionLabel: {
    fontFamily: FONT_FAMILIES.mono,
    fontSize: FONT_SIZES.xxs,
    fontWeight: FONT_WEIGHTS.bold,
    color: COLORS.moss,
    textTransform: 'uppercase',
    letterSpacing: 0.7,
  },
  noteLabel: {
    marginTop: SPACING.xs,
  },
  capturePrompt: {
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: COLORS.sage,
    borderRadius: RADII.md,
    paddingVertical: SPACING.xl,
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACING.sm,
    backgroundColor: COLORS.stone,
  },
  captureIconCircle: {
    width: 48,
    height: 48,
    borderRadius: RADII.full,
    backgroundColor: 'rgba(197, 138, 102, 0.16)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  capturePromptText: {
    fontSize: FONT_SIZES.md,
    fontWeight: FONT_WEIGHTS.semibold,
    color: COLORS.bark,
  },
  capturedWrap: {
    gap: SPACING.sm,
  },
  capturedPhotoBox: {
    height: 200,
    borderRadius: RADII.md,
    overflow: 'hidden',
    backgroundColor: COLORS.linen,
  },
  capturedPhoto: {
    width: '100%',
    height: '100%',
  },
  captureMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.sm,
  },
  captureMetaText: {
    fontFamily: FONT_FAMILIES.mono,
    fontSize: FONT_SIZES.xs,
    color: COLORS.moss,
    flex: 1,
  },
  retakeBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: RADII.full,
    backgroundColor: COLORS.linenLight,
  },
  retakeText: {
    fontSize: FONT_SIZES.xs,
    fontWeight: FONT_WEIGHTS.semibold,
    color: COLORS.bark,
  },
  pillList: {
    gap: SPACING.xs,
  },
  pillOption: {
    paddingVertical: 11,
    paddingHorizontal: 14,
    borderRadius: RADII.md,
    borderWidth: 1,
    borderColor: COLORS.linen,
    backgroundColor: COLORS.stone,
  },
  pillOptionSelected: {
    borderColor: COLORS.bark,
    backgroundColor: COLORS.bark,
  },
  pillOptionText: {
    fontSize: FONT_SIZES.md,
    fontWeight: FONT_WEIGHTS.semibold,
    color: COLORS.bark,
  },
  pillOptionTextSelected: {
    color: COLORS.stone,
  },
  commentInput: {
    minHeight: 74,
    borderRadius: RADII.md,
    borderWidth: 1,
    borderColor: COLORS.linen,
    backgroundColor: COLORS.stone,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: FONT_SIZES.md,
    color: COLORS.bark,
    textAlignVertical: 'top',
  },
  emptyWrap: {
    flex: 1,
    justifyContent: 'center',
    padding: SPACING.base,
  },
  successWrap: {
    flex: 1,
    justifyContent: 'center',
    padding: SPACING.base,
  },
  successCard: {
    alignItems: 'center',
    paddingVertical: SPACING.xl,
    gap: SPACING.sm,
  },
  successIconWrap: {
    width: 60,
    height: 60,
    borderRadius: RADII.full,
    backgroundColor: 'rgba(21, 128, 61, 0.12)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  successTitle: {
    fontFamily: FONT_FAMILIES.serif,
    fontSize: FONT_SIZES.xl,
    fontWeight: FONT_WEIGHTS.bold,
    color: COLORS.bark,
  },
  successMeta: {
    fontFamily: FONT_FAMILIES.mono,
    fontSize: FONT_SIZES.xs,
    color: COLORS.moss,
    textAlign: 'center',
  },
  successBtn: {
    marginTop: SPACING.sm,
    width: '100%',
  },
  aiBlockBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: RADII.md,
    backgroundColor: 'rgba(168, 72, 53, 0.12)',
    borderWidth: 1,
    borderColor: 'rgba(168, 72, 53, 0.32)',
  },
  aiBlockText: {
    flex: 1,
    fontFamily: FONT_FAMILIES.sans,
    fontSize: FONT_SIZES.xs,
    fontWeight: FONT_WEIGHTS.semibold,
    color: COLORS.dangerText,
  },
  submitRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  lockBtn: {
    width: 48,
    height: 48,
    borderRadius: RADII.md,
    borderWidth: 1,
    borderColor: 'rgba(168, 72, 53, 0.35)',
    backgroundColor: 'rgba(168, 72, 53, 0.12)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  lockBtnUnlocked: {
    borderColor: COLORS.clay,
    backgroundColor: 'rgba(197, 138, 102, 0.2)',
  },
});
