import { NativeTabs } from 'expo-router/native-tabs';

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

export function DuoTabs() {
  const { app } = useTheme();
  return (
    <DuoTabsContext.Provider value>
      <NativeTabs
        tintColor={app.primary}
        screenListeners={({ navigation }) => ({
          tabPress: () => {
            if (!navigation.isFocused()) void triggerHaptic('tabChange').catch(() => {});
          },
        })}>
        {tabs.map(([name, label, icon]) => (
          <NativeTabs.Trigger key={name} name={name} disableAutomaticContentInsets>
            <NativeTabs.Trigger.Label>{label}</NativeTabs.Trigger.Label>
            <NativeTabs.Trigger.Icon sf={icon} />
          </NativeTabs.Trigger>
        ))}
      </NativeTabs>
    </DuoTabsContext.Provider>
  );
}
