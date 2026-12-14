// ============================================================
// STILL POINT Mobile Citizen 4-Tab Bottom Navigation Layout
// Matches website UserLayout Stone & Sage mobile chrome (#EDE9E0),
// Plus Jakarta Sans / Inter typography, and clean white Eye emblem.
// Strictly Citizen-only tabs (Officials Portal remains web-only).
// ============================================================

import React from 'react';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';
import { Tabs, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  CheckSquare,
  Layers,
  LogOut,
  Map as MapIcon,
  PlusCircle,
} from 'lucide-react-native';
import { StillPointLogo } from '@/components/StillPointLogo';
import { useAuth } from '@/context/AuthContext';
import {
  COLORS,
  FONT_FAMILIES,
  FONT_SIZES,
  FONT_WEIGHTS,
  RADII,
} from '@/lib/theme';

function CitizenTopBar() {
  const { signOut } = useAuth();
  const router = useRouter();
  const insets = useSafeAreaInsets();

  const handleSignOut = () => {
    Alert.alert(
      'Sign out?',
      'Offline drafts stay saved on this device.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Sign Out',
          style: 'destructive',
          onPress: async () => {
            await signOut();
            router.replace('/login');
          },
        },
      ]
    );
  };

  return (
    <View style={[styles.topBar, { paddingTop: Math.max(insets.top, 12) + 4 }]}>
      <View style={styles.brandRow}>
        <StillPointLogo size={32} variant="card" color={COLORS.moss} irisColor={COLORS.clay} />
        <Text style={styles.brandTitle}>STILL POINT</Text>
      </View>

      <Pressable
        onPress={handleSignOut}
        style={({ pressed }) => [styles.signOutBtn, pressed && { opacity: 0.7 }]}
        accessibilityLabel="Sign Out"
      >
        <LogOut size={16} color={COLORS.moss} />
      </Pressable>
    </View>
  );
}

export default function CitizenTabsLayout() {
  const insets = useSafeAreaInsets();

  return (
    <Tabs
      screenOptions={{
        header: () => <CitizenTopBar />,
        tabBarActiveTintColor: COLORS.clay,
        tabBarInactiveTintColor: COLORS.moss,
        tabBarStyle: {
          backgroundColor: COLORS.chrome,
          borderTopColor: COLORS.linen,
          borderTopWidth: 1,
          height: 60 + Math.max(insets.bottom, 6),
          paddingTop: 7,
          paddingBottom: Math.max(insets.bottom, 8),
          elevation: 4,
        },
        tabBarLabelStyle: {
          fontFamily: FONT_FAMILIES.sansSemiBold,
          fontSize: 10,
          fontWeight: FONT_WEIGHTS.semibold,
          marginTop: 2,
        },
      }}
    >
      <Tabs.Screen
        name="map"
        options={{
          title: 'Map',
          tabBarIcon: ({ color, size }) => <MapIcon size={size - 2} color={color} />,
        }}
      />
      <Tabs.Screen
        name="report"
        options={{
          title: 'Report',
          tabBarIcon: ({ color, size }) => <PlusCircle size={size - 2} color={color} />,
        }}
      />
      <Tabs.Screen
        name="registry"
        options={{
          title: 'Assets',
          tabBarIcon: ({ color, size }) => <Layers size={size - 2} color={color} />,
        }}
      />
      <Tabs.Screen
        name="auditor"
        options={{
          title: 'Audit',
          tabBarIcon: ({ color, size }) => <CheckSquare size={size - 2} color={color} />,
        }}
      />
    </Tabs>
  );
}

const styles = StyleSheet.create({
  topBar: {
    backgroundColor: COLORS.chrome,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.linen,
    paddingHorizontal: 16,
    paddingBottom: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  brandTitle: {
    fontFamily: FONT_FAMILIES.headingExtraBold,
    fontSize: FONT_SIZES.md,
    fontWeight: FONT_WEIGHTS.extrabold,
    color: COLORS.bark,
    letterSpacing: -0.3,
  },
  signOutBtn: {
    width: 34,
    height: 34,
    borderRadius: RADII.md,
    backgroundColor: COLORS.white,
    borderWidth: 1,
    borderColor: COLORS.linen,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
