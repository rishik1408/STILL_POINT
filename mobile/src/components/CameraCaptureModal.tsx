// ============================================================
// STILL POINT Mobile Geotag Watermark Camera Modal
// Expo Go Compatible:
//   - Live expo-camera viewfinder + gallery fallback
//   - Live expo-location GPS lock + NetInfo online/offline status
//   - OpenStreetMap Nominatim reverse geocoding (or "Address pending sync" offline)
//   - Static CARTO mini-map thumbnail (with ?key= + OSM fallback)
//   - Composites single watermarked JPEG via react-native-view-shot,
//     with automatic off-screen WebView HTML5 <canvas> fallback.
// ============================================================

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { CameraView, type CameraType, useCameraPermissions } from 'expo-camera';
import { File, Paths } from 'expo-file-system';
import * as ImagePicker from 'expo-image-picker';
import * as Location from 'expo-location';
import NetInfo from '@react-native-community/netinfo';
import ViewShot, { type ViewShotRef } from 'react-native-view-shot';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';
import {
  Camera,
  Image as ImageIcon,
  MapPin,
  RefreshCw,
  WifiOff,
  X,
} from 'lucide-react-native';
import { Button } from '@/components/ui';
import {
  ADDRESS_PENDING_LABEL,
  reverseGeocodeNominatim,
} from '@/lib/geocoding';
import { compressPhotoToJpeg } from '@/lib/image-utils';
import { buildStaticMiniMapTileUrls } from '@/lib/leaflet-map-html';
import { isNetStateOnline } from '@/lib/offline-queue';
import { isAllowedWebViewUrl } from '@/lib/security';
import { buildWatermarkCanvasHtml } from '@/lib/watermark-canvas-html';
import {
  COLORS,
  DEFAULT_COORDINATES,
  FONT_FAMILIES,
  FONT_SIZES,
  FONT_WEIGHTS,
  RADII,
} from '@/theme/tokens';

export interface GeotaggedCaptureResult {
  uri: string;
  width: number;
  height: number;
  lat: number;
  lng: number;
  address: string;
  addressPending: boolean;
  timestamp: string;
}

interface CameraCaptureModalProps {
  visible: boolean;
  title?: string;
  onClose: () => void;
  onCaptured: (result: GeotaggedCaptureResult) => void;
}

interface PendingCompositeJob {
  photoUri: string;
  width: number;
  height: number;
  lat: number;
  lng: number;
  address: string;
  addressPending: boolean;
  timestamp: string;
  formattedTime: string;
  miniMapPrimaryUrl: string;
  miniMapFallbackUrl: string;
  isOffline: boolean;
}

function formatStampTimestamp(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
}

