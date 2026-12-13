import { ScrollView, Text, View } from 'react-native';
import { BadgeArtwork } from '@/components/badge-artwork';
import { badgeStyles as s } from '@/components/badge-ui';
import { SectionCard } from '@/components/section-card';
import { AppColors } from '@/constants/theme';
import { DOG_LEVELS } from '@/lib/dog-profile';

export function DogBadges({ count }: { count: number }) {
  const next = DOG_LEVELS.find(([goal]) => count < goal);
  return (
    <SectionCard title="Vier-Pfoten-Abzeichen">
      <Text style={s.text}>{next ? `Noch ${next[0] - count} bis ${next[1]}` : 'Alle Abzeichen erreicht!'}</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 12 }}>
        {DOG_LEVELS.map(([goal, title, frame]) => <View key={frame} accessible
          accessibilityLabel={`${title}, ${Math.min(count, goal)} von ${goal}`}
          style={{ alignItems: 'center', width: 102, gap: 5 }}>
          <BadgeArtwork frame={frame} size={78} locked={count < goal} initials="🐾" />
          <Text style={{ color: AppColors.text, textAlign: 'center', fontWeight: '600' }}>{title}</Text>
          <Text style={s.text}>{count >= goal ? '✓ Erreicht' : `${count} / ${goal}`}</Text>
        </View>)}
      </ScrollView>
      <Text style={{ color: AppColors.textMuted, fontSize: 13 }}>Jede reguläre Nummer zählt einmal. Für die Auszeichnungen brauchst du das offizielle Papierheft.</Text>
    </SectionCard>
  );
}
