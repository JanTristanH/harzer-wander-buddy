import Feather from '@expo/vector-icons/Feather';
import React, { useState } from 'react';
import { Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';

import { DialogBackdrop, dialogSurface } from '@/components/ui/dialog-backdrop';
import { Design } from '@/constants/theme';
import { themedStyles, useTheme } from '@/hooks/use-theme';
import { useCanMapBeDark } from '@/hooks/use-map-scheme';
import { checkableKeyboardProps } from '@/lib/checkable-keyboard';
import { useSteadyConnectivity } from '@/lib/connectivity';
import { setMapSchemePreference, useMapSchemePreference } from '@/lib/map-scheme-preference';
import { MAP_STYLE_OPTIONS, setMapStylePreference, useMapStylePreference } from '@/lib/map-style-preferences';
import { nativeMapViews, setMapViewPreference, shownMapView, useMapViewPreference, type MapViewChoice } from '@/lib/map-view-preference';
import { useOfflineMaps } from '@/lib/offline-map-store';

type Option = {
  key: string;
  label: string;
  description: string;
  icon: React.ComponentProps<typeof Feather>['name'];
  checked: boolean;
  disabled?: boolean;
  /** Stores the choice. Without it the row leads to the downloads instead. */
  choose?: () => Promise<void>;
};

const NATIVE_OPTIONS: Record<MapViewChoice, Pick<Option, 'label' | 'description' | 'icon'>> = {
  standard: { label: 'Standard', description: 'Straßen, Orte und Wege', icon: 'map' },
  satellite: { label: 'Satellit', description: 'Luftbilder mit Orts- und Straßennamen', icon: 'globe' },
  terrain: { label: 'Gelände', description: 'Berge und Täler mit Höhenlinien', icon: 'triangle' },
  offline: { label: 'Offline-Karte', description: 'Deine gespeicherte Karte, braucht kein Internet', icon: 'download-cloud' },
};

type PickerProps = {
  areaStyle: StyleProp<ViewStyle>;
  visible: boolean;
  onClose: () => void;
  onOpenOfflineMaps: () => void;
};

/** Lets the user switch the map. Every platform lists only what it can draw. */
export function MapViewPicker({ visible, ...props }: PickerProps) {
  return (
    <Modal accessibilityLabel="Kartenansicht" animationType="fade" onRequestClose={props.onClose} transparent visible={visible}>
      {visible ? Platform.OS === 'web' ? <WebOptions {...props} /> : <NativeOptions {...props} /> : null}
    </Modal>
  );
}

function WebOptions(props: Omit<PickerProps, 'visible'>) {
  const style = useMapStylePreference();
  return <OptionList {...props} hint="Satellit und Offline-Karten gibt es in den Apps für Android und iPhone."
    options={MAP_STYLE_OPTIONS.map(({ key, label, description }) => ({
      key, label, description, icon: 'map', checked: style === key, choose: () => setMapStylePreference(key),
    }))} />;
}

function NativeOptions(props: Omit<PickerProps, 'visible'>) {
  const choice = useMapViewPreference();
  const { packs, download } = useOfflineMaps();
  const { confirmedOffline: noNetwork } = useSteadyConnectivity();
  const hasPacks = packs.length > 0;
  const shown = shownMapView(choice, { noNetwork, hasPacks });

  const options = nativeMapViews().map((key): Option => {
    const option: Option = { key, ...NATIVE_OPTIONS[key], checked: shown === key, choose: () => setMapViewPreference(key) };
    if (key === 'offline') {
      if (!hasPacks) {
        return { ...option, choose: undefined, description: download
          ? 'Wird gerade heruntergeladen. Tippe, um den Fortschritt zu sehen.'
          : noNetwork
            ? 'Noch keine Karte gespeichert. Der Download braucht Internet.'
            : 'Noch keine Karte gespeichert. Tippe, um eine herunterzuladen.' };
      }
      return noNetwork && choice !== 'offline' ? { ...option,
        description: `Springt ohne Internet ein. Danach siehst du wieder „${NATIVE_OPTIONS[choice].label}“. Tippe, um die Offline-Karte immer zu behalten.` } : option;
    }
    if (!noNetwork) return option;
    if (key === 'satellite') return { ...option, disabled: true, description: 'Braucht Internet. Satellitenbilder lassen sich nicht herunterladen.' };
    // Without a saved map, Google and Apple may still show recently viewed parts of the standard map.
    return key === 'standard' && !hasPacks ? option : { ...option, disabled: true, description: 'Braucht Internet.' };
  });

  return <OptionList {...props} options={options} manageOffline={hasPacks} shown={shown} />;
}

function OptionList({ areaStyle, onClose, onOpenOfflineMaps, options, hint, manageOffline, shown }: Omit<PickerProps, 'visible'> & {
  options: Option[];
  /** Map of the native apps that is on screen. */
  shown?: MapViewChoice;
  hint?: string;
  manageOffline?: boolean;
}) {
  const colors = useTheme();
  const styles = useStyles();
  const isMapDark = useMapSchemePreference() === 'auto';
  const canMapBeDark = useCanMapBeDark(shown);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);

  function openOfflineMaps() {
    onClose();
    onOpenOfflineMaps();
  }

  function select({ choose, disabled }: Option) {
    if (disabled || saving) return;
    if (!choose) { openOfflineMaps(); return; }
    void save(choose);
  }

  const toggleScheme = () => { if (!saving) void save(() => setMapSchemePreference(isMapDark ? 'light' : 'auto')); };

  async function save(choose: () => Promise<void>) {
    setSaving(true);
    setFailed(false);
    try {
      await choose();
      onClose();
    } catch {
      setFailed(true);
      setSaving(false);
    }
  }

  return (
    <View style={styles.backdrop}>
      <DialogBackdrop popover />
      <Pressable accessibilityLabel="Schließen" accessibilityRole="button" onPress={onClose} style={StyleSheet.absoluteFill} />
      <View pointerEvents="box-none" style={[styles.area, areaStyle]}>
        <View style={styles.popover} testID="map-view-picker">
          <View style={styles.header}>
            <Text accessibilityRole="header" style={styles.title}>Kartenansicht</Text>
            <Pressable accessibilityLabel="Kartenansicht schließen" accessibilityRole="button" onPress={onClose}
              style={({ pressed }) => [styles.close, pressed && styles.pressed]}>
              <Feather color={colors.app.text} name="x" size={20} />
            </Pressable>
          </View>
          <ScrollView style={styles.body} contentContainerStyle={styles.bodyContent}>
            <View accessibilityLabel="Kartenansicht" accessibilityRole="radiogroup" style={styles.bodyContent}>
              {options.map((option) => (
                <Pressable
                  key={option.key}
                  accessibilityLabel={`${option.label}. ${option.description}`}
                  accessibilityRole={option.choose ? 'radio' : 'button'}
                  accessibilityState={{ ...(option.choose && { checked: option.checked }), disabled: option.disabled ?? false }}
                  aria-checked={option.choose ? option.checked : undefined}
                  disabled={option.disabled}
                  {...checkableKeyboardProps(() => select(option))}
                  onPress={() => select(option)}
                  style={({ pressed }) => [styles.option, option.checked && styles.optionChecked, pressed && styles.pressed]}
                  testID={`map-view-${option.key}`}>
                  <Feather color={option.disabled ? colors.buddy.hint : colors.buddy.accent} name={option.icon} size={20} />
                  <View style={styles.copy}>
                    <Text style={[styles.label, option.disabled && styles.labelDisabled]}>{option.label}</Text>
                    <Text style={styles.description}>{option.description}</Text>
                  </View>
                  {option.checked ? (
                    <View style={styles.check}><Feather color={colors.ink('#ffffff')} name="check" size={13} /></View>
                  ) : option.choose ? null : <Feather color={colors.buddy.accent} name="chevron-right" size={18} />}
                </Pressable>
              ))}
            </View>
            {colors.scheme === 'dark' && canMapBeDark ? (
              <Pressable
                accessibilityLabel="Dunkle Karte. Ausgeschaltet bleibt sie hell und ist in der Sonne besser lesbar."
                accessibilityRole="switch"
                accessibilityState={{ checked: isMapDark }}
                aria-checked={isMapDark}
                {...checkableKeyboardProps(toggleScheme)}
                onPress={toggleScheme}
                style={({ pressed }) => [styles.option, pressed && styles.pressed]}
                testID="map-scheme">
                <Feather color={colors.buddy.accent} name="moon" size={20} />
                <View style={styles.copy}>
                  <Text style={styles.label}>Dunkle Karte</Text>
                  <Text style={styles.description}>Ausgeschaltet bleibt sie hell und ist in der Sonne besser lesbar.</Text>
                </View>
                <View style={[styles.switchTrack, isMapDark && styles.switchTrackOn]}>
                  <View style={[styles.switchThumb, isMapDark && styles.switchThumbOn]} />
                </View>
              </Pressable>
            ) : null}
            {failed ? <Text accessibilityRole="alert" style={styles.error}>Die Auswahl konnte nicht gespeichert werden. Bitte erneut versuchen.</Text> : null}
            {hint ? <Text style={styles.description}>{hint}</Text> : null}
            {manageOffline ? (
              <Pressable accessibilityRole="button" onPress={openOfflineMaps} style={({ pressed }) => [styles.manage, pressed && styles.pressed]}>
                <Text style={styles.manageLabel}>Offline-Karten verwalten</Text>
              </Pressable>
            ) : null}
          </ScrollView>
        </View>
      </View>
    </View>
  );
}

