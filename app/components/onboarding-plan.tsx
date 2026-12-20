import Feather from '@expo/vector-icons/Feather';
import { useRef, type ComponentRef } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';

import { hikingStyleIds, hikingStyles, type HikingStyle, type HikingStyleSelection } from '@/lib/onboarding-plan';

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
  const choices = allowNone ? allChoices : hikingStyleIds;
  const optionRefs = useRef<Partial<Record<HikingStyleSelection, ComponentRef<typeof Pressable> | null>>>({});
  const keyboardProps = (index: number) => ({
    onKeyDown: (event: KeyboardEvent) => {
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
    },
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
              <View style={styles.icon}><Feather name={icon} size={19} color="#315B43" /></View>
              <View style={styles.body}>
                <Text style={styles.title}>{title}</Text>
                {id === 'none' ? null : <Text style={styles.description}>{description}</Text>}
              </View>
              <Feather name={checked ? 'check-circle' : 'circle'} size={20} color="#41664A" />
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

export function OnboardingPlanPreview({ style }: { style: HikingStyle | null }) {
  return (
    <View style={styles.preview}>
      <View style={styles.icon}>
        <Feather name={style ? hikingStyles[style].icon : 'map'} size={22} color="#315B43" />
      </View>
      <View style={styles.body}>
        <Text style={styles.title}>{style ? hikingStyles[style].title : 'Stempelstellen entdecken'}</Text>
        <Text style={styles.description}>
          {style ? planDetails(style) : 'Entdecke die Stempelstellen im Harz und such dir ein Ziel aus.'}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  choices: { gap: 8 },
  choice: { backgroundColor: '#FFFEF9', borderColor: '#D6DEC9', borderWidth: 1, borderRadius: 17 },
  selected: { backgroundColor: '#E8EFDF', borderColor: '#41664A' },
  choiceButton: {
    minHeight: 62, paddingHorizontal: 12, paddingVertical: 9, flexDirection: 'row', alignItems: 'center', gap: 11,
  },
  skipButton: { minHeight: 48, paddingVertical: 5 },
  pressed: { opacity: 0.7 },
  icon: {
    width: 37, height: 37, borderRadius: 12, backgroundColor: '#DEE8D6',
    justifyContent: 'center', alignItems: 'center',
  },
  body: { flex: 1, gap: 3 },
  title: { color: '#233D30', fontSize: 15, fontWeight: '700' },
  description: { color: '#4D604F', fontSize: 13, lineHeight: 18 },
  inlineDetails: {
    color: '#294D3B', fontSize: 13, fontWeight: '600', lineHeight: 18,
    marginHorizontal: 12, paddingTop: 7, paddingBottom: 9, borderTopWidth: 1, borderColor: '#C4D3B9',
  },
  preview: {
    flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: '#FFFEF9', borderRadius: 19,
    borderWidth: 1, borderColor: '#D6DEC9', padding: 14,
  },
});
