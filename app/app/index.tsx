import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useState } from 'react';
import { isStaticWebsite } from '@/lib/static-website';
import { Redirect } from 'expo-router';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';

import { useMapResumeOwner } from '@/hooks/use-map-resume';
import { useAuth } from '@/lib/auth';
import { resumeMapRegion } from '@/lib/map-resume';
import { BuddyBackdrop } from '@/components/page-shell';

export default function IndexScreen() {
  const { hasCompletedOnboarding, isAuthenticated, isLoading } = useAuth();

  const [firstVisit, setFirstVisit] = useState<boolean | null>(null);
  useEffect(() => {
    if (isLoading || isStaticWebsite || isAuthenticated) return;
    let active = true;
    AsyncStorage.getItem('hwb-onboarding-seen')
      .then((seen) => { if (active) setFirstVisit(seen === null); })
      .catch(() => { if (active) setFirstVisit(false); });
    return () => { active = false; };
  }, [isLoading, isAuthenticated]);

  const showOnboarding = isAuthenticated ? !hasCompletedOnboarding : firstVisit;
  const owner = useMapResumeOwner();
  // Only a start that would open the list may continue on the map instead.
  const canResumeMap = owner !== null && showOnboarding === false;
  const [resumesMap, setResumesMap] = useState<boolean | null>(null);
  useEffect(() => {
    if (!canResumeMap || !owner) return;
    let active = true;
    void resumeMapRegion(owner).then((resumes) => { if (active) setResumesMap(resumes); });
    return () => { active = false; };
  }, [canResumeMap, owner]);

  if (
    isLoading ||
    (!isAuthenticated && !isStaticWebsite && firstVisit === null) ||
    (canResumeMap && resumesMap === null)
  ) {
    return (
      <View style={styles.loadingShell}>
        <BuddyBackdrop />
        <View style={styles.loadingCard}>
          <ActivityIndicator color="#397b52" size="small" />
          <Text style={styles.loadingEyebrow}>Harzer Wander Buddy</Text>
          <Text style={styles.loadingCopy}>Startet und stellt deine Sitzung wieder her...</Text>
        </View>
      </View>
    );
  }

  return <Redirect href={showOnboarding ? '/onboarding' : resumesMap ? '/(tabs)/map' : '/(tabs)'} />;
}

const styles = StyleSheet.create({
  loadingShell: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
    backgroundColor: '#f4efe4',
  },
  loadingCard: {
    width: '100%',
    maxWidth: 340,
    borderRadius: 18,
    backgroundColor: '#ffffff',
    paddingHorizontal: 18,
    paddingVertical: 16,
    alignItems: 'center',
    gap: 8,
    shadowColor: '#141e14',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.08,
    shadowRadius: 18,
    elevation: 3,
  },
  loadingEyebrow: {
    color: '#2f6d49',
    fontSize: 12,
    lineHeight: 16,
    letterSpacing: 1.8,
    textTransform: 'uppercase',
    fontWeight: '700',
  },
  loadingCopy: {
    color: '#4f5f52',
    fontSize: 14,
    lineHeight: 20,
    textAlign: 'center',
  },
});
