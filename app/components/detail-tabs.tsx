import Feather from '@expo/vector-icons/Feather';
import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { AppColors, BuddyColors, Layout } from '@/constants/theme';

export type DetailTab<Key extends string> = { key: Key; label: string };

/** Section tabs shared by the detail views (points of interest, profiles). */
export function DetailTabs<Key extends string>({
  tabs,
  active,
  onSelect,
}: {
  tabs: readonly DetailTab<Key>[];
  active: Key;
  onSelect: (key: Key) => void;
}) {
  return (
    <View accessibilityRole="tablist" style={styles.tabs}>
      {tabs.map(({ key, label }) => {
        const selected = key === active;
        return (
          <Pressable
            key={key}
            accessibilityLabel={label}
            accessibilityRole="tab"
            accessibilityState={{ selected }}
            aria-selected={selected}
            onPress={() => onSelect(key)}
            style={[styles.tab, selected && styles.tabSelected]}>
            {selected ? <Feather accessible={false} name="check" size={14} color={BuddyColors.accent} /> : null}
            <Text style={[styles.label, selected && styles.labelSelected]}>{label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  tabs: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  tab: {
    flexGrow: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    minHeight: Layout.touchTarget,
    minWidth: 92,
    paddingHorizontal: 14,
    paddingVertical: 11,
    borderWidth: 1,
    borderColor: 'transparent',
    borderRadius: 14,
    backgroundColor: AppColors.subtle,
  },
  tabSelected: { backgroundColor: BuddyColors.selected, borderColor: BuddyColors.accent },
  label: { color: AppColors.textMuted, fontSize: 12, lineHeight: 16 },
  labelSelected: { color: BuddyColors.titleText, fontWeight: '700' },
});
