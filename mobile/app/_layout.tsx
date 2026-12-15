// ============================================================
// STILL POINT Mobile Root Layout (Expo Router)
// - Loads website Google Fonts (Plus Jakarta Sans, Inter, JetBrains Mono)
// - Plays branded StartupSplash seamlessly from expo-splash-screen
// - Resets the 5-minute inactivity timer on root touch interactions
// - Manages offline queue auto-sync & 100m proximity floating badge
// ============================================================

import React, { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Stack, useRouter, useSegments } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import * as Notifications from 'expo-notifications';
import * as SplashScreen from 'expo-splash-screen';
import { useFonts } from 'expo-font';
import {
  PlusJakartaSans_500Medium,
  PlusJakartaSans_600SemiBold,
  PlusJakartaSans_700Bold,
  PlusJakartaSans_800ExtraBold,
} from '@expo-google-fonts/plus-jakarta-sans';
import {
  Inter_400Regular,
  Inter_500Medium,
  Inter_600SemiBold,
  Inter_700Bold,
} from '@expo-google-fonts/inter';
import {
  JetBrainsMono_400Regular,
  JetBrainsMono_500Medium,
  JetBrainsMono_600SemiBold,
} from '@expo-google-fonts/jetbrains-mono';
import {
  SafeAreaProvider,
  useSafeAreaInsets,
} from 'react-native-safe-area-context';
import { Camera } from 'lucide-react-native';
import { StartupSplash } from '@/components/StartupSplash';
import { AuthProvider, useAuth } from '@/context/AuthContext';
import { subscribeToOfflineAutoSync } from '@/lib/offline-queue';
import {
  processOfflineDraft,
  processOfflineIssueUpdate,
} from '@/lib/offline-sync-processor';
import {
  extractIssueIdFromNotificationData,
  type NearbyIssueMatch,
  proximityTracker,
  startProximityMonitoring,
} from '@/lib/proximity-service';
import { sanitizeDeepLinkIssueId } from '@/lib/security';
import {
  COLORS,
  FONT_FAMILIES,
  FONT_SIZES,
  FONT_WEIGHTS,
  RADII,
} from '@/lib/theme';

SplashScreen.preventAutoHideAsync().catch(() => {});

