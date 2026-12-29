import { themedStyles, useTheme } from '@/hooks/use-theme';
import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { AdminGuard } from '@/components/admin-guard';
import { AdminRoleControl } from '@/components/admin-role';
import { AdminScreen } from '@/components/admin-screen';
import { BackButton } from '@/components/page-shell';
import { searchAdminProfiles, type AdminProfile } from '@/lib/api';
import { useAuth } from '@/lib/auth';

export default function AdminRolesScreen() {
  const styles = useStyles();
  const { userId } = useLocalSearchParams<{ userId?: string }>();
  const router = useRouter();
  return (
    <AdminGuard>
      <AdminScreen>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 20, gap: 14 }}>
          <BackButton onPress={() => router.back()} />
          <Text style={styles.title}>{userId ? 'Adminrechte verwalten' : 'Admins verwalten'}</Text>
          {userId ? <AdminRoleControl key={userId} userId={userId} /> : <ProfileSearch />}
        </ScrollView>
      </AdminScreen>
    </AdminGuard>
  );
}

function ProfileSearch() {
  const colors = useTheme();
  const styles = useStyles();
  const { accessToken, isOffline } = useAuth();
  const [term, setTerm] = useState('');
  const [results, setResults] = useState<AdminProfile[]>();
  const [selected, setSelected] = useState('');
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const disabled = busy || !accessToken || isOffline || term.trim().length < 2;
  async function search() {
    if (disabled || !accessToken) return;
    setBusy(true);
    setFailed(false);
    setResults(undefined);
    setSelected('');
    try {
      setResults(await searchAdminProfiles(accessToken, term.trim()));
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <Text style={{ color: colors.ink('#000000') }}>Suche eine Person und wähle ihr Profil aus, um Adminrechte zu vergeben oder zu entziehen.</Text>
      <TextInput placeholderTextColor={colors.buddy.placeholder} style={styles.input} placeholder="Name oder E-Mail-Adresse" accessibilityLabel="Name oder E-Mail-Adresse"
        autoCapitalize="none" autoCorrect={false} editable={!busy} maxLength={255} value={term}
        onChangeText={value => { setTerm(value); setResults(undefined); setFailed(false); setSelected(''); }}
        returnKeyType="search" onSubmitEditing={search} />
      <Pressable accessibilityRole="button" disabled={disabled} onPress={search} style={[styles.button, disabled && { opacity: 0.5 }]}>
        <Text style={{ color: colors.ink('#ffffff'), fontWeight: '700' }}>Suchen</Text>
      </Pressable>
      {busy && <ActivityIndicator />}
      {isOffline ? <Text style={{ color: colors.ink('#000000') }}>Für die Suche benötigst du eine Internetverbindung.</Text> : failed && <Text style={{ color: colors.ink('#000000') }}>Suche fehlgeschlagen. Bitte versuche es erneut.</Text>}
      {results?.length === 0 && <Text style={{ color: colors.ink('#000000') }}>Keine weiteren Profile gefunden.</Text>}
      {results?.length === 25 && <Text style={{ color: colors.ink('#000000') }}>Die ersten 25 Treffer. Verfeinere bei Bedarf deine Suche.</Text>}
      {results?.map(profile => (
        <View key={profile.ID}>
          <Pressable accessibilityRole="button" accessibilityState={{ expanded: selected === profile.ID }}
            style={styles.input} onPress={() => setSelected(selected === profile.ID ? '' : profile.ID)}>
            <Text style={styles.link}>{profile.name || 'Ohne Namen'}</Text>
            <Text style={{ color: colors.ink('#000000') }}>{profile.email || profile.ID}</Text>
          </Pressable>
          {selected === profile.ID && <AdminRoleControl userId={profile.ID} />}
        </View>
      ))}
    </>
  );
}

const useStyles = themedStyles((colors) => ({
  title: { fontSize: 26, color: colors.ink('#1e2a1e'), fontWeight: '800' },
  link: { fontSize: 16, color: colors.ink('#2e6b4b'), fontWeight: '700', paddingVertical: 5 },
  input: { padding: 15, backgroundColor: colors.fill('#ffffff'), borderRadius: 14, fontSize: 16, color: colors.ink('#1e2a1e') },
  button: { backgroundColor: colors.fill('#2e6b4b'), padding: 14, alignItems: 'center', borderRadius: 12 },
}));
