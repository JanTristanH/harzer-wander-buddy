import React, { useRef, useState } from 'react';
import { Feather } from '@expo/vector-icons';
import { BuddyColors, Design } from '@/constants/theme';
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
    <StampFilterScroll>
      {(automatic ? ['auto', 'all', 'regular', 'special'] as const : ['all', 'regular', 'special'] as const).map(key => chip(key,
        { auto: 'Standard', all: 'Alle Arten', regular: 'Regulär (1–222)', special: 'Sonderstempel' }[key],
        type === key, () => onTypeChange(key)))}
    </StampFilterScroll></> : null}
    {themes.length > 0 || includeBadgeRelevant ? <StampFilterScroll>
      {chip('all-themes', 'Alle Themen', theme === '', () => onThemeChange(''))}
      {includeBadgeRelevant ? chip('badge-relevant', 'Abzeichenrelevant', theme === 'badge-relevant', () => onThemeChange('badge-relevant')) : null}
      {themes.map(key => chip(key, stampThemeLabels[key] || key, theme === key, () => onThemeChange(key)))}
    </StampFilterScroll> : null}
  </View>;
}

const scrollTolerance = 1;

export function StampFilterScroll({ children }: React.PropsWithChildren) {
  const scrollView = useRef<ScrollView>(null);
  const metrics = useRef({ offset: 0, viewport: 0, content: 0, available: 0 });
  const [edges, setEdges] = useState({ overflow: false, left: false, right: false });

  function updateEdges(values: Partial<typeof metrics.current>) {
    Object.assign(metrics.current, values);
    const { viewport, content, available } = metrics.current;
    const maxOffset = Math.max(0, content - viewport);
    const offset = Math.max(0, Math.min(metrics.current.offset, maxOffset));
    metrics.current.offset = offset;
    // Measure against the full row so the buttons cannot cause their own overflow.
    const overflow = available > 0 && content - available > scrollTolerance;
    const left = offset > scrollTolerance;
    const right = viewport > 0 && maxOffset - offset > scrollTolerance;
    setEdges((current) => current.overflow === overflow && current.left === left && current.right === right
      ? current : { overflow, left, right });
  }

  function scrollButton(direction: 'left' | 'right') {
    const enabled = edges[direction];
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={direction === 'left' ? 'Filter nach links scrollen' : 'Filter nach rechts scrollen'}
        accessibilityState={{ disabled: !enabled }}
        disabled={!enabled}
        onPress={() => {
          if (!scrollView.current) return;
          const { offset, viewport, content } = metrics.current;
          const edge = direction === 'left' ? 0 : content - viewport;
          const remaining = edge - offset;
          const x = Math.abs(remaining) <= viewport ? edge : offset + Math.sign(remaining) * viewport * 0.75;
          scrollView.current.scrollTo({ x, animated: false });
          updateEdges({ offset: x });
        }}
        style={styles.scrollButton}>
        <View importantForAccessibility="no-hide-descendants" aria-hidden style={[styles.scrollIcon, !enabled && styles.scrollIconDisabled]}>
          <Feather name={`chevron-${direction}`} color={BuddyColors.icon} size={20} />
        </View>
      </Pressable>
    );
  }

  return (
    <View style={styles.scrollRow} onLayout={({ nativeEvent }) => updateEdges({ available: nativeEvent.layout.width })}>
      {edges.overflow ? scrollButton('left') : null}
      <ScrollView
        ref={scrollView}
        horizontal
        keyboardShouldPersistTaps="handled"
        showsHorizontalScrollIndicator={false}
        style={styles.scrollViewport}
        contentContainerStyle={styles.filterRow}
        onLayout={({ nativeEvent }) => updateEdges({ viewport: nativeEvent.layout.width })}
        onContentSizeChange={(content) => updateEdges({ content })}
        onScroll={({ nativeEvent }) => updateEdges({ offset: nativeEvent.contentOffset.x })}
        scrollEventThrottle={32}>
        {children}
      </ScrollView>
      {edges.overflow ? scrollButton('right') : null}
    </View>
  );
}

const styles = StyleSheet.create({
  scrollRow: { flexDirection: 'row', alignItems: 'center', minWidth: 0 },
  scrollViewport: { flex: 1, minWidth: 0 },
  scrollButton: { width: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  scrollIcon: {
    width: 32, height: 32, borderRadius: 16,
    alignItems: 'center', justifyContent: 'center', backgroundColor: BuddyColors.backSurface,
  },
  scrollIconDisabled: { opacity: 0.4 },
  container: { gap: 8, marginVertical: 10 },
  filterRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 4, paddingHorizontal: 2 },
  caption: { color: '#695479', fontSize: 12 },
  pressed: { opacity: 0.85 },
  pressedScale: { opacity: 0.85, transform: [{ scale: 0.97 }] },
  chip: { minHeight: Design.touch, justifyContent: 'center', paddingHorizontal: 12, paddingVertical: 9, borderWidth: 1, borderColor: 'rgba(76,55,105,0.18)', borderRadius: 999, backgroundColor: '#faf8fd' },
  selected: { backgroundColor: SPECIAL_STAMP_COLOR, borderColor: SPECIAL_STAMP_COLOR },
  label: { color: '#4c3769', fontSize: 13, lineHeight: 18, fontWeight: '600' }, selectedLabel: { color: '#fff' },
});
