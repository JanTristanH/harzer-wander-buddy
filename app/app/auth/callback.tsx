import { useRouter } from 'expo-router';
import React, { useEffect } from 'react';
import { ActivityIndicator, Platform, StyleSheet, View } from 'react-native';

import { useAuth } from '@/lib/auth';

export default function AuthCallbackRoute() {
  return <AuthCallbackScreen />;
}

export function AuthCallbackScreen({ legacy = false }: { legacy?: boolean }) {
  const router = useRouter();
  const { completeWebRedirectAuth, completeLegacyWebRedirect } = useAuth();
  const complete = legacy ? completeLegacyWebRedirect : completeWebRedirectAuth;

  useEffect(() => {
    let isMounted = true;

    async function finalizeAuth() {
      if (Platform.OS === 'web') {
        await complete?.();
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
  }, [complete, router]);

  return (
    <View style={styles.container}>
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
