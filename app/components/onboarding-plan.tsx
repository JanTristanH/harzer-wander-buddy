import { themedStyles, useTheme } from '@/hooks/use-theme';
import { IconSwap } from '@/components/ui/feedback';
import Feather from '@expo/vector-icons/Feather';
import { useRef, type ComponentRef } from 'react';
import { Platform, Pressable, Text, View } from 'react-native';

import { hikingStyleIds, hikingStyles, type HikingStyle, type HikingStyleSelection } from '@/lib/onboarding-plan';
import { webKeyDown } from '@/lib/web-key-down';

function planDetails(style: HikingStyle) {
  const { minutes, minStamps } = hikingStyles[style];
  return `Bis zu ${minutes / 60} Std. Wanderzeit · mind. ${minStamps} ${minStamps === 1 ? 'Stempelstelle' : 'Stempelstellen'}`;
}

const allChoices: readonly HikingStyleSelection[] = [...hikingStyleIds, 'none'];

export function HikingStyleChoices({ selected, inline, disabled, onSelect, allowNone = true }: {
  selected: HikingStyleSelection | null;
  inline: boolean;
  disabled: boolean;
  onSelect: (style: HikingStyleSelection) => void;
  /** The tour planner needs a time budget, so it hides "Ohne Vorgaben starten". */
  allowNone?: boolean;
}) {
  const colors = useTheme();
  const styles = useStyles();
  const choices = allowNone ? allChoices : hikingStyleIds;
  const optionRefs = useRef<Partial<Record<HikingStyleSelection, ComponentRef<typeof Pressable> | null>>>({});
  const keyboardProps = (index: number) => ({
    onKeyDown: webKeyDown((event) => {
      const key = event.key;
      let nextIndex: number;
      if (key === 'ArrowRight' || key === 'ArrowDown') nextIndex = (index + 1) % choices.length;
      else if (key === 'ArrowLeft' || key === 'ArrowUp') nextIndex = (index + choices.length - 1) % choices.length;
      else if (key === 'Home') nextIndex = 0;
      else if (key === 'End') nextIndex = choices.length - 1;
      else return;
      event.preventDefault();
      const next = choices[nextIndex];
      onSelect(next);
      optionRefs.current[next]?.focus();
    }),
  });
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel="Dein Wandertyp" style={styles.choices}>
      {choices.map((id, index) => {
        const { title, description, icon } = id === 'none'
          ? { title: 'Ohne Vorgaben starten', description: 'Stempelstellen selbst entdecken', icon: 'map' as const }
          : hikingStyles[id];
        const checked = id === selected;
        const showDetails = checked && inline;

        return (
          <View key={id} style={[styles.choice, checked && styles.selected]}>
            <Pressable
              aria-checked={checked}
              aria-describedby={showDetails ? `onboarding-preset-${id}` : undefined}
              ref={(element) => { optionRefs.current[id] = element; }}
              {...(Platform.OS === 'web' ? keyboardProps(index) : {})}
              tabIndex={Platform.OS === 'web' ? (disabled || id !== (selected ?? choices[0]) ? -1 : 0) : undefined}
              accessibilityRole="radio"
              accessibilityLabel={`${title}, ${description}`}
              accessibilityState={{ checked, disabled }}
              disabled={disabled}
              onPress={() => onSelect(id)}
              style={({ pressed }) => [styles.choiceButton, id === 'none' && styles.skipButton, pressed && styles.pressed]}>
              <View style={styles.icon}><Feather name={icon} size={19} color={colors.ink('#315b43')} /></View>
              <View style={styles.body}>
                <Text style={styles.title}>{title}</Text>
                {id === 'none' ? null : <Text style={styles.description}>{description}</Text>}
              </View>
              <IconSwap name={checked ? 'check-circle' : 'circle'} size={20} color={colors.ink('#41664a')} />
            </Pressable>
            {showDetails ? (
              <Text nativeID={`onboarding-preset-${id}`} aria-live="polite" accessibilityLiveRegion="polite" style={styles.inlineDetails}>
                {id === 'none' ? 'Du startest in der Stempelliste.' : planDetails(id)}
              </Text>
            ) : null}
          </View>
        );
      })}
    </View>
  );
}

const useStyles = themedStyles((colors) => ({
  choices: { gap: 8 },
  choice: { backgroundColor: colors.fill('#fffef9'), borderColor: colors.line('#d6dec9'), borderWidth: 1, borderRadius: 17 },
  selected: { backgroundColor: colors.fill('#e8efdf'), borderColor: colors.line('#41664a') },
  choiceButton: {
    minHeight: 62, paddingHorizontal: 12, paddingVertical: 9, flexDirection: 'row', alignItems: 'center', gap: 11,
  },
  skipButton: { minHeight: 48, paddingVertical: 5 },
  pressed: { opacity: 0.7 },
  icon: {
    width: 37, height: 37, borderRadius: 12, backgroundColor: colors.fill('#dee8d6'),
    justifyContent: 'center', alignItems: 'center',
  },
  body: { flex: 1, gap: 3 },
  title: { color: colors.ink('#233d30'), fontSize: 15, fontWeight: '700' },
  description: { color: colors.ink('#4d604f'), fontSize: 13, lineHeight: 18 },
  inlineDetails: {
    color: colors.ink('#294d3b'), fontSize: 13, fontWeight: '600', lineHeight: 18,
    marginHorizontal: 12, paddingTop: 7, paddingBottom: 9, borderTopWidth: 1, borderColor: colors.line('#c4d3b9'),
  },
}));
