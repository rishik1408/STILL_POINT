// ============================================================
// STILL POINT Mobile Root Layout (Expo Router)
// Provides AuthProvider, global offline queue auto-sync on
// NetInfo reconnect, and Stone & Sage navigation chrome.
// ============================================================

import React, { useEffect, useRef, useState } from 'react';
import { Stack, useRouter, useSegments } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import * as Notifications from 'expo-notifications';
import * as SplashScreen from 'expo-splash-screen';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AuthProvider, useAuth } from '@/context/AuthContext';
import { subscribeToOfflineAutoSync } from '@/lib/offline-queue';
import {
  processOfflineDraft,
  processOfflineIssueUpdate,
} from '@/lib/offline-sync-processor';
import {
  extractIssueIdFromNotificationData,
  startProximityMonitoring,
} from '@/lib/proximity-service';
import { COLORS } from '@/theme/tokens';

SplashScreen.preventAutoHideAsync().catch(() => {});

function RootNavigator() {
  const { user, loading } = useAuth();
  const segments = useSegments();
  const router = useRouter();
  const [pendingIssueId, setPendingIssueId] = useState<string | null>(null);
  const handledNotifIds = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (!loading) {
      SplashScreen.hideAsync().catch(() => {});
    }
  }, [loading]);

  // Listen for notification taps (both warm foreground/background & cold start)
  useEffect(() => {
    let active = true;
    const captureResponse = (response: Notifications.NotificationResponse | null) => {
      if (!response || !active) return;
      const reqId = response.notification?.request?.identifier;
      if (reqId && handledNotifIds.current.has(reqId)) return;
      const issueId = extractIssueIdFromNotificationData(
        response.notification?.request?.content?.data
      );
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

  return (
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
  );
}

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <AuthProvider>
        <StatusBar style="dark" />
        <RootNavigator />
      </AuthProvider>
    </SafeAreaProvider>
  );
}
