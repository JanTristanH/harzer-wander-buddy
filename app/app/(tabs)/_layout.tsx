import { useTheme } from '@/hooks/use-theme';
import { isLiquidGlassAvailable } from 'expo-glass-effect';
import { Tabs } from 'expo-router';
import React from 'react';
import { Platform, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useHasIosHinge } from '@/hooks/use-duo-tabs';
import { FloatingBarIcon } from '@/components/floating-bar-icon';
import { HapticTab } from '@/components/haptic-tab';
import { SystemTabs } from '@/components/system-tabs';
import { FLOATING_BAR_MAX_WIDTH, getMapTabBarBottomMargin, getTabBarBottomMargin, webCenteredBar } from '@/lib/tab-bar-layout';

export default function TabLayout() {
  const { app } = useTheme();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const barWidth = Math.min(width - 32, FLOATING_BAR_MAX_WIDTH);
  const tabBarBottomMargin = getTabBarBottomMargin(insets.bottom);

  const hasIosHinge = useHasIosHinge();
  // Fixed for the whole run, so the navigator and the state of the tabs never change under the user.
  if (hasIosHinge || isLiquidGlassAvailable()) return <SystemTabs />;

  return (
    <Tabs
      screenOptions={({ route }) => ({
        headerShown: false,
        tabBarButton: HapticTab,
        tabBarLabelPosition: 'below-icon',
        tabBarActiveTintColor: app.primary,
        tabBarInactiveTintColor: app.textMuted,
        tabBarStyle: {
          backgroundColor: app.surface,
          borderTopWidth: 0,
          height: 72,
          paddingTop: 6,
          paddingBottom: 6,
          ...(Platform.OS === 'web'
            ? { left: 16, right: 16, ...webCenteredBar }
            : { width: barWidth, marginHorizontal: (width - barWidth) / 2 }),
          marginBottom: route.name === 'map' ? getMapTabBarBottomMargin(insets.bottom) : tabBarBottomMargin,
          borderRadius: 24,
          position: 'absolute',
          shadowColor: app.shadow,
          shadowOffset: { width: 0, height: 8 },
          shadowOpacity: 0.08,
          shadowRadius: 18,
          elevation: 6,
        },
        tabBarLabelStyle: {
          fontWeight: '700',
          fontSize: 11,
        },
      })}>
      <Tabs.Screen
        name="index"
        options={{
          title: 'Stempel',
          tabBarAccessibilityLabel: 'Stempel',
          tabBarIcon: ({ color, focused }) => (
            <FloatingBarIcon color={color} focused={focused} name="index" size={24} />
          ),
        }}
      />
      <Tabs.Screen
        name="map"
        options={{
          title: 'Karte',
          tabBarAccessibilityLabel: 'Karte',
          tabBarIcon: ({ color, focused }) => (
            <FloatingBarIcon color={color} focused={focused} name="map" size={24} />
          ),
        }}
      />
      <Tabs.Screen
        name="tours"
        options={{
          title: 'Touren',
          tabBarAccessibilityLabel: 'Touren',
          tabBarIcon: ({ color, focused }) => (
            <FloatingBarIcon color={color} focused={focused} name="tours" size={24} />
          ),
        }}
      />
      <Tabs.Screen
        name="friends"
        options={{
          title: 'Freunde',
          tabBarAccessibilityLabel: 'Freunde',
          tabBarIcon: ({ color, focused }) => (
            <FloatingBarIcon color={color} focused={focused} name="friends" size={24} />
          ),
        }}
      />
      <Tabs.Screen
        name="profile"
        options={{
          title: 'Profil',
          tabBarAccessibilityLabel: 'Profil',
          tabBarIcon: ({ color, focused }) => (
            <FloatingBarIcon color={color} focused={focused} name="profile" size={24} />
          ),
        }}
      />
    </Tabs>
  );
}
