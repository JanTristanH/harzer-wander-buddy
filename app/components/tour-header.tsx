import type { PropsWithChildren } from 'react';
import { Text, View } from 'react-native';

import { BackButton } from '@/components/page-shell';
import { Fonts } from '@/constants/theme';
import { themedStyles } from '@/hooks/use-theme';

/** Compact bar above the tour map: round back button, serif title and page actions. */
export function TourHeader({ title, backLabel, onBack, children }: PropsWithChildren<{
  title: string;
  backLabel: string;
  onBack: () => void;
}>) {
  const styles = useStyles();
  return (
    <View style={styles.bar}>
      <BackButton label={backLabel} onPress={onBack} />
      <Text accessibilityRole="header" numberOfLines={1} style={styles.title}>{title}</Text>
      {children}
    </View>
  );
}

const useStyles = themedStyles((colors) => ({
  bar: { minHeight: 60, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 6, gap: 8 },
  title: { flex: 1, minWidth: 0, fontFamily: Fonts.serif, fontSize: 20, lineHeight: 26, color: colors.buddy.titleText },
}));
