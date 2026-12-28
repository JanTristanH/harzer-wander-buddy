import React, { useState } from 'react';
import { LinearGradient } from 'expo-linear-gradient';
import { Design } from '@/constants/theme';
import { themedStyles, useTheme } from '@/hooks/use-theme';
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

const pressedStyles = StyleSheet.create({
  fade: { opacity: 0.85 },
  scale: { opacity: 0.85, transform: [{ scale: 0.97 }] },
});

export function filterFeedback(pressed: boolean, reducedMotion: boolean) {
  if (!pressed) return reducedMotion ? undefined : releaseTransition;
  return reducedMotion ? pressedStyles.fade : pressedStyles.scale;
}

export function StampCatalogFilters({ type, theme, themes, onTypeChange, onThemeChange, automatic = false, themeOnly = false, includeBadgeRelevant = false, bleed = 0 }: {
  type: StampTypeFilter; theme: string; themes: string[];
  onTypeChange: (type: StampTypeFilter) => void; onThemeChange: (theme: string) => void;
  automatic?: boolean; themeOnly?: boolean; includeBadgeRelevant?: boolean; bleed?: number;
}) {
  const colors = useTheme();
  const styles = useStyles();
  const reducedMotion = useReduceMotion();
  const surface = automatic ? colors.app.surface : colors.app.background;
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
    <StampFilterScroll surface={surface} bleed={bleed}>
      {(automatic ? ['auto', 'all', 'regular', 'special'] as const : ['all', 'regular', 'special'] as const).map(key => chip(key,
        { auto: 'Standard', all: 'Alle Arten', regular: 'Regulär (1–222)', special: 'Sonderstempel' }[key],
        type === key, () => onTypeChange(key)))}
    </StampFilterScroll></> : null}
    {themes.length > 0 || includeBadgeRelevant ? <StampFilterScroll surface={surface} bleed={bleed}>
      {chip('all-themes', 'Alle Themen', theme === '', () => onThemeChange(''))}
      {includeBadgeRelevant ? chip('badge-relevant', 'Abzeichenrelevant', theme === 'badge-relevant', () => onThemeChange('badge-relevant')) : null}
      {themes.map(key => chip(key, stampThemeLabels[key] || key, theme === key, () => onThemeChange(key)))}
    </StampFilterScroll> : null}
  </View>;
}

/** Width of the soft edge fade; wide enough that a chip under it reads as cut off even when a gap meets the edge. */
export const FILTER_EDGE_FADE = 40;

function transparentVersion(color: string, alpha: number) {
  const hex = /^#([0-9a-f]{6})$/i.exec(color)?.[1];
  if (!hex) return color;
  const [r, g, b] = [0, 2, 4].map(index => parseInt(hex.slice(index, index + 2), 16));
  return `rgba(${r},${g},${b},${alpha})`;
}

/** Horizontal padding of the chip row without bleed. */
const FILTER_ROW_PADDING = 2;

/**
 * Strength of each edge fade: grows over the first FADE px of chips hidden beyond an edge, so it never pops in
 * and is gone once the last chip is fully visible. `inset` is the empty padding at each end of the row, which
 * scrolling may reveal but which is no further filter.
 */
export function filterEdgeStrength({ offset, viewport, content, inset = 0 }: { offset: number; viewport: number; content: number; inset?: number }) {
  if (viewport <= 0) return { left: 0, right: 0 };
  // A shrunken row clamps the scroll position before the next scroll event reports it.
  const position = Math.min(offset, Math.max(0, content - viewport));
  const strength = (distance: number) => distance <= 1 ? 0 : Math.round(Math.min(1, distance / FILTER_EDGE_FADE) * 10) / 10;
  return { left: strength(position - inset), right: strength(content - inset - viewport - position) };
}

/**
 * Horizontal chip row. The row bleeds `bleed` px into the parent's padding so chips are clipped at the outer edge,
 * and a soft fade in the background colour appears only on the side that can still scroll.
 */
export function StampFilterScroll({ children, surface: givenSurface, bleed = 0 }: React.PropsWithChildren<{ surface?: string; bleed?: number }>) {
  const colors = useTheme();
  const styles = useStyles();
  const surface = givenSurface ?? colors.app.background;
  const fadeColors = [transparentVersion(surface, 0), transparentVersion(surface, 0.55), surface] as const;
  // With bleed the fade mostly covers the outer padding, so fully visible chip labels keep their contrast.
  const fadeWidth = bleed ? Math.min(FILTER_EDGE_FADE, bleed + 12) : FILTER_EDGE_FADE;
  const inset = bleed || FILTER_ROW_PADDING;
  const metrics = React.useRef({ offset: 0, viewport: 0, content: 0 });
  const [edges, setEdges] = useState({ left: 0, right: 0 });

  function updateEdges(values: Partial<typeof metrics.current>) {
    Object.assign(metrics.current, values);
    const next = filterEdgeStrength({ ...metrics.current, inset });
    setEdges((current) => current.left === next.left && current.right === next.right ? current : next);
  }

  return (
    <View style={bleed ? { marginHorizontal: -bleed } : undefined}>
      <ScrollView
        horizontal
        keyboardShouldPersistTaps="handled"
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={[styles.filterRow, bleed ? { paddingHorizontal: bleed } : null]}
        onLayout={({ nativeEvent }) => updateEdges({ viewport: nativeEvent.layout.width })}
        onContentSizeChange={(content) => updateEdges({ content })}
        onScroll={({ nativeEvent }) => updateEdges({ offset: nativeEvent.contentOffset.x })}
        scrollEventThrottle={16}>
        {children}
      </ScrollView>
      {edges.left > 0 ? <LinearGradient testID="filter-edge-left" pointerEvents="none" colors={fadeColors} locations={[0, 0.55, 1]}
        start={{ x: 1, y: 0 }} end={{ x: 0, y: 0 }} style={[styles.filterEdge, styles.filterEdgeLeft, { width: fadeWidth, opacity: edges.left }]} /> : null}
      {edges.right > 0 ? <LinearGradient testID="filter-edge-right" pointerEvents="none" colors={fadeColors} locations={[0, 0.55, 1]}
        start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={[styles.filterEdge, styles.filterEdgeRight, { width: fadeWidth, opacity: edges.right }]} /> : null}
    </View>
  );
}

const useStyles = themedStyles((colors) => ({
  filterEdge: {
    position: 'absolute',
    top: 0,
    bottom: 0,
  },
  filterEdgeLeft: { left: 0 },
  filterEdgeRight: { right: 0 },
  container: { gap: 8, marginVertical: 10 },
  filterRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 4, paddingHorizontal: FILTER_ROW_PADDING },
  caption: { color: colors.ink('#695479'), fontSize: 12 },
  chip: { minHeight: Design.touch, justifyContent: 'center', paddingHorizontal: 12, paddingVertical: 9, borderWidth: 1, borderColor: colors.line('rgba(76, 55, 105, 0.18)'), borderRadius: 999, backgroundColor: colors.fill('#faf8fd') },
  selected: { backgroundColor: colors.fill(SPECIAL_STAMP_COLOR), borderColor: colors.fill(SPECIAL_STAMP_COLOR) },
  label: { color: colors.ink('#4c3769'), fontSize: 13, lineHeight: 18, fontWeight: '600' }, selectedLabel: { color: colors.ink('#fff') },
}));
