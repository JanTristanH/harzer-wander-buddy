import { useOpenTab } from '@/hooks/use-open-tab';
import { themedStyles } from '@/hooks/use-theme';
import { useFocusEffect } from 'expo-router';
import React, { useCallback } from 'react';
import { View } from 'react-native';

import { AuthGuard } from '@/components/auth-guard';
import { BuddyBackdrop } from '@/components/page-shell';
import { SkeletonBlock } from '@/components/skeleton';
import { useAdminAccess } from '@/lib/auth';

function ProfileRedirect() {
  const openTab = useOpenTab();
  useFocusEffect(useCallback(() => openTab('/(tabs)/profile', { replace: true }), [openTab]));
  return null;
}

export function AdminGuard({ children }: React.PropsWithChildren) {
  const styles = useStyles();
  const { isAdmin, isResolved } = useAdminAccess();

  return (
    <AuthGuard>
      {!isResolved ? (
        <View style={styles.centered}>
          <BuddyBackdrop />
          <View style={styles.loadingCard}>
            <SkeletonBlock height={16} radius={8} tone="strong" width="42%" />
            <SkeletonBlock height={42} radius={14} width="100%" />
            <SkeletonBlock height={14} radius={7} width="66%" />
          </View>
        </View>
      ) : isAdmin ? (
        <>{children}</>
      ) : (
        <ProfileRedirect />
      )}
    </AuthGuard>
  );
}

const useStyles = themedStyles((colors) => ({
  centered: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
    gap: 10,
  },
  loadingCard: {
    width: '100%',
    maxWidth: 320,
    backgroundColor: colors.fill('#ffffff'),
    borderRadius: 18,
    paddingHorizontal: 16,
    paddingVertical: 16,
    gap: 12,
    shadowColor: '#141E14',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.08,
    shadowRadius: 18,
    elevation: 3,
  },
}));
