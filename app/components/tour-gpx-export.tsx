import { showMessage } from '@/lib/confirm-action';
import { themedStyles, useTheme } from '@/hooks/use-theme';
import React, { useState } from 'react';
import Feather from '@expo/vector-icons/Feather';
import { Pressable, Text, View } from 'react-native';
import type { TourPathEntry } from '@/lib/api';
import { buildTourGpx, type TourGpxMode } from '@/lib/tour-gpx';
import { isStartPin } from '@/lib/start-pin';
import { shareGpx } from '@/lib/share-gpx';

export function TourGpxExport({ name, path, disabled = false, onExported, renderTrigger }: {
  renderTrigger?: (open: () => void, disabled: boolean) => React.ReactElement;
  name: string; path: TourPathEntry[]; disabled?: boolean; onExported?: () => void;
}) {
  const colors = useTheme();
  const styles = useStyles();
  const [busy, setBusy] = useState(false);
  const [choosing, setChoosing] = useState(false);
  // To others, a tour from a private start to one stop has no walk that could be exported.
  const isSingleStop = path.length === 1 && !path[0].travelTime?.fromPoi && !path[0].travelTime?.positionString;
  async function handleExport(mode: TourGpxMode) {
    if (busy || disabled) return;
    setBusy(true);
    try {
      const file = buildTourGpx(name, path, mode);
      await shareGpx(file.fileName, file.content);
      setChoosing(false);
      onExported?.();
    } catch (error) {
      showMessage('GPX-Export nicht möglich', error instanceof Error ? error.message : 'Bitte versuche es erneut.');
    } finally {
      setBusy(false);
    }
  }
  if (isSingleStop) return null;
  if (choosing) return <View style={styles.choices}>
    <Text style={styles.question}>Wie möchtest du exportieren?</Text>
    {path.some(({ travelTime }) => isStartPin(travelTime?.fromPoi))
      ? <Text style={styles.description}>Die Datei enthält auch deine Stecknadel. Achte darauf, an wen du sie weitergibst.</Text> : null}
    <Pressable accessibilityRole="button" accessibilityLabel="Verbundene Route"
      disabled={disabled || busy} accessibilityState={{ disabled: disabled || busy, busy }}
      onPress={() => void handleExport('connected')} style={[styles.choice, (disabled || busy) && styles.disabled]}>
      <Text style={styles.label}>Verbundene Route</Text>
      <Text style={styles.description}>Eine Tour mit allen Etappen, inklusive Autofahrten. Lücken werden direkt verbunden.</Text>
    </Pressable>
    <Pressable accessibilityRole="button" accessibilityLabel="Einzelne Etappen"
      disabled={disabled || busy} accessibilityState={{ disabled: disabled || busy, busy }}
      onPress={() => void handleExport('stages')} style={[styles.choice, (disabled || busy) && styles.disabled]}>
      <Text style={styles.label}>Einzelne Etappen</Text>
      <Text style={styles.description}>Jede Etappe als eigene Tour in einer GPX-Datei.</Text>
    </Pressable>
    {busy ? <Text accessibilityLiveRegion="polite" style={styles.description}>Exportiert …</Text> : null}
    <Pressable accessibilityRole="button" accessibilityLabel="GPX-Export abbrechen"
      disabled={busy} onPress={() => setChoosing(false)} style={styles.button}>
      <Text style={styles.label}>Abbrechen</Text>
    </Pressable>
  </View>;
  if (renderTrigger) return renderTrigger(() => setChoosing(true), disabled || busy);
  return <Pressable accessibilityRole="button" accessibilityLabel="Tour als GPX exportieren"
    accessibilityState={{ disabled: disabled || busy, busy }} disabled={disabled || busy}
    onPress={() => setChoosing(true)} style={[styles.button, (disabled || busy) && styles.disabled]}>
    <Feather name="download" size={15} color={colors.ink('#2e3a2e')} />
    <Text style={styles.label}>{busy ? 'Exportiert …' : 'Als GPX exportieren'}</Text>
  </Pressable>;
}
const useStyles = themedStyles((colors) => ({
  button: { paddingHorizontal: 12, paddingVertical: 10, borderRadius: 12, flexDirection: 'row', alignItems: 'center', gap: 8 },
  label: { color: colors.ink('#2e3a2e'), fontSize: 13, lineHeight: 16, fontWeight: '600' },
  disabled: { opacity: 0.5 },
  choices: { gap: 8 },
  question: { color: colors.ink('#2e3a2e'), fontSize: 14, fontWeight: '600' },
  choice: { paddingHorizontal: 12, paddingVertical: 10, gap: 4, borderWidth: 1, borderColor: colors.line('#e4e8e4'), borderRadius: 12 },
  description: { color: colors.app.textMuted, fontSize: 12, lineHeight: 17 },
}));