export function CameraCaptureModal({
  visible,
  title = 'Camera',
  onClose,
  onCaptured,
}: CameraCaptureModalProps) {
  const cameraRef = useRef<CameraView | null>(null);
  const viewShotRef = useRef<ViewShotRef | null>(null);

  const [permission, requestPermission] = useCameraPermissions();
  const [facing, setFacing] = useState<CameraType>('back');
  const [processing, setProcessing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Live geotag HUD telemetry
  const [isOnline, setIsOnline] = useState(true);
  const [liveLat, setLiveLat] = useState<number>(DEFAULT_COORDINATES.lat);
  const [liveLng, setLiveLng] = useState<number>(DEFAULT_COORDINATES.lng);
  const [liveAddress, setLiveAddress] = useState<string>('Acquiring location...');
  const [liveAddressPending, setLiveAddressPending] = useState<boolean>(false);
  const [useOsmMiniMap, setUseOsmMiniMap] = useState(false);

  // Watermark compositing state (ViewShot primary -> WebView Canvas fallback)
  const [compositeJob, setCompositeJob] = useState<PendingCompositeJob | null>(null);
  const [photoLoaded, setPhotoLoaded] = useState(false);
  const [canvasHtml, setCanvasHtml] = useState<string | null>(null);
  const compositeAttemptedRef = useRef(false);

  // Subscribe to NetInfo & acquire GPS + reverse-geocoded address when modal opens
  useEffect(() => {
    if (!visible) return;

    let active = true;
    setErrorMsg(null);
    setUseOsmMiniMap(false);

    const unsubNet = NetInfo.addEventListener((state) => {
      if (!active) return;
      const onlineNow = isNetStateOnline(state);
      setIsOnline(onlineNow);
      if (!onlineNow) {
        setLiveAddress(ADDRESS_PENDING_LABEL);
        setLiveAddressPending(true);
      }
    });

    (async () => {
      const net = await NetInfo.fetch();
      const onlineNow = isNetStateOnline(net);
      if (!active) return;
      setIsOnline(onlineNow);

      let lat: number = DEFAULT_COORDINATES.lat;
      let lng: number = DEFAULT_COORDINATES.lng;

      try {
        const { status } = await Location.requestForegroundPermissionsAsync();
        if (status === 'granted') {
          const pos = await Location.getCurrentPositionAsync({
            accuracy: Location.Accuracy.High,
          });
          lat = pos.coords.latitude;
          lng = pos.coords.longitude;
        }
      } catch {
        // Retain default Bengaluru coordinates if GPS lock fails
      }

      if (!active) return;
      setLiveLat(lat);
      setLiveLng(lng);

      if (!onlineNow) {
        setLiveAddress(ADDRESS_PENDING_LABEL);
        setLiveAddressPending(true);
        return;
      }

      const geo = await reverseGeocodeNominatim(lat, lng, { isOnline: true });
      if (!active) return;
      setLiveAddress(geo.address);
      setLiveAddressPending(geo.pending);
    })();

    return () => {
      active = false;
      unsubNet();
    };
  }, [visible]);

  const finishCapture = useCallback(
    (finalUri: string, job: PendingCompositeJob, outWidth?: number, outHeight?: number) => {
      const normalizedUri = finalUri.startsWith('/') ? `file://${finalUri}` : finalUri;
      setCompositeJob(null);
      setCanvasHtml(null);
      setPhotoLoaded(false);
      compositeAttemptedRef.current = false;
      setProcessing(false);
      onCaptured({
        uri: normalizedUri,
        width: outWidth ?? job.width,
        height: outHeight ?? job.height,
        lat: job.lat,
        lng: job.lng,
        address: job.address,
        addressPending: job.addressPending,
        timestamp: job.timestamp,
      });
      onClose();
    },
    [onCaptured, onClose]
  );

  // Trigger HTML5 Canvas fallback inside off-screen WebView if ViewShot fails
  const startCanvasFallback = useCallback(async (job: PendingCompositeJob) => {
    try {
      const srcFile = new File(job.photoUri);
      const base64 = srcFile.exists ? await srcFile.base64() : null;
      if (!base64) {
        finishCapture(job.photoUri, job);
        return;
      }

      const html = buildWatermarkCanvasHtml({
        photoDataUri: `data:image/jpeg;base64,${base64}`,
        miniMapUrl: job.miniMapPrimaryUrl,
        miniMapFallbackUrl: job.miniMapFallbackUrl,
        lat: job.lat,
        lng: job.lng,
        address: job.address,
        timestamp: job.formattedTime,
        isOffline: job.isOffline,
      });
      setCanvasHtml(html);
    } catch {
      finishCapture(job.photoUri, job);
    }
  }, [finishCapture]);

  // Once the staging photo renders inside ViewShot, capture the watermarked JPEG
  useEffect(() => {
    if (!compositeJob || !photoLoaded || compositeAttemptedRef.current) return;
    compositeAttemptedRef.current = true;

    const timer = setTimeout(async () => {
      try {
        const shot = viewShotRef.current;
        if (shot && typeof shot.capture === 'function') {
          const capturedUri = await shot.capture();
          if (capturedUri) {
            finishCapture(capturedUri, compositeJob);
            return;
          }
        }
        await startCanvasFallback(compositeJob);
      } catch {
        await startCanvasFallback(compositeJob);
      }
    }, 180);

    return () => clearTimeout(timer);
  }, [compositeJob, photoLoaded, finishCapture, startCanvasFallback]);

  const handleCanvasMessage = async (event: WebViewMessageEvent) => {
    if (!compositeJob) return;
    try {
      const msg = JSON.parse(event.nativeEvent.data) as {
        type: 'watermarked' | 'error';
        base64?: string;
        width?: number;
        height?: number;
      };

      if (msg.type === 'watermarked' && msg.base64) {
        const outFile = new File(
          Paths.cache,
          `geotag-${Date.now()}-${Math.random().toString(36).slice(2, 6)}.jpg`
        );
        await outFile.write(msg.base64, { encoding: 'base64' });
        finishCapture(outFile.uri, compositeJob, msg.width, msg.height);
        return;
      }
    } catch {
      // Fall through to raw compressed photo
    }
    finishCapture(compositeJob.photoUri, compositeJob);
  };

  const prepareWatermarkJob = async (
    rawUri: string,
    width?: number,
    height?: number
  ) => {
    const compressed = await compressPhotoToJpeg(rawUri, width, height);
    const net = await NetInfo.fetch();
    const onlineNow = isNetStateOnline(net);
    const nowIso = new Date().toISOString();

    let resolvedAddress = liveAddress;
    let addressPending = liveAddressPending;

    if (!onlineNow) {
      resolvedAddress = ADDRESS_PENDING_LABEL;
      addressPending = true;
    } else if (
      !resolvedAddress ||
      resolvedAddress === 'Acquiring location...' ||
      resolvedAddress === ADDRESS_PENDING_LABEL
    ) {
      const geo = await reverseGeocodeNominatim(liveLat, liveLng, { isOnline: true });
      resolvedAddress = geo.address;
      addressPending = geo.pending;
    }

    const tileUrls = buildStaticMiniMapTileUrls(liveLat, liveLng, 16);
    setPhotoLoaded(false);
    compositeAttemptedRef.current = false;
    setCompositeJob({
      photoUri: compressed.uri,
      width: compressed.width,
      height: compressed.height,
      lat: liveLat,
      lng: liveLng,
      address: resolvedAddress,
      addressPending,
      timestamp: nowIso,
      formattedTime: formatStampTimestamp(nowIso),
      miniMapPrimaryUrl: tileUrls.primaryUrl,
      miniMapFallbackUrl: tileUrls.fallbackUrl,
      isOffline: !onlineNow,
    });
  };

  const handleSnap = async () => {
    if (!cameraRef.current || processing) return;
    setProcessing(true);
    setErrorMsg(null);
    try {
      const photo = await cameraRef.current.takePictureAsync({
        quality: 0.9,
        skipProcessing: false,
      });
      if (!photo?.uri) {
        setErrorMsg('Unable to capture image. Please retry.');
        setProcessing(false);
        return;
      }
      await prepareWatermarkJob(photo.uri, photo.width, photo.height);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Camera capture failed');
      setProcessing(false);
    }
  };

  const handleGalleryPick = async () => {
    if (processing) return;
    setProcessing(true);
    setErrorMsg(null);
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: false,
        quality: 1,
      });

      if (!result.canceled && result.assets[0]) {
        const asset = result.assets[0];
        await prepareWatermarkJob(asset.uri, asset.width, asset.height);
      } else {
        setProcessing(false);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gallery selection failed');
      setProcessing(false);
    }
  };

  const liveTileUrls = buildStaticMiniMapTileUrls(liveLat, liveLng, 16);
  const liveMiniMapUri = useOsmMiniMap
    ? liveTileUrls.fallbackUrl
    : liveTileUrls.primaryUrl;

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <View style={styles.container}>
        {/* Top Bar */}
        <View style={styles.topBar}>
          <Pressable
            onPress={onClose}
            style={styles.iconBtn}
            accessibilityLabel="Close camera"
          >
            <X size={22} color={COLORS.stone} />
          </Pressable>
          <View style={styles.titleBlock}>
            <Text style={styles.titleText}>{title}</Text>
            {!isOnline ? (
              <View style={styles.offlineChip}>
                <Text style={styles.offlineChipText}>Offline</Text>
              </View>
            ) : null}
          </View>
          <Pressable
            onPress={() => setFacing((prev) => (prev === 'back' ? 'front' : 'back'))}
            style={styles.iconBtn}
            accessibilityLabel="Switch camera"
          >
            <RefreshCw size={20} color={COLORS.stone} />
          </Pressable>
        </View>

        {/* Camera Body */}
        {!permission ? (
          <View style={styles.permissionBox}>
            <ActivityIndicator size="large" color={COLORS.clay} />
          </View>
        ) : !permission.granted ? (
          <View style={styles.permissionBox}>
            <View style={styles.permIconCircle}>
              <Camera size={32} color={COLORS.clay} />
            </View>
            <Text style={styles.permTitle}>Camera Access</Text>
            <Text style={styles.permBody}>
              Allow camera access to capture geotagged photos.
            </Text>
            <View style={styles.permActions}>
              <Button
                title="Allow Camera"
                variant="clay"
                onPress={() => {
                  requestPermission();
                }}
              />
              <Button
                title="Gallery"
                variant="stone"
                onPress={handleGalleryPick}
              />
            </View>
          </View>
        ) : (
          <View style={styles.cameraWrapper}>
            <CameraView ref={cameraRef} style={styles.camera} facing={facing} />
            {/* Alignment reticle */}
            <View pointerEvents="none" style={styles.reticleOverlay}>
              <View style={styles.reticleFrame} />
            </View>

            {/* Live Compact Geotag Watermark HUD Preview */}
            <View pointerEvents="none" style={styles.liveHud}>
              <View style={styles.hudMapThumb}>
                {isOnline ? (
                  <>
                    <Image
                      source={{ uri: liveMiniMapUri }}
                      style={styles.hudMapImg}
                      onError={() => {
                        if (!useOsmMiniMap) setUseOsmMiniMap(true);
                      }}
                    />
                    <View style={styles.hudPinDot} />
                  </>
                ) : (
                  <View style={styles.hudOfflineMap}>
                    <WifiOff size={18} color={COLORS.clay} />
                    <Text style={styles.hudOfflineLabel}>OFFLINE</Text>
                  </View>
                )}
              </View>
              <View style={styles.hudTextCol}>
                <View style={styles.hudBadgeRow}>
                  <MapPin size={11} color={COLORS.clay} />
                  <Text style={styles.hudCoords}>
                    {liveLat.toFixed(5)}° N, {liveLng.toFixed(5)}° E
                  </Text>
                </View>
                <Text style={styles.hudAddress} numberOfLines={2}>
                  {liveAddress}
                </Text>
                <Text style={styles.hudTimestamp}>
                  {formatStampTimestamp(new Date().toISOString())} · © OSM, © CARTO
                </Text>
              </View>
            </View>
          </View>
        )}

        {/* Hidden ViewShot Compositor (primary single-JPEG watermark encoder) */}
        {compositeJob ? (
          <View style={styles.offscreenStage} pointerEvents="none">
            <ViewShot
              ref={viewShotRef}
              options={{ format: 'jpg', quality: 0.88, result: 'tmpfile' }}
              style={styles.compositeCanvas}
            >
              <Image
                source={{ uri: compositeJob.photoUri }}
                style={styles.compositePhoto}
                resizeMode="cover"
                onLoad={() => setPhotoLoaded(true)}
                onError={() => setPhotoLoaded(true)}
              />
              <View style={styles.stampBanner}>
                <View style={styles.stampAccentLine} />
                <View style={styles.stampContentRow}>
                  <View style={styles.stampMapThumb}>
                    {!compositeJob.isOffline ? (
                      <>
                        <Image
                          source={{
                            uri: useOsmMiniMap
                              ? compositeJob.miniMapFallbackUrl
                              : compositeJob.miniMapPrimaryUrl,
                          }}
                          style={styles.hudMapImg}
                        />
                        <View style={styles.hudPinDot} />
                      </>
                    ) : (
                      <View style={styles.hudOfflineMap}>
                        <WifiOff size={16} color={COLORS.clay} />
                        <Text style={styles.hudOfflineLabel}>OFFLINE</Text>
                      </View>
                    )}
                  </View>
                  <View style={styles.hudTextCol}>
                    <Text style={styles.stampHeader}>
                      {compositeJob.isOffline
                        ? 'OFFLINE GEOTAG'
                        : 'STILL POINT GEOTAG'}{' '}
                      · {compositeJob.lat.toFixed(5)}° N,{' '}
                      {compositeJob.lng.toFixed(5)}° E
                    </Text>
                    <Text style={styles.stampAddress} numberOfLines={2}>
                      {compositeJob.address}
                    </Text>
                    <Text style={styles.stampMeta}>
                      {compositeJob.formattedTime} · © OpenStreetMap, © CARTO
                    </Text>
                  </View>
                </View>
              </View>
            </ViewShot>
          </View>
        ) : null}

        {/* Off-screen HTML5 <canvas> WebView Fallback (activates only if ViewShot throws) */}
        {canvasHtml ? (
          <View style={styles.hiddenWebView} pointerEvents="none">
            <WebView<Record<string, unknown>>
              originWhitelist={['about:blank', 'data:*', 'https://*']}
              onShouldStartLoadWithRequest={(req) =>
                isAllowedWebViewUrl(req.url, 'watermark')
              }
              source={{ html: canvasHtml }}
              onMessage={handleCanvasMessage}
              javaScriptEnabled
            />
          </View>
        ) : null}

        {errorMsg ? (
          <View style={styles.errorBanner}>
            <Text style={styles.errorText}>{errorMsg}</Text>
          </View>
        ) : null}

        {/* Bottom Controls */}
        <View style={styles.bottomBar}>
          <Pressable
            onPress={handleGalleryPick}
            disabled={processing}
            style={styles.galleryBtn}
          >
            <ImageIcon size={20} color={COLORS.stone} />
            <Text style={styles.galleryLabel}>Gallery</Text>
          </Pressable>

          <Pressable
            onPress={handleSnap}
            disabled={processing || !permission?.granted}
            style={({ pressed }) => [
              styles.shutterOuter,
              { opacity: !permission?.granted ? 0.4 : pressed ? 0.8 : 1 },
            ]}
          >
            <View style={styles.shutterInner}>
              {processing ? <ActivityIndicator color={COLORS.bark} /> : null}
            </View>
          </Pressable>

          <View style={styles.spacerBtn}>
            {processing ? (
              <Text style={styles.stampingLabel}>STAMPING</Text>
            ) : null}
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.bark,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 48,
    paddingBottom: 14,
    paddingHorizontal: 16,
    backgroundColor: COLORS.bark,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.barkLight,
  },
  iconBtn: {
    width: 40,
    height: 40,
    borderRadius: RADII.md,
    backgroundColor: COLORS.barkLight,
    alignItems: 'center',
    justifyContent: 'center',
  },
  titleBlock: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  titleText: {
    fontFamily: FONT_FAMILIES.serif,
    fontSize: FONT_SIZES.base,
    fontWeight: FONT_WEIGHTS.bold,
    color: COLORS.stone,
  },
  offlineChip: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: RADII.full,
    backgroundColor: 'rgba(197, 138, 102, 0.22)',
  },
  offlineChipText: {
    fontFamily: FONT_FAMILIES.sans,
    fontSize: 10,
    fontWeight: FONT_WEIGHTS.semibold,
    color: COLORS.clay,
  },
  cameraWrapper: {
    flex: 1,
    position: 'relative',
  },
  camera: {
    flex: 1,
  },
  reticleOverlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 92,
    left: 0,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 36,
  },
  reticleFrame: {
    width: '100%',
    aspectRatio: 4 / 3,
    borderRadius: RADII.lg,
    borderWidth: 1.5,
    borderColor: 'rgba(197, 138, 102, 0.7)',
    borderStyle: 'dashed',
  },
  liveHud: {
    position: 'absolute',
    left: 12,
    right: 12,
    bottom: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 10,
    borderRadius: RADII.md,
    backgroundColor: 'rgba(38, 48, 42, 0.88)',
    borderWidth: 1,
    borderColor: 'rgba(197, 138, 102, 0.45)',
  },
  hudMapThumb: {
    width: 56,
    height: 56,
    borderRadius: RADII.sm,
    overflow: 'hidden',
    borderWidth: 1.5,
    borderColor: COLORS.clay,
    backgroundColor: COLORS.barkDark,
    alignItems: 'center',
    justifyContent: 'center',
  },
  hudMapImg: {
    width: '100%',
    height: '100%',
  },
  hudPinDot: {
    position: 'absolute',
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: COLORS.clay,
    borderWidth: 2,
    borderColor: COLORS.white,
  },
  hudOfflineMap: {
    flex: 1,
    width: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
    backgroundColor: COLORS.barkDark,
  },
  hudOfflineLabel: {
    fontFamily: FONT_FAMILIES.mono,
    fontSize: 7,
    fontWeight: FONT_WEIGHTS.bold,
    color: COLORS.clay,
  },
  hudTextCol: {
    flex: 1,
    gap: 2,
  },
  hudBadgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  hudCoords: {
    fontFamily: FONT_FAMILIES.mono,
    fontSize: 10,
    fontWeight: FONT_WEIGHTS.bold,
    color: COLORS.clay,
  },
  hudAddress: {
    fontFamily: FONT_FAMILIES.sans,
    fontSize: FONT_SIZES.xs,
    fontWeight: FONT_WEIGHTS.semibold,
    color: COLORS.stone,
    lineHeight: 15,
  },
  hudTimestamp: {
    fontFamily: FONT_FAMILIES.mono,
    fontSize: 9,
    color: COLORS.sage,
  },
  offscreenStage: {
    position: 'absolute',
    left: -2000,
    top: 0,
    opacity: 0.01,
  },
  compositeCanvas: {
    width: 720,
    height: 540,
    backgroundColor: COLORS.bark,
    overflow: 'hidden',
  },
  compositePhoto: {
    width: '100%',
    height: '100%',
  },
  stampBanner: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(38, 48, 42, 0.90)',
  },
  stampAccentLine: {
    height: 3,
    backgroundColor: COLORS.clay,
  },
  stampContentRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  stampMapThumb: {
    width: 68,
    height: 68,
    borderRadius: 8,
    overflow: 'hidden',
    borderWidth: 2,
    borderColor: COLORS.clay,
    backgroundColor: COLORS.barkDark,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stampHeader: {
    fontFamily: FONT_FAMILIES.mono,
    fontSize: 12,
    fontWeight: FONT_WEIGHTS.bold,
    color: COLORS.clay,
  },
  stampAddress: {
    fontFamily: FONT_FAMILIES.sans,
    fontSize: 15,
    fontWeight: FONT_WEIGHTS.bold,
    color: COLORS.stone,
    lineHeight: 19,
  },
  stampMeta: {
    fontFamily: FONT_FAMILIES.mono,
    fontSize: 11,
    color: COLORS.sage,
  },
  hiddenWebView: {
    position: 'absolute',
    left: -1000,
    top: 0,
    width: 2,
    height: 2,
  },
  permissionBox: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 28,
    gap: 12,
  },
  permIconCircle: {
    width: 68,
    height: 68,
    borderRadius: 34,
    backgroundColor: COLORS.barkLight,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  permTitle: {
    fontFamily: FONT_FAMILIES.serif,
    fontSize: FONT_SIZES.xl,
    fontWeight: FONT_WEIGHTS.bold,
    color: COLORS.stone,
    textAlign: 'center',
  },
  permBody: {
    fontFamily: FONT_FAMILIES.sans,
    fontSize: FONT_SIZES.md,
    color: COLORS.sage,
    textAlign: 'center',
    lineHeight: 20,
  },
  permActions: {
    width: '100%',
    gap: 10,
    marginTop: 10,
  },
  errorBanner: {
    backgroundColor: COLORS.danger,
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  errorText: {
    fontFamily: FONT_FAMILIES.sans,
    fontSize: FONT_SIZES.sm,
    color: COLORS.white,
    textAlign: 'center',
  },
  bottomBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 28,
    paddingVertical: 24,
    backgroundColor: COLORS.bark,
    borderTopWidth: 1,
    borderTopColor: COLORS.barkLight,
  },
  galleryBtn: {
    alignItems: 'center',
    gap: 4,
    width: 64,
  },
  galleryLabel: {
    fontFamily: FONT_FAMILIES.mono,
    fontSize: FONT_SIZES.xxs,
    color: COLORS.sage,
    textTransform: 'uppercase',
  },
  shutterOuter: {
    width: 72,
    height: 72,
    borderRadius: 36,
    borderWidth: 4,
    borderColor: COLORS.clay,
    alignItems: 'center',
    justifyContent: 'center',
  },
  shutterInner: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: COLORS.stone,
    alignItems: 'center',
    justifyContent: 'center',
  },
  spacerBtn: {
    width: 64,
    alignItems: 'center',
  },
  stampingLabel: {
    fontFamily: FONT_FAMILIES.mono,
    fontSize: 9,
    fontWeight: FONT_WEIGHTS.bold,
    color: COLORS.clay,
  },
});
