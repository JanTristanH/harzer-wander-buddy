import Feather from '@expo/vector-icons/Feather';
import { useEffect, useMemo, useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { Fonts } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { destinations, nearestStop, tomorrow } from '@/lib/getting-started';
import type { GettingStartedProps } from './getting-started';
import { PageButton } from './page-shell';

type Plan = { id: string; unlockAt: number; opened: boolean };
type Progress = Plan | 'hidden' | null;

function load(key: string): Progress {
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? 'null');
    if (saved === 'hidden') return saved;
    if (typeof saved?.id === 'string' && Number.isFinite(saved.unlockAt) &&
        typeof saved.opened === 'boolean') return saved;
  } catch {
    // The checklist can still be used with browser storage disabled.
  }
  return null;
}

export function GettingStarted({ owner, stamps, onOpen }: GettingStartedProps) {
  const { buddy } = useTheme();
  const key = 'hwb:first-hike:v1:' + owner;
  const [progress, setProgress] = useState(() => load(key));
  const [storageFailed, setStorageFailed] = useState(false);
  const [now, setNow] = useState(Date.now);
  const choices = useMemo(() => destinations(stamps), [stamps]);
  const plan = progress === 'hidden' ? null : progress;
  const start = choices.find(stamp => stamp.ID === plan?.id);
  const opened = !!start && !!plan?.opened;
  const unlockAt = plan?.unlockAt;

  useEffect(() => {
    if (!unlockAt || now >= unlockAt) return;
    const refresh = () => setNow(Date.now());
    const timer = setTimeout(refresh, unlockAt - Date.now());
    window.addEventListener('focus', refresh);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('focus', refresh);
    };
  }, [unlockAt, now]);

  function save(next: Progress) {
    setProgress(next);
    try {
      localStorage.setItem(key, JSON.stringify(next));
      setStorageFailed(false);
    } catch {
      setStorageFailed(true);
    }
  }

  const available = choices.filter(stamp => !stamp.hasVisited || stamp === start);
  if (progress === 'hidden' || (!plan && stamps.some(stamp => stamp.hasVisited)) ||
      available.length < 2) return null;

  const ready = plan && now >= plan.unlockAt;
  const next = opened && ready && start ? nearestStop(start, choices) : undefined;
  const steps = [
    'Erstes Ziel wählen',
    'Stempelstelle ansehen',
    ready ? 'Zweiten Halt entdecken' : 'Morgen den zweiten Halt entdecken',
  ];

  return (
    <View testID="first-hike" style={{ backgroundColor: buddy.card, borderRadius: 22, padding: 18, gap: 12 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Text style={{ flex: 1, fontFamily: Fonts.serif, fontSize: 23, color: buddy.titleText }}>Deine erste Tour</Text>
        <Text accessibilityLiveRegion="polite" style={{ color: buddy.accent, fontWeight: '700' }}>
          {opened ? 2 : start ? 1 : 0} von 3
        </Text>
        <Pressable accessibilityRole="button" accessibilityLabel="Checkliste ausblenden"
          style={{ padding: 6 }} onPress={() => save('hidden')}>
          <Feather name="x" size={18} color={buddy.body} />
        </Pressable>
      </View>
      {steps.map((label, index) => {
        const done = index === 0 ? !!start : index === 1 && opened;
        return (
          <View key={index} style={{ gap: 8 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <Feather name={done ? 'check-circle' : 'circle'} size={18} color={buddy.accent} />
              <Text accessibilityLabel={done ? label + ', erledigt' : label}
                style={{ flex: 1, color: done ? buddy.body : buddy.titleText, fontSize: 15, fontWeight: done ? '400' : '600' }}>
                {label}
              </Text>
            </View>
            {index === 0 ? (
              <select aria-label="Erstes Ziel wählen" value={start?.ID ?? ''}
                style={{ background: buddy.input, color: buddy.titleText, border: '1px solid ' + buddy.inputBorderStrong,
                  borderRadius: 12, padding: 11, fontSize: 16, width: '100%' }}
                onChange={event => save({ id: event.target.value, unlockAt: tomorrow(new Date()), opened: false })}>
                <option disabled value="">Stempelstelle auswählen …</option>
                {available.map(stamp => <option key={stamp.ID} value={stamp.ID}>{stamp.number} · {stamp.name}</option>)}
              </select>
            ) : null}
          </View>
        );
      })}
      <Text style={{ color: buddy.body, fontSize: 14, lineHeight: 20 }}>
        {next ? `${next.stamp.name} · ${next.distance.toLocaleString('de-DE', { maximumFractionDigits: 1 })} km Luftlinie`
          : ready ? 'Öffne dein Ziel, um den nächsten Halt zu sehen.'
          : 'Komm morgen in diesem Browser zurück. Dann siehst du, welcher Stempel deinem Ziel am nächsten liegt.'}
      </Text>
      {storageFailed ? <Text style={{ color: buddy.error }}>Dieser Browser kann deine Auswahl nicht speichern.</Text> : null}
      {start && plan && !opened ? (
        <PageButton label="Ziel ansehen" icon="map-pin" onPress={() => {
          save({ ...plan, opened: true });
          onOpen(start.ID);
        }} />
      ) : null}
      {next ? <PageButton label="Zweiten Halt ansehen" icon="map-pin" onPress={() => {
        save('hidden');
        onOpen(next.stamp.ID);
      }} /> : null}
    </View>
  );
}
