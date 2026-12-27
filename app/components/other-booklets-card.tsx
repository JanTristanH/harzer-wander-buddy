import Feather from '@expo/vector-icons/Feather';
import { useRouter } from 'expo-router';
import React from 'react';
import { Pressable, Text, View } from 'react-native';

import { SectionCard } from '@/components/section-card';
import { Layout } from '@/constants/theme';
import { themedStyles, useTheme } from '@/hooks/use-theme';
import { useStampBookletsQuery, useStampVisitsByBookletQuery } from '@/lib/queries';

/** Shows whether a stamp is also in the booklets that do not count for progress. Hidden with a single booklet. */
export function OtherBookletsCard({ stampId }: { stampId: string }) {
  const colors = useTheme();
  const styles = useStyles();
  const router = useRouter();
  const { data: booklets } = useStampBookletsQuery();
  const others = booklets?.filter((booklet) => !booklet.isPrimary) ?? [];
  const { data: visits } = useStampVisitsByBookletQuery(stampId, others.length > 0);
  if (!others.length) return null;
  const primary = booklets?.find((booklet) => booklet.isPrimary);
  return (
    <SectionCard title="Auch in anderen Heften">
      {primary ? <Text style={styles.hint}>Status und Besuche dieser Stelle stammen aus deinem Primärheft „{primary.name}“.</Text> : null}
      {others.map((booklet) => {
        const visitedAt = visits?.[booklet.ID];
        const status = !visits ? '…' : visitedAt ? new Date(visitedAt).toLocaleDateString('de-DE') : 'noch offen';
        return (
          <Pressable key={booklet.ID} accessibilityLabel={`${booklet.name}, ${status}`} accessibilityRole="button"
            onPress={() => router.push(`/booklets/${booklet.ID}` as never)}
            style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
            <View style={styles.body}>
              <Text style={styles.name}>{booklet.name}</Text>
              <Text style={styles.hint}>{status}</Text>
            </View>
            <Feather color={visitedAt ? colors.app.primary : colors.app.textMuted} name={visitedAt ? 'check' : 'minus'} size={18} />
          </Pressable>
        );
      })}
    </SectionCard>
  );
}

const useStyles = themedStyles((colors) => ({
  row: { minHeight: Layout.touchTarget, flexDirection: 'row', alignItems: 'center', gap: 12 },
  body: { flex: 1, gap: 2 },
  name: { color: colors.app.text, fontSize: 14, lineHeight: 18, fontWeight: '600' },
  hint: { color: colors.app.textMuted, fontSize: 12, lineHeight: 17 },
  pressed: { opacity: 0.88 },
}));
