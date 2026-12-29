import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { usePlannerColors } from '@/components/tour-planner-ui';

/** Label and current value stay readable at any font size: the value wraps below the label. */
export function StepSliderHeader({ label, value }: { label: string; value: string }) {
  const planner = usePlannerColors();
  return (
    <View style={styles.header}>
      <Text style={[styles.label, { color: planner.text }]}>{label}</Text>
      <Text style={[styles.value, { color: planner.accent }]}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'baseline', columnGap: 12 },
  label: { fontSize: 17, lineHeight: 25, fontWeight: '600', flexShrink: 1 },
  value: { fontSize: 20, lineHeight: 28, fontWeight: '700', fontVariant: ['tabular-nums'] },
});
