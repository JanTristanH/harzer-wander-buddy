import { NativeTabs } from 'expo-router/native-tabs';
import { useIsFocused } from 'expo-router/react-navigation';
import { useState, type PropsWithChildren } from 'react';

import { DuoTabsContext } from '@/hooks/use-duo-tabs';
import { useTheme } from '@/hooks/use-theme';
import { triggerHaptic } from '@/lib/haptics-preferences';

const tabs = [
  ['index', 'Stempel', 'list.bullet'],
  ['map', 'Karte', 'map'],
  ['tours', 'Touren', 'signpost.right'],
  ['friends', 'Freunde', 'person.2'],
  ['profile', 'Profil', 'person.crop.circle'],
] as const;

/** Native tabs mount every screen at launch. Wait for the first visit, so the map does not load unseen. */
function FirstVisit({ children }: PropsWithChildren) {
  const isFocused = useIsFocused();
  const [isVisited, setIsVisited] = useState(isFocused);
  if (isFocused && !isVisited) setIsVisited(true);
  return isVisited ? children : null;
}

// Expo Router passes this on to every navigator, but its types for native tabs leave it out.
const firstVisitLayout = { screenLayout: ({ children }: PropsWithChildren) => <FirstVisit>{children}</FirstVisit> };

/** The tab bar of iOS itself. Touching the selection and dragging it to another tab comes with it. */
export function SystemTabs() {
  const { app } = useTheme();
  return (
    <DuoTabsContext.Provider value>
      <NativeTabs
        {...firstVisitLayout}
        tintColor={app.primary}
        screenListeners={({ navigation }) => ({
          tabPress: () => {
            if (!navigation.isFocused()) void triggerHaptic('tabChange').catch(() => {});
          },
        })}>
        {tabs.map(([name, label, icon]) => (
          <NativeTabs.Trigger key={name} name={name} contentStyle={{ backgroundColor: app.background }} disableAutomaticContentInsets>
            <NativeTabs.Trigger.Label>{label}</NativeTabs.Trigger.Label>
            <NativeTabs.Trigger.Icon sf={icon} />
          </NativeTabs.Trigger>
        ))}
      </NativeTabs>
    </DuoTabsContext.Provider>
  );
}
