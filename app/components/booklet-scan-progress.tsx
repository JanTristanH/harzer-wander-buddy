import Feather from '@expo/vector-icons/Feather';
import React, { useEffect } from 'react';
import { AccessibilityInfo, ActivityIndicator, Image, Platform, Text, View } from 'react-native';
import { Radii } from '@/constants/theme';
import { themedStyles, useTheme } from '@/hooks/use-theme';

/** What a finished photo gave; without `range` its printed numbers were not legible. */
export type ScannedPhoto = { number: number; failed?: boolean; range?: string; found: number };
export type ScanState = {
  uri: string; number: number; total: number; finished: ScannedPhoto[];
  /** Whether the printed numbers have to be read, or were entered by hand. */
  reading: boolean;
  /** Stamps found in the current photo, once its fields were checked. */
  found?: number;
  /** Fields whose printed number was looked at so far. */
  fields: number;
};

/** Live regions do not exist on iOS, so VoiceOver needs an explicit announcement. */
export function announce(text: string) {
  if (Platform.OS === 'ios') AccessibilityInfo.announceForAccessibility(text);
}

const stamps = (count: number) => `${count} Stempel erkannt`;

function Step({ state, label, detail }: { state: 'waiting' | 'active' | 'done'; label: string; detail?: string }) {
  const colors = useTheme();
  const styles = useStyles();
  return <View style={styles.step}>
    <View style={styles.icon}>
      {state === 'active' ? <ActivityIndicator size="small" color={colors.buddy.accent} />
        : <Feather name={state === 'done' ? 'check' : 'circle'} size={state === 'done' ? 18 : 10} color={state === 'done' ? colors.buddy.accent : colors.buddy.hint} />}
    </View>
    <Text style={[styles.text, state === 'waiting' && styles.waiting, state === 'active' && styles.active]}>{label}</Text>
    {!!detail && <Text style={styles.detail}>{detail}</Text>}
  </View>;
}

/** Shows the steps of the photo being read and the results of the photos before it. */
export function BookletScanProgress({ uri, number, total, finished, reading, found, fields }: ScanState) {
  const colors = useTheme();
  const styles = useStyles();
  const title = total === 1 ? 'Foto wird ausgewertet' : `Foto ${number} von ${total}`;
  // One announcement per photo; the single steps would talk over each other.
  useEffect(() => announce(title), [title]);
  return <>
    {total > 1 && <View accessible role="progressbar" aria-label="Fertige Fotos" aria-valuemin={0} aria-valuemax={total}
      aria-valuenow={finished.length} aria-valuetext={`${finished.length} von ${total}`} style={styles.segments}>
      {Array.from({ length: total }, (_, i) => <View key={i}
        style={[styles.segment, finished[i] && (finished[i].failed ? styles.segmentFailed : styles.segmentDone)]} />)}
    </View>}
    <View style={styles.card}>
      <View style={styles.header}>
        <Image source={{ uri }} style={styles.thumb} accessible={false} />
        <Text accessibilityLiveRegion="polite" style={styles.title}>{title}</Text>
      </View>
      <Step state={found === undefined ? 'active' : 'done'} label={found === undefined ? 'Foto wird vorbereitet …' : 'Foto vorbereitet'} />
      <Step state={found === undefined ? 'waiting' : 'done'} label={found === undefined ? 'Stempel erkennen' : stamps(found)} />
      {reading && <Step state={found === undefined ? 'waiting' : 'active'}
        label={found === undefined ? 'Nummern lesen' : 'Nummern werden gelesen …'}
        detail={found !== undefined && fields > 0 ? `Feld ${fields}` : undefined} />}
    </View>
    {finished.map(photo => <View key={photo.number} style={styles.result}>
      <Feather name={photo.failed ? 'alert-circle' : 'check'} size={18} color={photo.failed ? colors.buddy.error : colors.buddy.accent} />
      <Text style={[styles.text, photo.failed && styles.failed]}>
        Foto {photo.number} · {photo.failed ? 'Konnte nicht gelesen werden' : `${photo.range ?? 'Nummern nicht lesbar'} · ${stamps(photo.found)}`}
      </Text>
    </View>)}
  </>;
}

const useStyles = themedStyles(({ buddy }) => ({
  segments: { flexDirection: 'row', gap: 6 },
  segment: { flex: 1, height: 4, borderRadius: 2, backgroundColor: buddy.border },
  segmentDone: { backgroundColor: buddy.accent },
  segmentFailed: { backgroundColor: buddy.error },
  card: { backgroundColor: buddy.card, borderRadius: Radii.discovery, padding: 16, gap: 12 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  thumb: { width: 56, height: 56, borderRadius: Radii.small, backgroundColor: buddy.illustration },
  title: { flex: 1, color: buddy.titleText, fontSize: 18, fontWeight: '700' },
  step: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 24 },
  icon: { width: 24, alignItems: 'center' },
  text: { flex: 1, color: buddy.body, fontSize: 16, lineHeight: 23 },
  active: { color: buddy.titleText, fontWeight: '600' },
  waiting: { color: buddy.hint },
  detail: { color: buddy.hint, fontSize: 13, fontVariant: ['tabular-nums'] },
  result: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 4 },
  failed: { color: buddy.error },
}));
