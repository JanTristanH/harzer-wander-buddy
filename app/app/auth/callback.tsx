import { useRouter } from 'expo-router';
import React, { useEffect } from 'react';
import { ActivityIndicator, Platform, StyleSheet, View } from 'react-native';

import { useAuth } from '@/lib/auth';
import { BuddyBackdrop } from '@/components/page-shell';

export default function AuthCallbackScreen() {
  const router = useRouter();
  const { completeWebRedirectAuth } = useAuth();

  useEffect(() => {
    let isMounted = true;

    async function finalizeAuth() {
      if (Platform.OS === 'web') {
        await completeWebRedirectAuth();
      }

      if (!isMounted) {
        return;
      }

      router.replace('/login');
    }

    void finalizeAuth();

    return () => {
      isMounted = false;
    };
  }, [completeWebRedirectAuth, router]);

  return (
    <View style={styles.container}>
      <BuddyBackdrop />
      <ActivityIndicator size="small" />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
