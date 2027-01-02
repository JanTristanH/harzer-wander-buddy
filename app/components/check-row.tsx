import Feather from '@expo/vector-icons/Feather';
import React, { memo } from 'react';
import { Pressable, Text, View } from 'react-native';

import { Layout } from '@/constants/theme';
import { themedStyles, useTheme } from '@/hooks/use-theme';

/** One line of a list with multiple selection. `onPress` gets the ID, so it can stay the same for all rows. */
export const CheckRow = memo(function CheckRow({ id, label, detail, checked, heading, onPress }: {
  id: string; label: string; detail?: string; checked: boolean;
  /** Selects the whole group below it. */
  heading?: boolean;
  onPress: (id: string) => void;
}) {
  const colors = useTheme();
  const styles = useStyles();
  return (
    <Pressable accessibilityLabel={`${heading ? 'Alle auf ' : ''}${label}${detail ? `, ${detail}` : ''}`} accessibilityRole="checkbox"
      accessibilityState={{ checked }} aria-checked={checked} onPress={() => onPress(id)}
      style={({ pressed }) => [heading ? styles.heading : styles.row, !heading && checked && styles.checked, pressed && styles.pressed]}>
      <View style={[styles.box, checked && styles.boxChecked]}>
        {checked ? <Feather color={colors.buddy.onPrimary} name="check" size={14} /> : null}
      </View>
      <View style={styles.fill}>
        <Text style={[styles.label, (heading || checked) && styles.strong]}>{label}</Text>
        {detail ? <Text style={styles.detail}>{detail}</Text> : null}
      </View>
    </Pressable>
  );
});

const useStyles = themedStyles((colors) => ({
  fill: { flex: 1 },
  row: {
    minHeight: Layout.touchTarget, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 12, paddingVertical: 10,
    borderWidth: 2, borderColor: colors.buddy.border, borderRadius: 16, backgroundColor: colors.buddy.card,
  },
  heading: { minHeight: Layout.touchTarget, flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 8, paddingHorizontal: 14, paddingVertical: 6 },
  checked: { borderColor: colors.buddy.accent, backgroundColor: colors.buddy.selected },
  label: { color: colors.buddy.body, fontSize: 15, lineHeight: 20 },
  strong: { color: colors.buddy.titleText, fontWeight: '700' },
  detail: { color: colors.buddy.hint, fontSize: 13, lineHeight: 18 },
  box: { width: 24, height: 24, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: colors.buddy.inputBorderStrong, borderRadius: 7 },
  boxChecked: { borderColor: colors.buddy.accent, backgroundColor: colors.buddy.accent },
  pressed: { opacity: 0.88 },
}));
