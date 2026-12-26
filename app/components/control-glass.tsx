import { GlassView, isGlassEffectAPIAvailable, isLiquidGlassAvailable } from 'expo-glass-effect';
import { createContext, useContext, useEffect, useState, type PropsWithChildren } from 'react';
import { AccessibilityInfo, StyleSheet } from 'react-native';

import { useTheme } from '@/hooks/use-theme';

const GlassContext = createContext(false);

export function ControlGlassProvider({ children }: PropsWithChildren) {
  const [enabled, setEnabled] = useState(false);

  useEffect(() => {
    if (!isGlassEffectAPIAvailable() || !isLiquidGlassAvailable()) return;

    let pending = true;
    const subscription = AccessibilityInfo.addEventListener('reduceTransparencyChanged', (reduced) => {
      pending = false;
      setEnabled(!reduced);
    });
    void AccessibilityInfo.isReduceTransparencyEnabled().then((reduced) => {
      if (pending) setEnabled(!reduced);
    }).catch(() => { /* Keep solid surfaces when the setting is unavailable. */ });
    return () => {
      pending = false;
      subscription.remove();
    };
  }, []);

  return <GlassContext.Provider value={enabled}>{children}</GlassContext.Provider>;
}

// Keep the original touch targets, shadows and layout. Only replace their solid fill.
export function useControlGlass() {
  const enabled = useContext(GlassContext);
  const { scheme, app } = useTheme();
  return {
    enabled,
    style: enabled && styles.transparent,
    background: (borderRadius: number) => enabled ? (
      <GlassView
        pointerEvents="none"
        colorScheme={scheme}
        tintColor={app.surface + '55'}
        style={[StyleSheet.absoluteFill, { borderRadius }]}
      />
    ) : null,
  };
}

const styles = StyleSheet.create({ transparent: { backgroundColor: 'transparent' } });
