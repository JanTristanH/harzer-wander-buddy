import { GlassView } from 'expo-glass-effect';
import React from 'react';
import { Platform, StyleSheet, View, type ViewStyle } from 'react-native';

import { useControlGlass } from '@/components/control-glass';
import type { Theme } from '@/constants/theme';
import { themedStyles, useTheme } from '@/hooks/use-theme';

/**
 * Dims and, where the platform does it smoothly, softly blurs everything behind a dialog. First child
 * of the modal's root view; ignores touches, so closing by tapping outside stays with the dialog.
 * `popover` keeps the page readable, for menus and filters whose effect shows behind them.
 */
export function DialogBackdrop({ popover = false }: { popover?: boolean }) {
  const { scheme } = useTheme();
  const styles = useStyles();
  // Off without Liquid Glass and with Reduce Transparency. Android has no blur that stays smooth over maps and lists.
  const glass = useControlGlass().enabled && !popover;
  // The static web export renders without a window.
  const webBlur = Platform.OS === 'web' && !popover && typeof window !== 'undefined'
    && !window.matchMedia?.('(prefers-reduced-transparency: reduce)')?.matches;
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      {glass ? <GlassView colorScheme={scheme} style={StyleSheet.absoluteFill} /> : null}
      <View style={[StyleSheet.absoluteFill, popover ? styles.popover : styles.dialog, webBlur && blur]} />
    </View>
  );
}

/** Surface of a dialog. The dark design adds a lighter fill and a fine edge; `light` keeps a dialog's own light fill. */
export function dialogSurface({ scheme, buddy }: Pick<Theme, 'scheme' | 'buddy'>, light: string = buddy.dialog): ViewStyle {
  return scheme === 'dark'
    ? { backgroundColor: buddy.dialog, borderWidth: 1, borderColor: buddy.dialogBorder }
    : { backgroundColor: light };
}

const blur = { backdropFilter: 'blur(4px)' } as ViewStyle;

const useStyles = themedStyles(({ buddy }) => ({
  dialog: { backgroundColor: buddy.backdrop },
  popover: { backgroundColor: buddy.popoverBackdrop },
}));
