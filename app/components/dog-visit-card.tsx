import { useState } from 'react';
import { Pressable, Switch, Text } from 'react-native';

import { SectionCard } from '@/components/section-card';
import { AppColors } from '@/constants/theme';
import { setDogVisit, useDogVisits } from '@/lib/dog-visits';

export function DogVisitCard({ userId, stampId, name, onProfile }: { userId: string; stampId: string; name?: string; onProfile?: () => void }) {
  const visits = useDogVisits(userId);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const visited = visits?.has(stampId) ?? false;

  async function change(value: boolean) {
    setSaving(true);
    setFailed(false);
    try {
      await setDogVisit(userId, stampId, value);
    } catch {
      setFailed(true);
    } finally {
      setSaving(false);
    }
  }

  return (
    <SectionCard title={name || 'Mein Hund'} action={
      <Switch accessibilityLabel="Mein Hund war hier" disabled={!visits || saving}
        value={visited} onValueChange={change} trackColor={{ true: AppColors.primary }} />
    }>
      <Text style={{ color: AppColors.textSecondary }}>
        {visits === null ? 'Besuche konnten nicht geladen werden.' : visits === undefined
          ? 'Besuche werden geladen …' : visited ? 'Dein Hund war hier.' : 'War dein Hund hier?'}
      </Text>
      <Text accessibilityLiveRegion="polite" style={{ color: AppColors.textMuted, fontSize: 13 }}>
        {failed ? 'Speichern fehlgeschlagen. Bitte versuche es erneut.' : 'Nur auf diesem Gerät gespeichert. Deine Stempel bleiben unverändert.'}
      </Text>
      {onProfile && <Pressable accessibilityRole="button" onPress={onProfile} style={{ paddingVertical: 10 }}>
        <Text style={{ color: AppColors.primary, fontWeight: '600' }}>{name ? 'Vier-Pfoten-Wanderpass öffnen' : 'Hundeprofil anlegen'}</Text>
      </Pressable>}
    </SectionCard>
  );
}
