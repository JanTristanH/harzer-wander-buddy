import Feather from '@expo/vector-icons/Feather';
import { useRouter } from 'expo-router';
import { Pressable, Text, View } from 'react-native';

import { Radii } from '@/constants/theme';
import { themedStyles, useTheme } from '@/hooks/use-theme';
import { appConfig } from '@/lib/config';

/** Row that opens the Wander-Assistent, or nothing while no service is configured. */
export function AssistantEntry({ stampNumber }: { stampNumber?: number }) {
  const styles = useStyles();
  const { buddy } = useTheme();
  const router = useRouter();
  if (!appConfig.assistantUrl) return null;
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => router.push({ pathname: '/assistant', params: stampNumber ? { stamp: String(stampNumber) } : {} } as never)}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}
      testID="assistant-entry">
      <View style={styles.icon}><Feather color={buddy.icon} name="message-circle" size={20} /></View>
      <View style={styles.body}>
        <Text style={styles.title}>{stampNumber ? 'Frag zu dieser Stempelstelle' : 'Frag den Wander-Assistenten'}</Text>
        <Text style={styles.hint}>{stampNumber ? 'Die KI kennt Anfahrt, Parkplatz und Umgebung' : 'Die KI sucht dir passende Stempelstellen heraus'}</Text>
      </View>
      <Feather color={buddy.icon} name="chevron-right" size={20} />
    </Pressable>
  );
}

const useStyles = themedStyles(({ buddy }) => ({
  row: {
    minHeight: 64, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 12, paddingVertical: 10,
    borderRadius: Radii.card, backgroundColor: buddy.card, borderWidth: 1, borderColor: buddy.border,
  },
  icon: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center', backgroundColor: buddy.illustration },
  body: { flex: 1, gap: 2 },
  title: { color: buddy.titleText, fontSize: 15, lineHeight: 20, fontWeight: '700' },
  hint: { color: buddy.body, fontSize: 13, lineHeight: 18 },
  pressed: { opacity: 0.86 },
}));
