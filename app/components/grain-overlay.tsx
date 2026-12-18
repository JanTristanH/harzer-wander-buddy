import { Image, StyleSheet, View } from 'react-native';

const grainTexture = require('@/assets/images/texture/grain.png');

/**
 * Fine paper grain over a gradient surface. Purely decorative: it ignores touches,
 * stays out of the accessibility tree and is clipped to the given corner radius so the
 * parent can keep its shadow (no `overflow: hidden` needed there).
 */
export function GrainOverlay({ borderRadius = 0 }: { borderRadius?: number }) {
  return (
    <View pointerEvents="none" style={[styles.clip, { borderRadius }]}>
      <Image accessible={false} resizeMode="repeat" source={grainTexture} style={styles.grain} />
    </View>
  );
}

const styles = StyleSheet.create({
  clip: { ...StyleSheet.absoluteFillObject, overflow: 'hidden' },
  grain: { height: '100%', width: '100%' },
});
