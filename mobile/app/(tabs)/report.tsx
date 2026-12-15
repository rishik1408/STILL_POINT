// ============================================================
// STILL POINT Mobile — Tab 2: Streamlined 3-Step Report Flow
// Capture -> Review (AI triage + verify + zone + optional notice) -> Sent
// Preserves full offline SQLite + FileSystem auto-sync & AI vision cascade.
// ============================================================

import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import * as Location from 'expo-location';
import NetInfo from '@react-native-community/netinfo';
import {
  AlertCircle,
  Building2,
  Camera,
  CheckCircle2,
  CloudOff,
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
  StepIndicator,
} from '@/components/ui';
import {
  analyzeDefectPhoto,
  draftAuthorityNotice,
  getDefaultSuggestedAction,
} from '@/lib/ai-service';
import {
  createIssue,
  fetchAssets,
  findNearestAsset,
  queueOutboxNotice,
  routeIssueToAuthority,
  uploadMediaFromUri,
} from '@/lib/data-service';
import {
  ADDRESS_PENDING_LABEL,
  reverseGeocodeNominatim,
} from '@/lib/geocoding';
import {
  isNetStateOnline,
  offlineQueue,
} from '@/lib/offline-queue';
import { processOfflineDraft } from '@/lib/offline-sync-processor';
import { evaluateSubmissionLock } from '@/lib/submission-guard';
import {
  COLORS,
  DEFAULT_BBMP_AUTHORITY,
  DEFAULT_COORDINATES,
  DEFECT_CATEGORIES,
  FONT_FAMILIES,
  FONT_SIZES,
  FONT_WEIGHTS,
  RADII,
  SPACING,
} from '@/theme/tokens';
import {
  AIReportResult,
  Authority,
  DefectCategory,
  GeoPoint,
  LocationSource,
  OfflineDraftRecord,
} from '@/types';

const STEPS = ['Capture', 'Review', 'Sent'];

