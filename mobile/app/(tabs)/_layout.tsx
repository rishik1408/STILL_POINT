// ============================================================
// STILL POINT Citizen 4-Tab Bottom Navigation Layout
// Strictly Citizen-only tabs (Officials Portal remains web-only)
// ============================================================

import React from 'react';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';
import { Tabs, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  CheckCheck,
  FolderKanban,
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
} from '@/theme/tokens';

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
        <StillPointLogo size="sm" variant="portal" color={COLORS.bark} irisColor={COLORS.clay} />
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
          backgroundColor: COLORS.stone,
          borderTopColor: COLORS.linen,
          borderTopWidth: 1,
          height: 58 + Math.max(insets.bottom, 6),
          paddingTop: 6,
          paddingBottom: Math.max(insets.bottom, 8),
          elevation: 4,
        },
        tabBarLabelStyle: {
          fontFamily: FONT_FAMILIES.sans,
          fontSize: 11,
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
          tabBarIcon: ({ color, size }) => <FolderKanban size={size - 2} color={color} />,
        }}
      />
      <Tabs.Screen
        name="auditor"
        options={{
          title: 'Audit',
          tabBarIcon: ({ color, size }) => <CheckCheck size={size - 2} color={color} />,
        }}
      />
    </Tabs>
  );
}

const styles = StyleSheet.create({
  topBar: {
    backgroundColor: COLORS.stone,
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
    fontFamily: FONT_FAMILIES.serif,
    fontSize: FONT_SIZES.base,
    fontWeight: FONT_WEIGHTS.bold,
    color: COLORS.bark,
    letterSpacing: 2.2,
  },
  signOutBtn: {
    width: 34,
    height: 34,
    borderRadius: RADII.full,
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.linen,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
