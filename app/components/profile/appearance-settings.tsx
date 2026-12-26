import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { themedStyles } from '@/hooks/use-theme';
import { setAppearancePreference, useAppearancePreference, type AppearanceChoice } from '@/lib/appearance-preference';

const OPTIONS: { key: AppearanceChoice; label: string }[] = [
  { key: 'system', label: 'System' },
  { key: 'light', label: 'Hell' },
  { key: 'dark', label: 'Dunkel' },
];

export function AppearanceSettings() {
  const styles = useStyles();
  const stored = useAppearancePreference();
  const current = stored === 'unset' ? 'light' : stored;
  const [failed, setFailed] = useState(false);

  async function choose(choice: AppearanceChoice) {
    setFailed(false);
    try {
      await setAppearancePreference(choice);
    } catch {
      setFailed(true);
    }
  }

  return (
    <View style={styles.container}>
      <View accessibilityLabel="Design" accessibilityRole="radiogroup" style={styles.options}>
        {OPTIONS.map(({ key, label }) => (
          <Pressable
            key={key}
            accessibilityLabel={label}
            accessibilityRole="radio"
            accessibilityState={{ checked: current === key }}
            aria-checked={current === key}
            onPress={() => void choose(key)}
            style={({ pressed }) => [styles.option, current === key && styles.selected, pressed && styles.pressed]}>
            <Text style={[styles.label, current === key && styles.selectedLabel]}>{current === key ? '✓ ' : ''}{label}</Text>
          </Pressable>
        ))}
      </View>
      <Text style={styles.hint}>„System“ folgt der Einstellung deines Geräts.</Text>
      {failed ? <Text accessibilityRole="alert" style={styles.error}>Das Design konnte nicht gespeichert werden. Bitte versuche es erneut.</Text> : null}
    </View>
  );
}

const useStyles = themedStyles((colors) => ({
  container: { gap: 8 },
  options: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  option: {
    minHeight: 48, justifyContent: 'center', borderRadius: 24, borderWidth: 2, borderColor: colors.line('#d7cfbb'),
    backgroundColor: colors.fill('#f2ebde'), paddingHorizontal: 14, paddingVertical: 9,
  },
  selected: { backgroundColor: colors.fill('#e6eee4'), borderColor: colors.line('#2e6b4b') },
  pressed: { opacity: 0.82 },
  label: { color: colors.ink('#3d4a3d'), fontSize: 13, fontWeight: '700' },
  selectedLabel: { color: colors.ink('#20291f') },
  hint: { color: colors.buddy.hint, fontSize: 13, lineHeight: 18 },
  error: { color: colors.buddy.error, fontSize: 13, lineHeight: 18 },
}));
