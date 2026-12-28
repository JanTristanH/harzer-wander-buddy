import { useRouter, useLocalSearchParams } from 'expo-router';
import React, { useEffect, useRef, useState } from 'react';
import { Image } from 'expo-image';
import { buildAuthenticatedImageSource } from '@/lib/images';
import { Pressable, Text, TextInput, View } from 'react-native';
import { useQueryClient } from '@tanstack/react-query';
import { PageButton, PageCard, PageShell } from '@/components/page-shell';
import { themedStyles, useTheme } from '@/hooks/use-theme';
import { blockUser, fetchMyBlocks, fetchSafetyProfiles, reportUser, unblockUser } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { clearPersistedQueryCache } from '@/lib/query-persistence';

type Profile = Awaited<ReturnType<typeof fetchSafetyProfiles>>[number];

function profileName(id: string, name?: string) {
  return name?.trim() && name.trim() !== id ? name.trim() : 'Unbenanntes Profil';
}

export default function CommunitySafetyScreen() {
  const styles = useStyles();
  const { buddy } = useTheme();
  const params = useLocalSearchParams<{ userId?: string }>();
  const router = useRouter();
  const { accessToken, currentUserProfile, isAuthenticated, isOffline, getValidAccessToken } = useAuth();
  const [mode, setMode] = useState<'report' | 'block'>('report');
  const [initialId, setInitialId] = useState(params.userId);
  const [query, setQuery] = useState('');
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [target, setTarget] = useState<Profile>();
  const [hint, setHint] = useState('');
  const [reason, setReason] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [blocks, setBlocks] = useState<Awaited<ReturnType<typeof fetchMyBlocks>>>([]);
  const [blocksHint, setBlocksHint] = useState('Blockierungen werden geladen …');
  const blocksRevision = useRef(0);
  const queryClient = useQueryClient();
  useEffect(() => {
    if (!isAuthenticated || isOffline) return;
    let active = true;
    const revision = blocksRevision.current;
    void getValidAccessToken().then(token => {
      if (!token) throw new Error('Not signed in');
      return fetchMyBlocks(token);
    }).then(rows => {
      if (!active) return;
      if (revision === blocksRevision.current) setBlocks(rows);
      setBlocksHint('');
    }).catch(() => { if (active) setBlocksHint('Blockierungen konnten nicht geladen werden.'); });
    return () => { active = false; };
  }, [getValidAccessToken, isAuthenticated, isOffline]);
  useEffect(() => {
    const value = initialId || query.trim();
    if (!value || !isAuthenticated || isOffline || target) return;
    let active = true;
    const timer = setTimeout(async () => {
      try {
        const token = await getValidAccessToken();
        if (!token) throw new Error();
        const rows = await fetchSafetyProfiles(token, value, !!initialId);
        if (!active) return;
        const matches = rows.filter(row => row.ID !== currentUserProfile?.id && (!initialId || row.ID === initialId));
        if (initialId) setTarget(matches[0]);
        else setProfiles(matches);
        setHint(matches.length ? '' : 'Kein Profil gefunden.');
      } catch {
        if (active) setHint('Profile konnten nicht geladen werden.');
      }
    }, initialId ? 0 : 300);
    return () => { active = false; clearTimeout(timer); };
  }, [initialId, query, target, isAuthenticated, isOffline, currentUserProfile?.id, getValidAccessToken]);

  function search(text: string) {
    setInitialId(undefined);
    setTarget(undefined);
    setQuery(text);
    setProfiles([]);
    setHint('');
    setMessage('');
  }

  async function run(action: 'report' | 'block' | 'unblock', id = target?.ID) {
    if (!id || busy || isOffline) return;
    setBusy(true); setMessage('');
    try {
      const token = await getValidAccessToken();
      if (!token) throw new Error('Bitte melde dich an.');
      const result = action === 'report' ? await reportUser(token, id, reason) : action === 'block' ? await blockUser(token, id) : await unblockUser(token, id);
      if (action !== 'unblock') {
        search('');
        setReason('');
      }
      setMessage(result);
      if (action !== 'report') {
        blocksRevision.current++;
        setBlocks(rows => action === 'block'
          ? [...rows.filter(row => row.toUser !== id), { toUser: id, name: target?.name }]
          : rows.filter(row => row.toUser !== id));
        await queryClient.cancelQueries(); queryClient.clear();
        await clearPersistedQueryCache();
      }
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Aktion fehlgeschlagen.'); }
    finally { setBusy(false); }
  }
  const locked = busy || isOffline;
  function renderProfile(profile: Profile) {
    const name = profileName(profile.ID, profile.name);
    return <View style={styles.profile}>
      {mode === 'report' && (profile.picture
        ? <Image accessibilityLabel={`Profilbild von ${name}`} source={buildAuthenticatedImageSource(profile.picture, accessToken, { width: 128 })} style={styles.avatar} />
        : <Text style={styles.avatar}>{name.slice(0, 1).toUpperCase()}</Text>)}
      <Text style={[styles.text, { flexShrink: 1 }]}>{name}</Text>
    </View>;
  }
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
        <View style={styles.profile}>
          {(['report', 'block'] as const).map(action => <Pressable key={action} accessibilityRole="radio" accessibilityLabel={action === 'report' ? 'Melden' : 'Blockieren'}
            accessibilityState={{ checked: mode === action }} disabled={busy}
            onPress={() => { setMode(action); setMessage(''); }} style={styles.option}>
            <Text style={styles.label}>{mode === action ? '●' : '○'} {action === 'report' ? 'Melden' : 'Blockieren'}</Text>
          </Pressable>)}
        </View>
        <Text style={styles.label}>Profil</Text>
        {target ? <>
          {renderProfile(target)}
          <PageButton disabled={busy} label="Profil wechseln" variant="secondary" onPress={() => { search(''); setReason(''); }} />
        </> : <>
          <TextInput accessibilityLabel="Profil suchen" editable={!locked} value={query} onChangeText={search} placeholder="Nach Namen suchen" placeholderTextColor={buddy.placeholder} style={styles.input} />
          {hint ? <Text style={styles.hint}>{hint}</Text> : null}
          {profiles.map(profile => <Pressable key={profile.ID} disabled={locked} accessibilityRole="button"
            onPress={() => setTarget(profile)}>{renderProfile(profile)}</Pressable>)}
        </>}
        {mode === 'report' ? <>
          <Text style={styles.label}>Grund der Meldung</Text>
          <TextInput accessibilityLabel="Grund der Meldung" editable={!busy} value={reason} onChangeText={setReason} multiline maxLength={2000} placeholder="Inhalt und Grund der Meldung" placeholderTextColor={buddy.placeholder} style={[styles.input, styles.multiline]} />
          <PageButton disabled={locked || !target || !reason.trim()} icon="flag" label="Inhalt melden" onPress={() => void run('report')} />
        </> : <PageButton disabled={locked || !target} icon="slash" label="Profil blockieren" onPress={() => void run('block')} />}
      </PageCard>
      <PageCard>
        <Text accessibilityRole="header" style={styles.cardTitle}>Deine Blockierungen</Text>
        {blocksHint && !isOffline ? <Text accessibilityLiveRegion="polite" style={styles.hint}>{blocksHint}</Text> : null}
        {blocks.length === 0 ? !blocksHint && <Text style={styles.text}>Keine Blockierungen.</Text> : blocks.map(row => <View key={row.toUser} style={styles.blockRow}>
          <Text style={styles.text}>{profileName(row.toUser, row.name)}</Text>
          <PageButton disabled={locked} label="Blockierung aufheben" onPress={() => void run('unblock', row.toUser)} variant="secondary" />
        </View>)}
      </PageCard>
      {isOffline ? <Text style={styles.hint}>Für Meldungen und Blockierungen brauchst du eine Internetverbindung.</Text> : null}
    </>}
    <Text style={styles.hint}>Kontakt zum Betreiber: info@harzer-wander-buddy.de</Text>
  </PageShell>;
}
const useStyles = themedStyles(({ buddy }) => ({
  cardTitle: { fontSize: 16, lineHeight: 20, fontWeight: '700', color: buddy.cardTitle },
  label: { color: buddy.label, fontSize: 13, fontWeight: '600' },
  text: { fontSize: 15, lineHeight: 23, color: buddy.body },
  hint: { fontSize: 13, lineHeight: 20, color: buddy.hint },
  input: { color: buddy.titleText, backgroundColor: buddy.input, borderWidth: 1, borderColor: buddy.inputBorderStrong, borderRadius: 16, padding: 16, fontSize: 16, minHeight: 52 },
  multiline: { minHeight: 110, textAlignVertical: 'top' },
  profile: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 6 },
  option: { flex: 1, backgroundColor: buddy.input, padding: 14, borderRadius: 16 },
  avatar: { width: 44, height: 44, borderRadius: 22, backgroundColor: buddy.input, textAlign: 'center', lineHeight: 44, color: buddy.titleText },
  blockRow: { gap: 8 },
}));