function RootNavigator({ fontsReady }: { fontsReady: boolean }) {
  const { user, loading, recordUserActivity } = useAuth();
  const segments = useSegments();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [introDone, setIntroDone] = useState(false);
  const [pendingIssueId, setPendingIssueId] = useState<string | null>(null);
  const [activeMatch, setActiveMatch] = useState<NearbyIssueMatch | null>(null);
  const handledNotifIds = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (fontsReady && !loading) {
      SplashScreen.hideAsync().catch(() => {});
    }
  }, [fontsReady, loading]);

  // Listen for notification taps (sanitizing deep-link issue IDs strictly)
  useEffect(() => {
    let active = true;
    const captureResponse = (response: Notifications.NotificationResponse | null) => {
      if (!response || !active) return;
      const reqId = response.notification?.request?.identifier;
      if (reqId && handledNotifIds.current.has(reqId)) return;
      const rawIssueId = extractIssueIdFromNotificationData(
        response.notification?.request?.content?.data
      );
      const issueId = sanitizeDeepLinkIssueId(rawIssueId);
      if (issueId) {
        if (reqId) handledNotifIds.current.add(reqId);
        setPendingIssueId(issueId);
      }
    };

    try {
      Notifications.getLastNotificationResponseAsync()
        .then(captureResponse)
        .catch(() => {});
    } catch {
      // Notifications unavailable
    }

    let sub: Notifications.EventSubscription | null = null;
    try {
      sub = Notifications.addNotificationResponseReceivedListener(captureResponse);
    } catch {
      // Notifications listener unavailable
    }
    return () => {
      active = false;
      try {
        sub?.remove();
      } catch {
        // Ignore cleanup errors
      }
    };
  }, []);

  // Clear proximity/deep-link state when signed out (including after 5-min inactivity timeout)
  useEffect(() => {
    if (!user) {
      setPendingIssueId(null);
      setActiveMatch(null);
    }
  }, [user]);

  // Enforce route guard & execute notification deep-link once auth resolves
  useEffect(() => {
    if (loading) return;
    const rootSegment = segments[0] as string | undefined;
    const inProtectedRoute =
      rootSegment === '(tabs)' || rootSegment === 'verify-issue';

    if (!user && inProtectedRoute) {
      router.replace('/login');
      return;
    }

    if (user && pendingIssueId) {
      const targetId = pendingIssueId;
      setPendingIssueId(null);
      router.push({
        pathname: '/verify-issue/[id]',
        params: { id: targetId },
      } as never);
      return;
    }

    if (user && rootSegment === 'login') {
      router.replace('/(tabs)/map');
    }
  }, [user, loading, segments, router, pendingIssueId]);

  // Background auto-sync for queued offline reports + proximity verification updates
  useEffect(() => {
    if (!user) return;
    const unsubscribe = subscribeToOfflineAutoSync(
      async (draft) => {
        await processOfflineDraft(draft);
      },
      undefined,
      async (update) => {
        await processOfflineIssueUpdate(update);
      }
    );
    return unsubscribe;
  }, [user]);

  // Start 100m proximity monitoring when citizen is signed in
  useEffect(() => {
    if (!user) return;
    return startProximityMonitoring({ currentUserId: user.id });
  }, [user]);

  // Keep reactive proximity match state for persistent floating badge
  useEffect(() => {
    return proximityTracker.subscribe((state) => {
      setActiveMatch(state.activeMatch);
    });
  }, []);

  const rootSegment = segments[0] as string | undefined;
  const showFloatingProximityBadge =
    Boolean(user && activeMatch) &&
    rootSegment === '(tabs)';

  const distanceLabel = activeMatch
    ? `~${Math.max(1, Math.round(activeMatch.distanceMeters))}m`
    : '';

  return (
    <View
      style={styles.rootContainer}
      onStartShouldSetResponderCapture={() => {
        if (user) recordUserActivity();
        return false;
      }}
      onTouchStart={() => {
        if (user) recordUserActivity();
      }}
    >
      <Stack
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: COLORS.stone },
          animation: 'fade',
        }}
      >
        <Stack.Screen name="index" />
        <Stack.Screen name="login" />
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="verify-issue/[id]" />
      </Stack>

      {showFloatingProximityBadge && activeMatch ? (
        <Pressable
          onPress={() =>
            router.push({
              pathname: '/verify-issue/[id]',
              params: { id: activeMatch.issue.id },
            } as never)
          }
          style={({ pressed }) => [
            styles.proximityBadge,
            { bottom: 74 + Math.max(insets.bottom, 6) },
            pressed && { opacity: 0.9 },
          ]}
          accessibilityLabel={`Nearby defect ${distanceLabel}, tap to update`}
        >
          <View style={styles.proximityDot} />
          <Camera size={14} color={COLORS.stone} />
          <Text style={styles.proximityText} numberOfLines={1}>
            {distanceLabel} · Update {activeMatch.issue.category}
          </Text>
        </Pressable>
      ) : null}

      {fontsReady && !introDone ? (
        <StartupSplash onFinish={() => setIntroDone(true)} />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  rootContainer: {
    flex: 1,
    backgroundColor: COLORS.stone,
  },
  proximityBadge: {
    position: 'absolute',
    left: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    backgroundColor: COLORS.bark,
    borderWidth: 1,
    borderColor: COLORS.clay,
    paddingHorizontal: 13,
    paddingVertical: 9,
    borderRadius: RADII.full,
    maxWidth: '64%',
    elevation: 5,
    shadowColor: COLORS.bark,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 6,
  },
  proximityDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: COLORS.clay,
  },
  proximityText: {
    fontFamily: FONT_FAMILIES.sansSemiBold,
    fontSize: FONT_SIZES.xs,
    color: COLORS.stone,
  },
});

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts({
    PlusJakartaSans_500Medium,
    PlusJakartaSans_600SemiBold,
    PlusJakartaSans_700Bold,
    PlusJakartaSans_800ExtraBold,
    Inter_400Regular,
    Inter_500Medium,
    Inter_600SemiBold,
    Inter_700Bold,
    JetBrainsMono_400Regular,
    JetBrainsMono_500Medium,
    JetBrainsMono_600SemiBold,
  });

  const fontsReady = Boolean(fontsLoaded || fontError);

  return (
    <SafeAreaProvider>
      <AuthProvider>
        <StatusBar style="dark" />
        <RootNavigator fontsReady={fontsReady} />
      </AuthProvider>
    </SafeAreaProvider>
  );
}
