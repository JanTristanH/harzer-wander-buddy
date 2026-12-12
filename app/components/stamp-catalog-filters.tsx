import React, { useState } from 'react';
import { LinearGradient } from 'expo-linear-gradient';
import { Design } from '@/constants/theme';
import { useReduceMotion } from '@/hooks/use-reduce-motion';
import { Platform, Pressable, ScrollView, StyleSheet, Text, View, type ViewStyle } from 'react-native';
import { SPECIAL_STAMP_COLOR, stampThemeLabels, type StampTypeFilter } from '@/lib/stamp-catalog';

const releaseTransition = Platform.select({
  web: {
    transitionProperty: 'transform, opacity',
    transitionDuration: '150ms',
    transitionTimingFunction: 'cubic-bezier(0.16, 1, 0.3, 1)',
  } as ViewStyle,
});

export function filterFeedback(pressed: boolean, reducedMotion: boolean) {
  if (!pressed) return reducedMotion ? undefined : releaseTransition;
  return reducedMotion ? styles.pressed : styles.pressedScale;
}

export function StampCatalogFilters({ type, theme, themes, onTypeChange, onThemeChange, automatic = false, themeOnly = false, includeBadgeRelevant = false }: {
  type: StampTypeFilter; theme: string; themes: string[];
  onTypeChange: (type: StampTypeFilter) => void; onThemeChange: (theme: string) => void;
  automatic?: boolean; themeOnly?: boolean; includeBadgeRelevant?: boolean;
}) {
  const reducedMotion = useReduceMotion();
  const surface = automatic ? Design.color.surface : Design.color.canvas;
  function chip(key: string, label: string, selected: boolean, onPress: () => void) {
    return <Pressable key={key} accessibilityRole="button" accessibilityState={{ selected }}
      accessibilityLabel={label} onPress={onPress} aria-pressed={selected}
      style={({ pressed }) => [
        styles.chip, selected && styles.selected,
        filterFeedback(pressed, reducedMotion),
      ]}>
      <Text style={[styles.label, selected && styles.selectedLabel]}>{label}</Text>
    </Pressable>;
  }
  return <View style={styles.container}>
    {!themeOnly ? <><Text style={styles.caption}>{automatic ? 'Standard: Sonderstempel erst bei näherem Zoom.' : 'Stempelart · Sonderstempel sind violett'}</Text>
    <StampFilterScroll surface={surface}>
      {(automatic ? ['auto', 'all', 'regular', 'special'] as const : ['all', 'regular', 'special'] as const).map(key => chip(key,
        { auto: 'Standard', all: 'Alle Arten', regular: 'Regulär (1–222)', special: 'Sonderstempel' }[key],
        type === key, () => onTypeChange(key)))}
    </StampFilterScroll></> : null}
    {themes.length > 0 || includeBadgeRelevant ? <StampFilterScroll surface={surface}>
      {chip('all-themes', 'Alle Themen', theme === '', () => onThemeChange(''))}
      {includeBadgeRelevant ? chip('badge-relevant', 'Abzeichenrelevant', theme === 'badge-relevant', () => onThemeChange('badge-relevant')) : null}
      {themes.map(key => chip(key, stampThemeLabels[key] || key, theme === key, () => onThemeChange(key)))}
    </StampFilterScroll> : null}
  </View>;
}

export function StampFilterScroll({ children, surface = Design.color.canvas }: React.PropsWithChildren<{ surface?: string }>) {
  const filterEdgeColors = ['transparent', surface] as const;
  const metrics = React.useRef({ offset: 0, viewport: 0, content: 0 });
  const [edges, setEdges] = useState({ left: false, right: false });

  function updateEdges(values: Partial<typeof metrics.current>) {
    Object.assign(metrics.current, values);
    const { offset, viewport, content } = metrics.current;
    const left = offset > 1;
    const right = viewport > 0 && content - viewport - offset > 1;
    setEdges((current) => current.left === left && current.right === right ? current : { left, right });
  }

  return (
    <View>
      <ScrollView
        horizontal
        keyboardShouldPersistTaps="handled"
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.filterRow}
        onLayout={({ nativeEvent }) => updateEdges({ viewport: nativeEvent.layout.width })}
        onContentSizeChange={(content) => updateEdges({ content })}
        onScroll={({ nativeEvent }) => updateEdges({ offset: nativeEvent.contentOffset.x })}
        scrollEventThrottle={32}>
        {children}
      </ScrollView>
      {edges.left ? <LinearGradient pointerEvents="none" colors={filterEdgeColors}
        start={{ x: 1, y: 0 }} end={{ x: 0, y: 0 }} style={[styles.filterEdge, styles.filterEdgeLeft]} /> : null}
      {edges.right ? <LinearGradient pointerEvents="none" colors={filterEdgeColors}
        start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={[styles.filterEdge, styles.filterEdgeRight]} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  filterEdge: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    width: 12,
  },
  filterEdgeLeft: { left: 0 },
  filterEdgeRight: { right: 0 },
  container: { gap: 8, marginVertical: 10 },
  filterRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 4, paddingHorizontal: 2 },
  caption: { color: '#695479', fontSize: 12 },
  pressed: { opacity: 0.85 },
  pressedScale: { opacity: 0.85, transform: [{ scale: 0.96 }] },
  chip: { minHeight: Design.touch, justifyContent: 'center', paddingHorizontal: 12, paddingVertical: 9, borderWidth: 1, borderColor: 'rgba(76,55,105,0.18)', borderRadius: 999, backgroundColor: '#faf8fd' },
  selected: { backgroundColor: SPECIAL_STAMP_COLOR, borderColor: SPECIAL_STAMP_COLOR },
  label: { color: '#4c3769', fontSize: 13, lineHeight: 18, fontWeight: '600' }, selectedLabel: { color: '#fff' },
});
