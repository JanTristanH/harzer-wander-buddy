import { themedStyles } from '@/hooks/use-theme';
import React from 'react';
import { Text, View } from 'react-native';

export function BadgeTitle({ title }: { title?: string }) {
  const styles = useStyles();
  if (!title) return null;
  return <View style={styles.badge}><Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} style={styles.label}>{title}</Text></View>;
}
const useStyles = themedStyles((colors) => ({
  badge: {
    alignSelf: 'center', maxWidth: '100%', borderRadius: 16,
    paddingHorizontal: 12, paddingVertical: 6, backgroundColor: colors.fill('#e8eee2'),
    borderColor: colors.line('#c4d4bd'), borderWidth: 1,
  },
  label: { color: colors.ink('#2e6b4b'), fontSize: 13, lineHeight: 18, fontWeight: '700' },
}));
