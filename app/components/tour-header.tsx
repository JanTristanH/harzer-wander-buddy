import type { PropsWithChildren } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { BackButton } from '@/components/page-shell';
import { BuddyColors, Fonts } from '@/constants/theme';

/** Compact bar above the tour map: round back button, serif title and page actions. */
export function TourHeader({ title, backLabel, onBack, children }: PropsWithChildren<{
  title: string;
  backLabel: string;
  onBack: () => void;
}>) {
  return (
    <View style={styles.bar}>
      <BackButton label={backLabel} onPress={onBack} />
      <Text accessibilityRole="header" numberOfLines={1} style={styles.title}>{title}</Text>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { minHeight: 60, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 6, gap: 8 },
  title: { flex: 1, minWidth: 0, fontFamily: Fonts.serif, fontSize: 20, lineHeight: 26, color: BuddyColors.titleText },
});
