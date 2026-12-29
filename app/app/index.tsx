import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useState } from 'react';
import { isStaticWebsite } from '@/lib/static-website';
import { Redirect } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { TabRedirect } from '@/components/tab-redirect';
import { useMapResumeOwner } from '@/hooks/use-map-resume';
import { useAuth } from '@/lib/auth';
import { resumeMapRegion } from '@/lib/map-resume';
import { LaunchBackground } from '@/constants/theme';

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
    // LaunchScreenHost covers this route and continues the native splash.
    return <View style={styles.launch} />;
  }

  // New guests stay on the launch picture until they tap "Los geht’s".
  if (showOnboarding) return <Redirect href={isAuthenticated ? '/onboarding' : '/onboarding?intro=1'} />;
  return <TabRedirect href={resumesMap ? '/(tabs)/map' : '/(tabs)'} />;
}

const styles = StyleSheet.create({
  launch: { flex: 1, backgroundColor: LaunchBackground },
});
