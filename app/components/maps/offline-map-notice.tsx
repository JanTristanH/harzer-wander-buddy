import Feather from '@expo/vector-icons/Feather';
import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

/** Explains an empty map in its middle. Closing it lasts until the reason goes away. */
export function OfflineMapNotice({ children }: { children: string }) {
  const [hidden, setHidden] = useState(false);
  if (hidden) return null;
  return (
    <View pointerEvents="box-none" style={styles.wrap}>
      <View accessibilityLiveRegion="polite" style={styles.notice} testID="offline-map-notice">
        <Text style={styles.text}>{children}</Text>
        <Pressable accessibilityLabel="Hinweis schließen" accessibilityRole="button" hitSlop={12} onPress={() => setHidden(true)}>
          <Feather color="#4d5d4d" name="x" size={18} />
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center', paddingLeft: 20, paddingRight: 84 },
  notice: { flexDirection: 'row', gap: 12, maxWidth: 340, padding: 16, borderRadius: 18, backgroundColor: '#faf9f4' },
  text: { flexShrink: 1, color: '#1e2a1e', fontSize: 14, lineHeight: 20 },
});