export default function ReportDefectScreen() {
  const router = useRouter();
  const [currentStep, setCurrentStep] = useState(0);

  // Connectivity & Offline Queue state
  const [isOnline, setIsOnline] = useState(true);
  const [pendingDrafts, setPendingDrafts] = useState<OfflineDraftRecord[]>([]);
  const [showQueueDetails, setShowQueueDetails] = useState(false);
  const [isSyncingQueue, setIsSyncingQueue] = useState(false);
  const [offlineSavedBanner, setOfflineSavedBanner] = useState<string | null>(null);

  // Step 0: Photo & GPS
  const [cameraOpen, setCameraOpen] = useState(false);
  const [photoUri, setPhotoUri] = useState<string | null>(null);
  const [gpsLocation, setGpsLocation] = useState<GeoPoint>({
    lat: DEFAULT_COORDINATES.lat,
    lng: DEFAULT_COORDINATES.lng,
  });
  const [latText, setLatText] = useState(DEFAULT_COORDINATES.lat.toFixed(4));
  const [lngText, setLngText] = useState(DEFAULT_COORDINATES.lng.toFixed(4));
  const [showCoordsEditor, setShowCoordsEditor] = useState(false);
  const [streetAddress, setStreetAddress] = useState<string>(ADDRESS_PENDING_LABEL);
  const [addressPending, setAddressPending] = useState<boolean>(true);
  const [locationSource, setLocationSource] = useState<LocationSource>('manual');
  const [capturingGps, setCapturingGps] = useState(false);
  const [capturedAt, setCapturedAt] = useState<string>(new Date().toISOString());
  const [citizenNote, setCitizenNote] = useState('');

  // Step 1: AI Triage, Verification, Zone Routing & Collapsible Notice
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [aiRawResult, setAiRawResult] = useState<AIReportResult | null>(null);
  const [aiOverride, setAiOverride] = useState(false);
  const [stepError, setStepError] = useState<string | null>(null);

  const [verifiedCategory, setVerifiedCategory] = useState<DefectCategory>('Pothole');
  const [verifiedSeverity, setVerifiedSeverity] = useState<number>(3);
  const [verifiedSummary, setVerifiedSummary] = useState('');

  const [mappedAuthority, setMappedAuthority] = useState<Authority | null>(null);
  const [slaDays, setSlaDays] = useState<number>(14);

  const [showNoticeEditor, setShowNoticeEditor] = useState(false);
  const [noticeCustomized, setNoticeCustomized] = useState(false);
  const [emailSubject, setEmailSubject] = useState('');
  const [emailBody, setEmailBody] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Step 2: Confirmation
  const [generatedTicketId, setGeneratedTicketId] = useState('');

  const refreshPendingQueue = useCallback(async () => {
    try {
      const items = await offlineQueue.getPendingDrafts();
      setPendingDrafts(items);
    } catch {
      // Ignore SQLite read error on startup
    }
  }, []);

  const handleSyncQueue = useCallback(async () => {
    setIsSyncingQueue(true);
    try {
      const summary = await offlineQueue.syncPendingDrafts(async (draft) => {
        await processOfflineDraft(draft);
      });
      await refreshPendingQueue();
      if (summary.syncedCount > 0) {
        setOfflineSavedBanner(
          `Synced ${summary.syncedCount} report${summary.syncedCount > 1 ? 's' : ''}.`
        );
      } else if (summary.failedCount > 0) {
        Alert.alert(
          'Sync incomplete',
          summary.errors[0]?.error || 'Unable to sync queued reports.'
        );
      }
    } finally {
      setIsSyncingQueue(false);
    }
  }, [refreshPendingQueue]);

  useEffect(() => {
    refreshPendingQueue();
    const unsub = NetInfo.addEventListener((state) => {
      const onlineNow = isNetStateOnline(state);
      setIsOnline(onlineNow);
      if (onlineNow) {
        offlineQueue
          .syncPendingDrafts(async (draft) => {
            await processOfflineDraft(draft);
          })
          .then((summary) => {
            if (summary.processedIds.length > 0) {
              refreshPendingQueue();
            }
            if (summary.syncedCount > 0) {
              setOfflineSavedBanner(
                `Synced ${summary.syncedCount} offline report${summary.syncedCount > 1 ? 's' : ''}.`
              );
            }
            if (summary.failedCount > 0 && summary.errors[0]?.error) {
              setStepError(summary.errors[0].error);
            }
          })
          .catch((err) => {
            setStepError(
              err instanceof Error ? err.message : 'Unable to auto-sync offline reports.'
            );
          });
      }
    });
    return unsub;
  }, [refreshPendingQueue]);

  const captureDeviceGps = useCallback(async () => {
    setCapturingGps(true);
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== 'granted') {
        return;
      }

      const pos = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.High,
      });
      const next = { lat: pos.coords.latitude, lng: pos.coords.longitude };
      setGpsLocation(next);
      setLatText(next.lat.toFixed(6));
      setLngText(next.lng.toFixed(6));
      setLocationSource('gps');
      setCapturedAt(new Date(pos.timestamp || Date.now()).toISOString());

      const net = await NetInfo.fetch();
      const geo = await reverseGeocodeNominatim(next.lat, next.lng, {
        isOnline: isNetStateOnline(net),
      });
      setStreetAddress(geo.address);
      setAddressPending(geo.pending);
    } catch {
      // Keep last known coordinates silently
    } finally {
      setCapturingGps(false);
    }
  }, []);

  useEffect(() => {
    captureDeviceGps();
  }, [captureDeviceGps]);

  // Automatically resolve pending street address on Report screen when online or coordinates update
  useEffect(() => {
    if (!isOnline || !addressPending) return;
    let cancelled = false;
    reverseGeocodeNominatim(gpsLocation.lat, gpsLocation.lng, { isOnline: true })
      .then((geo) => {
        if (cancelled) return;
        if (!geo.pending && geo.address) {
          setStreetAddress(geo.address);
          setAddressPending(false);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [isOnline, addressPending, gpsLocation.lat, gpsLocation.lng]);

  const handlePhotoCaptured = (result: GeotaggedCaptureResult) => {
    setPhotoUri(result.uri);
    setGpsLocation({ lat: result.lat, lng: result.lng });
    setLatText(result.lat.toFixed(6));
    setLngText(result.lng.toFixed(6));
    setStreetAddress(result.address);
    setAddressPending(result.addressPending);
    setLocationSource('gps');
    setCapturedAt(result.timestamp);
    setStepError(null);
    setOfflineSavedBanner(null);

    if (result.addressPending && isOnline) {
      reverseGeocodeNominatim(result.lat, result.lng, { isOnline: true })
        .then((geo) => {
          if (!geo.pending && geo.address) {
            setStreetAddress(geo.address);
            setAddressPending(false);
          }
        })
        .catch(() => {});
    }
  };

  const syncParsedCoords = (): GeoPoint => {
    const parsedLat = parseFloat(latText);
    const parsedLng = parseFloat(lngText);
    const coords = {
      lat: Number.isFinite(parsedLat) ? parsedLat : gpsLocation.lat,
      lng: Number.isFinite(parsedLng) ? parsedLng : gpsLocation.lng,
    };
    setGpsLocation(coords);
    return coords;
  };

  const saveToOfflineQueue = async () => {
    if (!photoUri) return;
    const coords = syncParsedCoords();
    try {
      await offlineQueue.enqueueDraft({
        photoUri,
        lat: coords.lat,
        lng: coords.lng,
        address: isOnline ? streetAddress : ADDRESS_PENDING_LABEL,
        addressPending: !isOnline || addressPending,
        locationSource,
        timestamp: capturedAt,
        note: citizenNote,
      });
      await refreshPendingQueue();
      setOfflineSavedBanner('Saved offline. Will sync automatically.');
      setPhotoUri(null);
      setCitizenNote('');
      setCurrentStep(0);
    } catch (err) {
      Alert.alert(
        'Save error',
        err instanceof Error ? err.message : 'Unable to save draft.'
      );
    }
  };

  const effectiveSuggestedAction =
    verifiedCategory === aiRawResult?.defect_category && aiRawResult?.suggested_action
      ? aiRawResult.suggested_action
      : getDefaultSuggestedAction(verifiedCategory);

  const rebuildDynamicNotice = useCallback(
    (override?: {
      ticketId?: string;
      category?: DefectCategory;
      severity?: number;
      summary?: string;
      suggestedAction?: string;
      authority?: Authority | null;
      detections?: AIReportResult['detections'];
      lat?: number;
      lng?: number;
    }) => {
      const targetLat = override?.lat ?? gpsLocation.lat;
      const targetLng = override?.lng ?? gpsLocation.lng;
      const targetCat = override?.category ?? verifiedCategory;
      const targetSev = override?.severity ?? verifiedSeverity;
      const targetDays = targetSev >= 3 ? 14 : 30;
      const slaDue = new Date(Date.now() + targetDays * 86400000).toISOString();
      const nearestAsset = findNearestAsset(targetLat, targetLng);

      const drafted = draftAuthorityNotice({
        ticketId: override?.ticketId ?? (generatedTicketId || 'STILL-NEW'),
        category: targetCat,
        severity: targetSev,
        lat: targetLat,
        lng: targetLng,
        address: !addressPending ? streetAddress : undefined,
        technicalSummary: override?.summary ?? verifiedSummary,
        suggestedAction:
          override?.suggestedAction ?? getDefaultSuggestedAction(targetCat),
        userNote: citizenNote,
        detectedLabels: (override?.detections ?? aiRawResult?.detections)?.map(
          (d) => d.label
        ),
        slaDueAt: slaDue,
        authority: override?.authority ?? mappedAuthority,
        asset: nearestAsset,
      });
      setEmailSubject(drafted.subject);
      setEmailBody(drafted.body);
      return drafted;
    },
    [
      addressPending,
      aiRawResult?.detections,
      citizenNote,
      generatedTicketId,
      gpsLocation.lat,
      gpsLocation.lng,
      mappedAuthority,
      streetAddress,
      verifiedCategory,
      verifiedSeverity,
      verifiedSummary,
    ]
  );

  // Dynamically refresh the municipal notice whenever verified defect fields change
  useEffect(() => {
    if (currentStep !== 1 || isAnalyzing || noticeCustomized) return;
    rebuildDynamicNotice();
  }, [currentStep, isAnalyzing, noticeCustomized, rebuildDynamicNotice]);

  // Step 0 -> Step 1: Run AI triage + BBMP routing + draft notice in one clean pass
  const handleContinue = async () => {
    if (!photoUri) return;
    setStepError(null);
    const coords = syncParsedCoords();

    if (!isOnline) {
      await saveToOfflineQueue();
      return;
    }

    setCurrentStep(1);
    setIsAnalyzing(true);
    setAiOverride(false);
    setShowNoticeEditor(false);
    setNoticeCustomized(false);

    const provisionalTicket =
      'STILL-' + Math.random().toString(36).substring(2, 8).toUpperCase();
    setGeneratedTicketId(provisionalTicket);

    try {
      const [data, ward] = await Promise.all([
        analyzeDefectPhoto({
          photoUri,
          lat: coords.lat,
          lng: coords.lng,
          userNotes: citizenNote,
        }),
        routeIssueToAuthority(coords.lat, coords.lng),
      ]);

      const nextDays = data.severity >= 3 ? 14 : 30;
      const detectedSummary =
        data.technical_summary?.trim() ||
        citizenNote.trim() ||
        `${data.defect_category} defect captured in field inspection.`;

      setAiRawResult(data);
      setVerifiedCategory(data.defect_category);
      setVerifiedSeverity(data.severity);
      setVerifiedSummary(detectedSummary);
      setMappedAuthority(ward);
      setSlaDays(nextDays);

      rebuildDynamicNotice({
        ticketId: provisionalTicket,
        category: data.defect_category,
        severity: data.severity,
        summary: detectedSummary,
        suggestedAction:
          data.suggested_action || getDefaultSuggestedAction(data.defect_category),
        authority: ward,
        detections: data.detections,
        lat: coords.lat,
        lng: coords.lng,
      });
    } catch (err) {
      setStepError(err instanceof Error ? err.message : 'Unable to analyze photo.');
      const [fallback, ward] = await Promise.all([
        analyzeDefectPhoto(
          {
            userNotes: citizenNote,
            lat: coords.lat,
            lng: coords.lng,
          },
          { hfApiKey: '', groqApiKey: '', geminiApiKey: '' }
        ),
        routeIssueToAuthority(coords.lat, coords.lng).catch(() => null),
      ]);
      const fallbackSummary =
        citizenNote.trim() || fallback.technical_summary;
      setAiRawResult(fallback);
      setVerifiedCategory(fallback.defect_category);
      setVerifiedSeverity(fallback.severity);
      setVerifiedSummary(fallbackSummary);
      setMappedAuthority(ward);
      setSlaDays(fallback.severity >= 3 ? 14 : 30);

      rebuildDynamicNotice({
        ticketId: provisionalTicket,
        category: fallback.defect_category,
        severity: fallback.severity,
        summary: fallbackSummary,
        suggestedAction:
          fallback.suggested_action || getDefaultSuggestedAction(fallback.defect_category),
        authority: ward,
        detections: fallback.detections,
        lat: coords.lat,
        lng: coords.lng,
      });
    } finally {
      setIsAnalyzing(false);
    }
  };

  // Step 1 -> Step 2: Upload watermarked JPEG, create issue, queue outbox notice
  const dispatchAndSubmit = async () => {
    setIsSubmitting(true);
    setStepError(null);
    const coords = syncParsedCoords();

    try {
      let uploadedUrl: string | null = null;
      if (photoUri) {
        const uploadRes = await uploadMediaFromUri(photoUri, 'issues');
        if (!uploadRes.success || !uploadRes.publicUrl) {
          const uploadErrorMsg =
            uploadRes.error || 'Failed to upload photo to Supabase Storage.';
          console.error('[report] uploadMediaFromUri failed:', uploadErrorMsg);
          setStepError(uploadErrorMsg);
          Alert.alert('Photo Upload Failed', uploadErrorMsg);
          return;
        }
        uploadedUrl = uploadRes.publicUrl;
      }

      const nextDays = verifiedSeverity >= 3 ? 14 : 30;
      const slaDue = new Date(Date.now() + nextDays * 86400000).toISOString();
      const liveAssets = await fetchAssets().catch(() => []);
      const nearestAsset = findNearestAsset(coords.lat, coords.lng, liveAssets);

      let finalSubject = emailSubject;
      let finalBody = emailBody;
      if (!noticeCustomized) {
        const refreshed = draftAuthorityNotice({
          ticketId: generatedTicketId || 'STILL-NEW',
          category: verifiedCategory,
          severity: verifiedSeverity,
          lat: coords.lat,
          lng: coords.lng,
          address: !addressPending ? streetAddress : undefined,
          technicalSummary: verifiedSummary,
          suggestedAction: effectiveSuggestedAction,
          userNote: citizenNote,
          detectedLabels: aiRawResult?.detections?.map((d) => d.label),
          slaDueAt: slaDue,
          authority: mappedAuthority,
          asset: nearestAsset,
        });
        finalSubject = refreshed.subject;
        finalBody = refreshed.body;
      }

      const createRes = await createIssue({
        asset_id: nearestAsset.id,
        category: verifiedCategory,
        severity: verifiedSeverity,
        status: 'Reported',
        lat: coords.lat,
        lng: coords.lng,
        authority_id: mappedAuthority?.id || nearestAsset.authority_id || null,
        media_url: uploadedUrl,
        media_stage: 'before',
        sla_due_at: slaDue,
        initial_notes: `${citizenNote || 'Defect reported via mobile app.'}${aiOverride ? ' [ai_override: true]' : ''}`.trim(),
        ai_raw_json: aiRawResult,
        human_final_json: {
          defect_category: verifiedCategory,
          severity: verifiedSeverity,
          confidence: aiRawResult?.confidence || 0.94,
          technical_summary: verifiedSummary,
          description: verifiedSummary,
          suggested_action: effectiveSuggestedAction,
          repair_urgency:
            verifiedSeverity >= 3 ? 'High (SLA 14 Days)' : 'Standard (SLA 30 Days)',
          ...(citizenNote.trim() ? { user_note: citizenNote.trim() } : {}),
          ...(aiOverride ? { ai_override: true } : {}),
        },
      });

      if (!createRes.success || !createRes.issue?.id) {
        const submitErrorMsg =
          createRes.error || 'Failed to sync defect report to Supabase.';
        console.error('[report] createIssue failed:', submitErrorMsg);
        setStepError(submitErrorMsg);
        Alert.alert('Submission Failed', submitErrorMsg);
        return;
      }

      const finalTicketId = createRes.issue.id;
      setGeneratedTicketId(finalTicketId);

      const outboxRes = await queueOutboxNotice({
        issueId: finalTicketId,
        toEmail: mappedAuthority?.email || DEFAULT_BBMP_AUTHORITY.email,
        subject: finalSubject,
        body: finalBody,
        status: 'sent',
      });
      if (!outboxRes.success) {
        console.warn('[report] queueOutboxNotice warning:', outboxRes.error);
      }

      if (createRes.warning) {
        setStepError(createRes.warning);
      }

      setCurrentStep(2);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Unable to submit report.';
      console.error('[report] dispatchAndSubmit exception:', message);
      setStepError(message);
      Alert.alert('Submission Failed', message);
    } finally {
      setIsSubmitting(false);
    }
  };

  const resetWizard = () => {
    setCurrentStep(0);
    setPhotoUri(null);
    setCitizenNote('');
    setAiRawResult(null);
    setAiOverride(false);
    setStepError(null);
    setOfflineSavedBanner(null);
    setShowCoordsEditor(false);
    setShowNoticeEditor(false);
    setNoticeCustomized(false);
  };

  const shortZone =
    mappedAuthority?.ward_name?.split('(')[0]?.trim() ||
    DEFAULT_BBMP_AUTHORITY.ward_name.split('(')[0].trim();

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
      showsVerticalScrollIndicator={false}
    >
      <CameraCaptureModal
        visible={cameraOpen}
        title="Camera"
        onClose={() => setCameraOpen(false)}
        onCaptured={handlePhotoCaptured}
      />

      {/* Sleek 3-Step Progress Bar */}
      <StepIndicator steps={STEPS} currentStep={currentStep} />

      {/* Compact Status Banners */}
      {!isOnline ? (
        <View style={styles.offlineBanner}>
          <WifiOff size={15} color={COLORS.dangerText} />
          <Text style={styles.offlineBannerText}>
            Offline — reports save to device
          </Text>
        </View>
      ) : null}

      {pendingDrafts.length > 0 ? (
        <View style={styles.queueBannerCard}>
          <View style={styles.queueBannerTop}>
            <Pressable
              onPress={() => setShowQueueDetails((prev) => !prev)}
              style={styles.queueBannerLeft}
            >
              <CloudOff size={15} color={COLORS.clayText} />
              <Text style={styles.queueBannerTitle}>
                {pendingDrafts.length} queued
              </Text>
            </Pressable>
            {isOnline ? (
              <Button
                title="Sync"
                variant="clay"
                size="sm"
                loading={isSyncingQueue}
                onPress={handleSyncQueue}
              />
            ) : null}
          </View>
          {showQueueDetails ? (
            <View style={styles.queueItemsList}>
              {pendingDrafts.slice(0, 3).map((d) => (
                <Text key={d.id} style={styles.queueItemCoords} numberOfLines={1}>
                  #{d.id} · {d.address}
                </Text>
              ))}
            </View>
          ) : null}
        </View>
      ) : null}

      {offlineSavedBanner ? (
        <View style={styles.successBanner}>
          <CheckCircle2 size={15} color={COLORS.moss} />
          <Text style={styles.successBannerText}>{offlineSavedBanner}</Text>
        </View>
      ) : null}

      {stepError ? (
        <View style={styles.errorBanner}>
          <AlertCircle size={15} color={COLORS.danger} />
          <Text style={styles.errorBannerText}>{stepError}</Text>
        </View>
      ) : null}

      {/* ================= STEP 0: CAPTURE ================= */}
      {currentStep === 0 ? (
        <Card variant="white" style={styles.stepCard}>
          {photoUri ? (
            <View style={styles.photoPreviewBox}>
              <Image
                source={{ uri: photoUri }}
                style={styles.previewImage}
                resizeMode="cover"
              />
              <Pressable
                onPress={() => setCameraOpen(true)}
                style={styles.retakePill}
              >
                <Camera size={13} color={COLORS.stone} />
                <Text style={styles.retakeText}>Retake</Text>
              </Pressable>
            </View>
          ) : (
            <Pressable
              onPress={() => setCameraOpen(true)}
              style={({ pressed }) => [styles.captureZone, pressed && { opacity: 0.85 }]}
            >
              <View style={styles.cameraCircle}>
                <Camera size={24} color={COLORS.moss} />
              </View>
              <Text style={styles.captureHeadline}>Add Photo</Text>
            </Pressable>
          )}

          {/* Compact Single-Row Location Strip */}
          <View style={styles.locationStrip}>
            <View style={styles.locationRow}>
              <MapPin size={15} color={COLORS.clay} />
              <Text style={styles.addressValue} numberOfLines={2}>
                {streetAddress}
              </Text>
              <Pressable
                onPress={captureDeviceGps}
                style={styles.gpsRefreshBtn}
                accessibilityLabel="Refresh GPS"
              >
                {capturingGps ? (
                  <ActivityIndicator size="small" color={COLORS.bark} />
                ) : (
                  <RefreshCw size={14} color={COLORS.moss} />
                )}
              </Pressable>
              <Pressable
                onPress={() => {
                  if (showCoordsEditor) {
                    const nextCoords = syncParsedCoords();
                    setAddressPending(true);
                    if (isOnline) {
                      reverseGeocodeNominatim(nextCoords.lat, nextCoords.lng, { isOnline: true })
                        .then((geo) => {
                          setStreetAddress(geo.address);
                          setAddressPending(geo.pending);
                        })
                        .catch(() => {});
                    }
                  }
                  setShowCoordsEditor((prev) => !prev);
                }}
                style={styles.editLinkBtn}
              >
                <Text style={styles.editLinkText}>
                  {showCoordsEditor ? 'Done' : 'Edit'}
                </Text>
              </Pressable>
            </View>

            {showCoordsEditor ? (
              <View style={styles.coordInputs}>
                <View style={styles.flex}>
                  <Text style={styles.coordLabel}>Lat</Text>
                  <TextInput
                    style={styles.input}
                    value={latText}
                    onChangeText={(t) => {
                      setLatText(t);
                      setLocationSource('manual');
                    }}
                    keyboardType="numeric"
                  />
                </View>
                <View style={styles.flex}>
                  <Text style={styles.coordLabel}>Lng</Text>
                  <TextInput
                    style={styles.input}
                    value={lngText}
                    onChangeText={(t) => {
                      setLngText(t);
                      setLocationSource('manual');
                    }}
                    keyboardType="numeric"
                  />
                </View>
              </View>
            ) : null}
          </View>

          <TextInput
            style={[styles.input, styles.textArea]}
            placeholder="Add a note (optional)"
            placeholderTextColor={COLORS.sage}
            value={citizenNote}
            onChangeText={setCitizenNote}
            multiline
            numberOfLines={2}
            textAlignVertical="top"
          />

          <Button
            title={isOnline ? 'Continue' : 'Save Offline'}
            variant={isOnline ? 'primary' : 'clay'}
            size="lg"
            disabled={!photoUri}
            onPress={handleContinue}
          />
        </Card>
      ) : null}

      {/* ================= STEP 1: REVIEW ================= */}
      {currentStep === 1 ? (
        <Card variant="white" style={styles.stepCard}>
          {isAnalyzing ? (
            <View style={styles.analyzingBox}>
              <ActivityIndicator size="large" color={COLORS.clay} />
              <Text style={styles.analyzingTitle}>Analyzing photo...</Text>
            </View>
          ) : (
            <View style={styles.stepBody}>
              {/* Compact AI Detection Pills */}
              {aiRawResult?.detections && aiRawResult.detections.length > 0 ? (
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.detectionPillsRow}
                >
                  {aiRawResult.detections.map((det, idx) => (
                    <View key={`${det.label}-${idx}`} style={styles.detectionPill}>
                      <Text style={styles.detectionPillText}>
                        {det.label} · {(det.confidence * 100).toFixed(0)}%
                      </Text>
                    </View>
                  ))}
                </ScrollView>
              ) : null}

              {/* Category */}
              <View style={styles.fieldGroup}>
                <Text style={styles.fieldLabel}>Category</Text>
                <View style={styles.categoryGrid}>
                  {DEFECT_CATEGORIES.map((cat) => {
                    const selected = verifiedCategory === cat;
                    return (
                      <Pressable
                        key={cat}
                        onPress={() => setVerifiedCategory(cat)}
                        style={[styles.categoryChip, selected && styles.categoryChipActive]}
                      >
                        <Text
                          style={[
                            styles.categoryChipText,
                            selected && styles.categoryChipTextActive,
                          ]}
                        >
                          {cat}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>

              {/* Severity */}
              <View style={styles.fieldGroup}>
                <Text style={styles.fieldLabel}>Severity</Text>
                <View style={styles.severityRow}>
                  {[1, 2, 3, 4].map((lvl) => {
                    const selected = verifiedSeverity === lvl;
                    return (
                      <Pressable
                        key={lvl}
                        onPress={() => {
                          setVerifiedSeverity(lvl);
                          setSlaDays(lvl >= 3 ? 14 : 30);
                        }}
                        style={[styles.sevBtn, selected && styles.sevBtnActive]}
                      >
                        <Text style={[styles.sevBtnText, selected && styles.sevBtnTextActive]}>
                          S{lvl}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>

              {/* Summary */}
              <View style={styles.fieldGroup}>
                <Text style={styles.fieldLabel}>Summary</Text>
                <TextInput
                  style={[styles.input, styles.textArea]}
                  value={verifiedSummary}
                  onChangeText={setVerifiedSummary}
                  multiline
                  numberOfLines={3}
                  textAlignVertical="top"
                />
              </View>

              {/* Compact Zone + SLA Strip */}
              <View style={styles.zoneStrip}>
                <View style={styles.zoneLeft}>
                  <Building2 size={15} color={COLORS.moss} />
                  <Text style={styles.zoneName} numberOfLines={1}>
                    {shortZone}
                  </Text>
                </View>
                <Badge label={`${slaDays}d SLA`} variant="clay" />
              </View>

              {/* Collapsible Notice Editor */}
              <Pressable
                onPress={() => setShowNoticeEditor((prev) => !prev)}
                style={styles.noticeToggle}
              >
                <Text style={styles.noticeToggleText}>
                  {showNoticeEditor ? 'Hide notice' : 'Edit notice'}
                </Text>
              </Pressable>

              {showNoticeEditor ? (
                <View style={styles.noticeEditorBox}>
                  <View style={styles.noticeHeaderRow}>
                    <Text style={styles.coordLabel}>
                      To: {mappedAuthority?.email || DEFAULT_BBMP_AUTHORITY.email}
                    </Text>
                    {noticeCustomized ? (
                      <Pressable
                        onPress={() => {
                          setNoticeCustomized(false);
                          rebuildDynamicNotice();
                        }}
                      >
                        <Text style={styles.editLinkText}>Reset</Text>
                      </Pressable>
                    ) : null}
                  </View>
                  <TextInput
                    style={styles.input}
                    value={emailSubject}
                    onChangeText={(t) => {
                      setEmailSubject(t);
                      setNoticeCustomized(true);
                    }}
                    placeholder="Subject"
                    placeholderTextColor={COLORS.sage}
                  />
                  <TextInput
                    style={[styles.input, styles.emailBodyInput]}
                    value={emailBody}
                    onChangeText={(t) => {
                      setEmailBody(t);
                      setNoticeCustomized(true);
                    }}
                    multiline
                    numberOfLines={6}
                    textAlignVertical="top"
                  />
                </View>
              ) : null}

              {(() => {
                const lockState = evaluateSubmissionLock(aiRawResult, aiOverride);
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
                        <Text style={styles.aiBlockText}>
                          {lockState.warningReason}
                        </Text>
                      </View>
                    ) : null}

                    <View style={styles.btnRow}>
                      <Button
                        title="Back"
                        variant="outline"
                        onPress={() => setCurrentStep(0)}
                        style={{ flex: 1 }}
                      />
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
                        title="Submit"
                        variant="primary"
                        disabled={lockState.isSubmitDisabled}
                        loading={isSubmitting}
                        onPress={dispatchAndSubmit}
                        style={{ flex: 2 }}
                      />
                    </View>
                  </>
                );
              })()}
            </View>
          )}
        </Card>
      ) : null}

      {/* ================= STEP 2: SENT ================= */}
      {currentStep === 2 ? (
        <Card variant="white" style={styles.confirmCard}>
          <View style={styles.confirmCircle}>
            <CheckCircle2 size={30} color={COLORS.moss} />
          </View>
          <Text style={styles.confirmTitle}>Report Sent</Text>
          <Text style={styles.confirmRef}>
            #{generatedTicketId.slice(0, 8).toUpperCase()}
          </Text>

          <View style={styles.summaryList}>
            <View style={styles.summaryRow}>
              <Text style={styles.summaryKey}>Category</Text>
              <Text style={styles.summaryVal}>
                {verifiedCategory} · S{verifiedSeverity}
              </Text>
            </View>
            <View style={styles.summaryRow}>
              <Text style={styles.summaryKey}>Zone</Text>
              <Text style={styles.summaryVal}>{shortZone}</Text>
            </View>
            <View style={styles.summaryRow}>
              <Text style={styles.summaryKey}>SLA</Text>
              <Text style={[styles.summaryVal, { color: COLORS.clayText }]}>
                {slaDays} days
              </Text>
            </View>
          </View>

          <View style={styles.confirmActions}>
            <Button
              title="View Map"
              variant="primary"
              onPress={() => router.push('/(tabs)/map')}
            />
            <Button
              title="New Report"
              variant="outline"
              onPress={resetWizard}
            />
          </View>
        </Card>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.stone,
  },
  content: {
    padding: SPACING.base,
    gap: 14,
    paddingBottom: 32,
  },
  flex: {
    flex: 1,
  },
  offlineBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: RADII.md,
    backgroundColor: 'rgba(168, 72, 53, 0.1)',
    borderWidth: 1,
    borderColor: 'rgba(168, 72, 53, 0.25)',
  },
  offlineBannerText: {
    flex: 1,
    fontFamily: FONT_FAMILIES.sans,
    fontSize: FONT_SIZES.xs,
    color: COLORS.dangerText,
  },
  queueBannerCard: {
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: RADII.md,
    backgroundColor: 'rgba(197, 138, 102, 0.14)',
    borderWidth: 1,
    borderColor: 'rgba(197, 138, 102, 0.3)',
    gap: 8,
  },
  queueBannerTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  queueBannerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  queueBannerTitle: {
    fontFamily: FONT_FAMILIES.sansSemiBold,
    fontSize: FONT_SIZES.sm,
    color: COLORS.bark,
  },
  queueItemsList: {
    gap: 4,
    paddingTop: 6,
    borderTopWidth: 1,
    borderTopColor: 'rgba(197, 138, 102, 0.25)',
  },
  queueItemCoords: {
    fontFamily: FONT_FAMILIES.sans,
    fontSize: FONT_SIZES.xs,
    color: COLORS.clayText,
  },
  successBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: RADII.md,
    backgroundColor: 'rgba(94, 111, 99, 0.12)',
    borderWidth: 1,
    borderColor: 'rgba(94, 111, 99, 0.25)',
  },
  successBannerText: {
    flex: 1,
    fontFamily: FONT_FAMILIES.sans,
    fontSize: FONT_SIZES.xs,
    color: COLORS.bark,
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: RADII.md,
    backgroundColor: 'rgba(168, 72, 53, 0.1)',
    borderWidth: 1,
    borderColor: 'rgba(168, 72, 53, 0.25)',
  },
  errorBannerText: {
    flex: 1,
    fontFamily: FONT_FAMILIES.sans,
    fontSize: FONT_SIZES.xs,
    color: COLORS.dangerText,
  },
  stepCard: {
    padding: SPACING.base,
    gap: 14,
  },
  captureZone: {
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: COLORS.linen,
    borderRadius: RADII.lg,
    backgroundColor: COLORS.stone,
    height: 190,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  cameraCircle: {
    width: 48,
    height: 48,
    borderRadius: RADII.full,
    backgroundColor: COLORS.white,
    borderWidth: 1,
    borderColor: COLORS.linen,
    alignItems: 'center',
    justifyContent: 'center',
  },
  captureHeadline: {
    fontFamily: FONT_FAMILIES.serif,
    fontSize: FONT_SIZES.md,
    color: COLORS.bark,
  },
  photoPreviewBox: {
    position: 'relative',
    borderRadius: RADII.lg,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: COLORS.linen,
  },
  previewImage: {
    width: '100%',
    height: 240,
  },
  retakePill: {
    position: 'absolute',
    top: 10,
    right: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: RADII.full,
    backgroundColor: 'rgba(38, 48, 42, 0.82)',
  },
  retakeText: {
    fontFamily: FONT_FAMILIES.sansSemiBold,
    fontSize: FONT_SIZES.xs,
    color: COLORS.stone,
  },
  locationStrip: {
    backgroundColor: COLORS.stone,
    borderRadius: RADII.md,
    borderWidth: 1,
    borderColor: COLORS.linen,
    padding: 10,
    gap: 10,
  },
  locationRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  addressValue: {
    flex: 1,
    fontFamily: FONT_FAMILIES.sans,
    fontSize: FONT_SIZES.xs,
    color: COLORS.bark,
    lineHeight: 16,
  },
  gpsRefreshBtn: {
    width: 28,
    height: 28,
    borderRadius: RADII.sm,
    backgroundColor: COLORS.white,
    borderWidth: 1,
    borderColor: COLORS.linen,
    alignItems: 'center',
    justifyContent: 'center',
  },
  editLinkBtn: {
    paddingHorizontal: 6,
    paddingVertical: 4,
  },
  editLinkText: {
    fontFamily: FONT_FAMILIES.sansSemiBold,
    fontSize: FONT_SIZES.xs,
    color: COLORS.clayText,
  },
  coordInputs: {
    flexDirection: 'row',
    gap: 10,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: COLORS.linen,
  },
  coordLabel: {
    fontFamily: FONT_FAMILIES.sansSemiBold,
    fontSize: FONT_SIZES.xxs,
    color: COLORS.moss,
    marginBottom: 4,
  },
  input: {
    backgroundColor: COLORS.stone,
    borderWidth: 1,
    borderColor: COLORS.linen,
    borderRadius: RADII.md,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontFamily: FONT_FAMILIES.sans,
    fontSize: FONT_SIZES.sm,
    color: COLORS.bark,
  },
  textArea: {
    minHeight: 74,
  },
  emailBodyInput: {
    minHeight: 120,
    fontFamily: FONT_FAMILIES.mono,
    fontSize: FONT_SIZES.xs,
  },
  analyzingBox: {
    paddingVertical: 42,
    alignItems: 'center',
    gap: 12,
  },
  analyzingTitle: {
    fontFamily: FONT_FAMILIES.sansSemiBold,
    fontSize: FONT_SIZES.sm,
    color: COLORS.moss,
  },
  stepBody: {
    gap: 14,
  },
  detectionPillsRow: {
    flexDirection: 'row',
    gap: 6,
  },
  detectionPill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: RADII.full,
    backgroundColor: COLORS.stone,
    borderWidth: 1,
    borderColor: COLORS.linen,
  },
  detectionPillText: {
    fontFamily: FONT_FAMILIES.mono,
    fontSize: 10,
    color: COLORS.moss,
  },
  fieldGroup: {
    gap: 6,
  },
  fieldLabel: {
    fontFamily: FONT_FAMILIES.sansSemiBold,
    fontSize: FONT_SIZES.xs,
    color: COLORS.moss,
  },
  categoryGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 7,
  },
  categoryChip: {
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: RADII.md,
    backgroundColor: COLORS.stone,
    borderWidth: 1,
    borderColor: COLORS.linen,
  },
  categoryChipActive: {
    backgroundColor: COLORS.bark,
    borderColor: COLORS.bark,
  },
  categoryChipText: {
    fontFamily: FONT_FAMILIES.sansMedium,
    fontSize: FONT_SIZES.xs,
    color: COLORS.bark,
  },
  categoryChipTextActive: {
    fontFamily: FONT_FAMILIES.sansSemiBold,
    color: COLORS.stone,
  },
  severityRow: {
    flexDirection: 'row',
    gap: 8,
  },
  sevBtn: {
    flex: 1,
    paddingVertical: 9,
    borderRadius: RADII.md,
    backgroundColor: COLORS.stone,
    borderWidth: 1,
    borderColor: COLORS.linen,
    alignItems: 'center',
  },
  sevBtnActive: {
    backgroundColor: COLORS.bark,
    borderColor: COLORS.bark,
  },
  sevBtnText: {
    fontFamily: FONT_FAMILIES.mono,
    fontSize: FONT_SIZES.xs,
    color: COLORS.bark,
  },
  sevBtnTextActive: {
    color: COLORS.stone,
  },
  zoneStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    backgroundColor: COLORS.stone,
    borderRadius: RADII.md,
    borderWidth: 1,
    borderColor: COLORS.linen,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  zoneLeft: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  zoneName: {
    flex: 1,
    fontFamily: FONT_FAMILIES.sansSemiBold,
    fontSize: FONT_SIZES.sm,
    color: COLORS.bark,
  },
  noticeToggle: {
    alignSelf: 'flex-start',
  },
  noticeToggleText: {
    fontFamily: FONT_FAMILIES.sansSemiBold,
    fontSize: FONT_SIZES.xs,
    color: COLORS.moss,
    textDecorationLine: 'underline',
  },
  noticeEditorBox: {
    gap: 8,
    paddingTop: 4,
  },
  noticeHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  btnRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 2,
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
    fontFamily: FONT_FAMILIES.sansSemiBold,
    fontSize: FONT_SIZES.xs,
    color: COLORS.dangerText,
  },
  lockBtn: {
    width: 44,
    height: 44,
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
  confirmCard: {
    alignItems: 'center',
    paddingVertical: 30,
    gap: 12,
  },
  confirmCircle: {
    width: 58,
    height: 58,
    borderRadius: 29,
    backgroundColor: 'rgba(94, 111, 99, 0.14)',
    borderWidth: 1,
    borderColor: 'rgba(94, 111, 99, 0.28)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  confirmTitle: {
    fontFamily: FONT_FAMILIES.serif,
    fontSize: FONT_SIZES.xl,
    color: COLORS.bark,
  },
  confirmRef: {
    fontFamily: FONT_FAMILIES.mono,
    fontSize: FONT_SIZES.xs,
    color: COLORS.clayText,
  },
  summaryList: {
    width: '100%',
    backgroundColor: COLORS.stone,
    borderRadius: RADII.md,
    borderWidth: 1,
    borderColor: COLORS.linen,
    padding: 12,
    gap: 8,
    marginTop: 4,
  },
  summaryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  summaryKey: {
    fontFamily: FONT_FAMILIES.sans,
    fontSize: FONT_SIZES.xs,
    color: COLORS.moss,
  },
  summaryVal: {
    fontFamily: FONT_FAMILIES.sansSemiBold,
    fontSize: FONT_SIZES.xs,
    color: COLORS.bark,
  },
  confirmActions: {
    width: '100%',
    gap: 10,
    marginTop: 6,
  },
});
