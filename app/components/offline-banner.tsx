import Feather from '@expo/vector-icons/Feather';
import React from 'react';
import { Pressable, Text, View } from 'react-native';

import { themedStyles, useTheme } from '@/hooks/use-theme';

type Props = {
  label: string;
  count: number;
  expanded: boolean;
  onPress(): void;
};

// The surrounding layout reserves space; this control never floats over a page.
export function OfflineBanner({ label, count, expanded, onPress }: Props) {
  const colors = useTheme();
  const styles = useStyles();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`${label}. Synchronisierungsstatus anzeigen${count ? `, ${count} Änderungen ausstehend` : ''}`}
      accessibilityState={{ expanded }} onPress={onPress} style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
      <Feather name={label === 'Offline' ? 'cloud-off' : 'refresh-cw'} size={20} color={colors.app.primary} />
      <Text style={styles.label}>{label}</Text>
      {count > 0 ? <View style={styles.badge}><Text style={styles.count}>{count}</Text></View> : null}
      <Feather name="chevron-right" size={20} color={colors.app.primary} />
    </Pressable>
  );
}

const useStyles = themedStyles((colors) => ({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 44, paddingHorizontal: 16, paddingVertical: 10,
    borderRadius: 18, borderWidth: 1, borderColor: colors.line('#d5e2d2'), backgroundColor: colors.fill('#e7edde') },
  pressed: { opacity: 0.75 },
  label: { flex: 1, color: colors.app.text, fontSize: 14, fontWeight: '600' },
  badge: { minWidth: 24, minHeight: 24, paddingHorizontal: 6, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.app.primary },
  count: { color: colors.ink('#fff'), fontSize: 12, fontWeight: '600', fontVariant: ['tabular-nums'] },
}));
