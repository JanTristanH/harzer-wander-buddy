import { useRouter } from 'expo-router';
import React from 'react';
import { Pressable, Text, View } from 'react-native';

import { themedStyles } from '@/hooks/use-theme';
import type { PremiumStatus } from '@/lib/api';
import { usePremiumStatus } from '@/lib/premium';

function PremiumLink({ label }: { label: string }) {
  const styles = useStyles();
  const router = useRouter();
  return (
    <Pressable accessibilityRole="link" onPress={() => router.push('/premium' as never)} style={styles.link}>
      <Text style={styles.linkLabel}>{label}</Text>
    </Pressable>
  );
}

export const isQuotaUsedUp = (status?: PremiumStatus) =>
  !!status?.enabled && !status.premium && !status.unconfirmed && status.remaining === 0;

/** Free searches that are left this month; nothing with Premium or while it is switched off. */
export function SearchQuotaNote({ status }: { status?: PremiumStatus }) {
  const styles = useStyles();
  if (!status?.enabled || status.premium || status.remaining == null) return null;
  return (
    <View style={styles.note}>
      <Text style={styles.text}>
        {isQuotaUsedUp(status)
          ? `Du hast deine ${status.limit} kostenlosen Berechnungen für diesen Monat genutzt. Ab dem 1. des nächsten Monats sind es wieder ${status.limit}.`
          : `Noch ${status.remaining} von ${status.limit} kostenlosen Berechnungen in diesem Monat. Es zählen nur Suchen mit Ergebnis.`}
      </Text>
      {isQuotaUsedUp(status) ? null : <PremiumLink label="Mehr zu Premium" />}
    </View>
  );
}

/** Says below a proposal why the drive from the own position is missing. */
export function ApproachNote({ parkingName }: { parkingName?: string }) {
  const styles = useStyles();
  const { data: status } = usePremiumStatus();
  // Bought since the search, or switched off.
  if (!status?.enabled || status.premium) return null;
  return (
    <View style={styles.note}>
      <Text style={styles.text}>
        {`Die Runde beginnt und endet am Parkplatz${parkingName ? ` „${parkingName}“` : ''}. Mit Premium siehst du auch die Autofahrt ab deinem Standort und zurück.`}
      </Text>
      <PremiumLink label="Mehr zu Premium" />
    </View>
  );
}

const useStyles = themedStyles(({ buddy }) => ({
  note: { marginTop: 8 },
  text: { color: buddy.hint, fontSize: 14, lineHeight: 21 },
  link: { minHeight: 48, justifyContent: 'center', alignSelf: 'flex-start' },
  linkLabel: { color: buddy.link, fontSize: 14, fontWeight: '600', textDecorationLine: 'underline' },
}));
