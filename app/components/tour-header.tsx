import type { PropsWithChildren } from 'react';
import { Platform, Text, View } from 'react-native';

import { BackButton } from '@/components/page-shell';
import { Fonts, Layout } from '@/constants/theme';
import { themedStyles } from '@/hooks/use-theme';

/**
 * Width limit for the page around a tour map. On an iPad the map fills the window; header and sheet
 * keep to the usual column themselves.
 */
export const TOUR_PAGE_MAX_WIDTH = Platform.OS === 'ios' ? undefined : Layout.contentWidth;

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
  bar: { width: '100%', maxWidth: Layout.contentWidth, alignSelf: 'center', minHeight: 60, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 6, gap: 8 },
  title: { flex: 1, minWidth: 0, fontFamily: Fonts.serif, fontSize: 20, lineHeight: 26, color: colors.buddy.titleText },
}));
