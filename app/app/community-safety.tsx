import { useRouter, useLocalSearchParams } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';
import { useQueryClient } from '@tanstack/react-query';
import { PageButton, PageCard, PageShell } from '@/components/page-shell';
import { BuddyColors } from '@/constants/theme';
import { blockUser, fetchMyBlocks, reportUser, unblockUser } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { clearPersistedQueryCache } from '@/lib/query-persistence';

export default function CommunitySafetyScreen() {
  const params = useLocalSearchParams<{ userId?: string }>();
  const router = useRouter();
  const { isAuthenticated, isOffline, getValidAccessToken } = useAuth();
  const [target, setTarget] = useState(params.userId || '');
  const [reason, setReason] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [blocks, setBlocks] = useState<{ toUser: string }[]>([]);
  const queryClient = useQueryClient();
  useEffect(() => {
    if (!isAuthenticated || isOffline) return;
    let active = true;
    void getValidAccessToken().then(token => token ? fetchMyBlocks(token) : [])
      .then(rows => { if (active) setBlocks(rows); }).catch(() => {});
    return () => { active = false; };
  }, [getValidAccessToken, isAuthenticated, isOffline]);
  async function run(action: 'report' | 'block' | 'unblock', id = target) {
    if (busy || isOffline) return;
    setBusy(true); setMessage('');
    try {
      const token = await getValidAccessToken();
      if (!token) throw new Error('Bitte melde dich an.');
      const result = action === 'report' ? await reportUser(token, id, reason) : action === 'block' ? await blockUser(token, id) : await unblockUser(token, id);
      if (action !== 'report') {
        await queryClient.cancelQueries(); queryClient.clear();
        await clearPersistedQueryCache();
      }
      setMessage(result); setBlocks(await fetchMyBlocks(token));
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Aktion fehlgeschlagen.'); }
    finally { setBusy(false); }
  }
  const locked = busy || isOffline;
  return <PageShell
    eyebrow="Profil"
    fallbackHref="/account-privacy"
    subtitle="Melde beleidigende, gefährliche oder rechtswidrige Profilbilder, Profil- oder Tourennamen. Beschreibe den Inhalt und nenne bei einer Tour die Tour-ID. Blockieren blendet das Profil und seine Touren aus, entfernt eure Freundschaft und verhindert neue Anfragen und gegenseitiges Stempeln."
    title="Melden und Blockieren">
    {message ? <PageCard><Text accessibilityRole="alert" style={styles.text}>{message}</Text></PageCard> : null}
    {!isAuthenticated ? <PageCard>
      <Text style={styles.text}>Melde dich an, um Inhalte zu melden oder Profile zu blockieren.</Text>
      <PageButton icon="log-in" label="Anmelden" onPress={() => router.push('/login' as never)} />
    </PageCard> : <>
      <PageCard>
        <Text accessibilityRole="header" style={styles.cardTitle}>Wen oder was möchtest du melden?</Text>
        <Text style={styles.label}>Nutzerkennung</Text>
        <TextInput accessibilityLabel="Betroffene Nutzerkennung" value={target} onChangeText={setTarget} placeholder="Nutzerkennung" placeholderTextColor={BuddyColors.placeholder} autoCapitalize="none" style={styles.input} />
        <Text style={styles.label}>Grund der Meldung</Text>
        <TextInput accessibilityLabel="Grund der Meldung" value={reason} onChangeText={setReason} multiline maxLength={2000} placeholder="Inhalt und Grund der Meldung" placeholderTextColor={BuddyColors.placeholder} style={[styles.input, styles.multiline]} />
        <PageButton disabled={locked || !target.trim() || !reason.trim()} icon="flag" label="Inhalt melden" onPress={() => void run('report')} />
        <PageButton disabled={locked || !target.trim()} icon="slash" label="Profil blockieren" onPress={() => void run('block')} variant="secondary" />
      </PageCard>
      <PageCard>
        <Text accessibilityRole="header" style={styles.cardTitle}>Deine Blockierungen</Text>
        {blocks.length === 0 ? <Text style={styles.text}>Keine Blockierungen.</Text> : blocks.map(row => <View key={row.toUser} style={styles.blockRow}>
          <Text style={styles.text}>{row.toUser}</Text>
          <PageButton disabled={locked} label="Blockierung aufheben" onPress={() => void run('unblock', row.toUser)} variant="secondary" />
        </View>)}
      </PageCard>
      {isOffline ? <Text style={styles.hint}>Für Meldungen und Blockierungen brauchst du eine Internetverbindung.</Text> : null}
    </>}
    <Text style={styles.hint}>Kontakt zum Betreiber: info@harzer-wander-buddy.de</Text>
  </PageShell>;
}
const styles = StyleSheet.create({
  cardTitle: { fontSize: 16, lineHeight: 20, fontWeight: '700', color: '#263127' },
  label: { color: '#36503C', fontSize: 13, fontWeight: '600' },
  text: { fontSize: 15, lineHeight: 23, color: BuddyColors.body },
  hint: { fontSize: 13, lineHeight: 20, color: BuddyColors.hint },
  input: { color: BuddyColors.titleText, backgroundColor: BuddyColors.input, borderWidth: 1, borderColor: BuddyColors.inputBorderStrong, borderRadius: 16, padding: 16, fontSize: 16, minHeight: 52 },
  multiline: { minHeight: 110, textAlignVertical: 'top' },
  blockRow: { gap: 8 },
});
