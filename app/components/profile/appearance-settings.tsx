import Feather from '@expo/vector-icons/Feather';
import { useRef, useState, type ComponentRef } from 'react';
import { Platform, Pressable, Text, useWindowDimensions, View } from 'react-native';

import { ThemeSwitch } from '@/components/ui/theme-switch';
import { OnImage, Themes, type ColorScheme } from '@/constants/theme';
import { themedStyles, useTheme } from '@/hooks/use-theme';
import { setAppearancePreference, useAppearancePreference, type AppearanceChoice } from '@/lib/appearance-preference';
import { setSkipsLaunchAnimation, useSkipsLaunchAnimation } from '@/lib/launch-animation-preference';
import { webKeyDown } from '@/lib/web-key-down';

const OPTIONS: { key: AppearanceChoice; label: string }[] = [
  { key: 'system', label: 'System' },
  { key: 'light', label: 'Hell' },
  { key: 'dark', label: 'Dunkel' },
];

/** The onboarding has no room for the note that explains "System". */
const TILES: { key: AppearanceChoice; label: string; previews: ColorScheme[] }[] = [
  { key: 'light', label: 'Hell', previews: ['light'] },
  { key: 'dark', label: 'Dunkel', previews: ['dark'] },
  { key: 'system', label: 'Wie das Gerät', previews: ['light', 'dark'] },
];
/** From this text size on, three tiles side by side would break words apart. */
const STACKED_FONT_SCALE = 1.4;

function useAppearanceChoice() {
  const styles = useStyles();
  const current = useAppearancePreference();
  const [failed, setFailed] = useState(false);

  async function choose(choice: AppearanceChoice) {
    setFailed(false);
    try {
      await setAppearancePreference(choice);
    } catch {
      setFailed(true);
    }
  }

  const error = failed
    ? <Text accessibilityRole="alert" style={styles.error}>Das Design konnte nicht gespeichert werden. Bitte versuche es erneut.</Text>
    : null;
  return { current, choose, error };
}

export function AppearanceSettings() {
  const styles = useStyles();
  const { current, choose, error } = useAppearanceChoice();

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
      {error}
      <LaunchAnimationSetting />
    </View>
  );
}

function LaunchAnimationSetting() {
  const styles = useStyles();
  const { buddy } = useTheme();
  const skips = useSkipsLaunchAnimation();
  const [failed, setFailed] = useState(false);

  async function change(next: boolean) {
    setFailed(false);
    try {
      await setSkipsLaunchAnimation(next);
    } catch {
      setFailed(true);
    }
  }

  return (
    <>
      <View style={styles.switchRow}>
        <View style={styles.switchText}>
          <Text style={styles.switchLabel}>Startanimation überspringen</Text>
          <Text style={styles.hint}>Du bist schneller in der App. Gilt nur auf diesem Gerät.</Text>
        </View>
        <ThemeSwitch
          accessibilityLabel="Startanimation überspringen"
          onValueChange={(next) => void change(next)}
          value={skips}
          thumbColor={OnImage}
          trackColor={{ false: buddy.inputBorderStrong, true: buddy.primary }}
          // react-native-web has its own thumb color while on.
          {...(Platform.OS === 'web' ? { activeThumbColor: OnImage } : null)}
        />
      </View>
      {failed
        ? <Text accessibilityRole="alert" style={styles.error}>Die Einstellung konnte nicht gespeichert werden. Bitte versuche es erneut.</Text>
        : null}
    </>
  );
}

/** A tiny page in the colors of one design: title, text and main action. */
function PagePreview({ scheme }: { scheme: ColorScheme }) {
  const styles = useStyles();
  const { buddy } = Themes[scheme];
  return (
    <View style={[styles.page, { backgroundColor: buddy.gradient[0] }]}>
      <View style={[styles.pageTitle, { backgroundColor: buddy.titleText }]} />
      <View style={[styles.pageText, { backgroundColor: buddy.body }]} />
      <View style={[styles.pageAction, { backgroundColor: buddy.primary }]} />
    </View>
  );
}