const useStyles = themedStyles((colors) => ({
  backdrop: { flex: 1 },
  area: { position: 'absolute' },
  popover: {
    maxHeight: '100%', padding: 16, gap: 8, borderRadius: 22, ...dialogSurface(colors),
    shadowColor: '#141e14', shadowOffset: { width: 0, height: 12 }, shadowOpacity: 0.16, shadowRadius: 28, elevation: 6,
  },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  title: { flex: 1, color: colors.app.text, fontSize: 16, lineHeight: 20, fontWeight: '700' },
  close: { width: Design.touch, height: Design.touch, margin: -12, alignItems: 'center', justifyContent: 'center' },
  body: { flexGrow: 0, flexShrink: 1 },
  bodyContent: { gap: 8 },
  option: {
    minHeight: 60, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 12, paddingVertical: 8,
    borderRadius: 16, borderWidth: 2, borderColor: colors.buddy.border,
  },
  optionChecked: { borderColor: colors.buddy.accent, backgroundColor: colors.buddy.selected },
  copy: { flex: 1, gap: 2 },
  label: { color: colors.app.text, fontSize: 14, lineHeight: 18, fontWeight: '700' },
  labelDisabled: { color: colors.buddy.hint },
  description: { color: colors.buddy.body, fontSize: 12, lineHeight: 16 },
  check: { width: 20, height: 20, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.buddy.accent },
  switchTrack: { width: 40, height: 24, borderRadius: 12, padding: 3, justifyContent: 'center', backgroundColor: colors.buddy.inputBorderStrong },
  switchTrackOn: { backgroundColor: colors.buddy.accent },
  switchThumb: { width: 18, height: 18, borderRadius: 9, backgroundColor: colors.app.surface },
  switchThumbOn: { alignSelf: 'flex-end' },
  error: { color: colors.buddy.error, fontSize: 13, lineHeight: 18 },
  manage: { minHeight: Design.touch, alignItems: 'center', justifyContent: 'center', borderRadius: 14, backgroundColor: colors.buddy.secondary },
  manageLabel: { color: colors.buddy.onSecondary, fontSize: 13, lineHeight: 18, fontWeight: '600' },
  pressed: { opacity: 0.88 },
}));