/** The same choice with previews, for the onboarding. */
export function AppearanceTiles() {
  const styles = useStyles();
  const { buddy } = useTheme();
  const { current, choose, error } = useAppearanceChoice();
  const stacked = useWindowDimensions().fontScale >= STACKED_FONT_SCALE;
  const tileRefs = useRef<(ComponentRef<typeof Pressable> | null)[]>([]);
  // Like native radio buttons: one tab stop, arrows move the choice, space selects.
  const keyboardProps = (index: number) => ({
    tabIndex: TILES[index].key === current ? 0 as const : -1 as const,
    onKeyDown: webKeyDown((event) => {
      const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1, ' ': 0 }[event.key];
      if (step === undefined) return;
      event.preventDefault();
      const next = (index + step + TILES.length) % TILES.length;
      void choose(TILES[next].key);
      tileRefs.current[next]?.focus();
    }),
  });

  return (
    <View style={styles.container}>
      <Text style={styles.question}>Wie soll die App aussehen?</Text>
      <View accessibilityLabel="Wie soll die App aussehen?" accessibilityRole="radiogroup" style={[styles.tiles, stacked && styles.stackedTiles]}>
        {TILES.map(({ key, label, previews }, index) => {
          const selected = current === key;
          return (
            <Pressable
              key={key}
              ref={(element) => { tileRefs.current[index] = element; }}
              {...(Platform.OS === 'web' ? keyboardProps(index) : {})}
              accessibilityLabel={label}
              accessibilityRole="radio"
              accessibilityState={{ checked: selected }}
              aria-checked={selected}
              onPress={() => void choose(key)}
              style={({ pressed }) => [styles.tile, stacked && styles.stackedTile, selected && styles.selectedTile, pressed && styles.pressed]}>
              <View style={styles.preview}>
                {previews.map((scheme) => <PagePreview key={scheme} scheme={scheme} />)}
              </View>
              <Text style={[styles.tileLabel, stacked && styles.stackedLabel, selected && styles.selectedTileLabel]}>{label}</Text>
              {selected ? <View style={styles.check}><Feather name="check" size={12} color={buddy.onPrimary} /></View> : null}
            </Pressable>
          );
        })}
      </View>
      <Text style={styles.tilesHint}>Das kannst du jederzeit im Profil ändern.</Text>
      {error}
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
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48, marginTop: 8 },
  switchText: { flex: 1, gap: 2 },
  switchLabel: { color: colors.ink('#3d4a3d'), fontSize: 13, lineHeight: 18, fontWeight: '700' },
  question: { color: colors.buddy.label, fontSize: 13, lineHeight: 18, fontWeight: '600', textAlign: 'center' },
  tiles: { flexDirection: 'row', gap: 8 },
  stackedTiles: { flexDirection: 'column' },
  tile: {
    flexGrow: 1, flexShrink: 1, flexBasis: 0, minHeight: 48, alignItems: 'center', gap: 6, borderRadius: 18, borderWidth: 2,
    borderColor: colors.buddy.border, backgroundColor: colors.buddy.tile, paddingHorizontal: 4, paddingVertical: 8,
  },
  stackedTile: { flexGrow: 0, flexBasis: 'auto', flexDirection: 'row', gap: 14, paddingHorizontal: 14 },
  selectedTile: { backgroundColor: colors.buddy.selected, borderColor: colors.buddy.accent },
  tileLabel: { color: colors.buddy.body, fontSize: 13, lineHeight: 18, textAlign: 'center' },
  stackedLabel: { flex: 1, textAlign: 'left' },
  selectedTileLabel: { color: colors.buddy.icon, fontWeight: '700' },
  tilesHint: { color: colors.buddy.hint, fontSize: 12, lineHeight: 18, textAlign: 'center' },
  check: {
    position: 'absolute', top: -7, right: -5, width: 20, height: 20, borderRadius: 10,
    alignItems: 'center', justifyContent: 'center', backgroundColor: colors.buddy.accent,
  },
  preview: {
    width: 48, height: 32, flexDirection: 'row', overflow: 'hidden', borderRadius: 7, borderWidth: 1, borderColor: colors.buddy.inputBorderStrong,
  },
  page: { flex: 1, justifyContent: 'center', gap: 3, paddingHorizontal: 5 },
  pageTitle: { height: 4, width: '70%', borderRadius: 2 },
  pageText: { height: 2, borderRadius: 1 },
  pageAction: { height: 6, borderRadius: 3 },
}));
