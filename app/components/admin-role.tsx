import { themedStyles, useTheme } from '@/hooks/use-theme';
import { useFocusEffect } from 'expo-router';
import React, { useCallback, useState } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import { getAdminRole, setAdminRole, type AdminRole } from '@/lib/api';
import { useAuth } from '@/lib/auth';

export function AdminRoleControl({ userId }: { userId: string }) {
  const [retry, setRetry] = useState(0);
  return <RoleEditor key={retry} userId={userId} onRetry={() => setRetry(value => value + 1)} />;
}

function RoleEditor({ userId, onRetry }: { userId: string; onRetry: () => void }) {
  const colors = useTheme();
  const styles = useStyles();
  const { accessToken, canPerformWrites, isOffline } = useAuth();
  const [role, setRole] = useState<AdminRole>();
  const [confirm, setConfirm] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const online = !!accessToken && canPerformWrites && !isOffline;
  useFocusEffect(useCallback(() => {
    let active = true;
    setConfirm(false);
    setRole(undefined);
    setError('');
    if (accessToken && online) {
      getAdminRole(accessToken, userId).then(value => {
        if (active) setRole(value);
      }).catch(() => {
        if (active) setError('Adminrechte nicht verfügbar. Prüfe die Supabase-Anmeldung beider Konten.');
      });
    }
    return () => { active = false; };
  }, [accessToken, online, userId]));

  async function save() {
    if (!role || !accessToken || saving || !online) return;
    setSaving(true);
    try {
      setRole(await setAdminRole(accessToken, userId, role.subject, !role.enabled));
    } catch {
      setError('Änderung nicht bestätigt. Bitte prüfe den aktuellen Stand.');
    } finally {
      setConfirm(false);
      setSaving(false);
    }
  }

  const action = role?.enabled ? 'Adminrechte entziehen' : 'Zum Admin ernennen';
  return (
    <View style={styles.card}>
      {!online ? <Text style={{ color: colors.ink('#000000') }}>Adminrechte können nur online verwaltet werden.</Text> : error ? (
        <>
          <Text accessibilityRole="alert" style={{ color: colors.ink('#000000') }}>{error}</Text>
          <Pressable accessibilityRole="button" onPress={onRetry}>
            <Text style={styles.link}>Erneut prüfen</Text>
          </Pressable>
        </>
      ) : !role || saving ? <ActivityIndicator color={colors.ink('#2e6b4b')} /> : (
        <>
          <Text style={styles.title}>{role.enabled ? 'Admin' : 'Mitglied'} · {role.email || role.subject}</Text>
          {confirm && <Text style={{ color: colors.ink('#000000') }}>{role.enabled
            ? 'Dieses Konto verliert den Zugriff auf den Adminbereich.'
            : 'Dieses Konto erhält vollen Adminzugriff und kann auch anderen Personen Adminrechte geben oder entziehen.'}</Text>}
          <Pressable accessibilityRole="button" style={[styles.button, role.enabled && styles.remove]}
            onPress={confirm ? save : () => setConfirm(true)}>
            <Text style={styles.label}>{confirm ? (role.enabled ? 'Ja, Rechte entziehen' : 'Ja, zum Admin ernennen') : action}</Text>
          </Pressable>
          {confirm && <Pressable accessibilityRole="button" onPress={() => setConfirm(false)}>
            <Text style={styles.link}>Abbrechen</Text>
          </Pressable>}
        </>
      )}
    </View>
  );
}

const useStyles = themedStyles((colors) => ({
  card: { backgroundColor: colors.fill('#fff'), padding: 16, borderRadius: 16, gap: 12, marginVertical: 8 },
  title: { color: colors.ink('#1e2a1e'), fontWeight: '700' },
  button: { backgroundColor: colors.fill('#2e6b4b'), padding: 13, borderRadius: 12 },
  remove: { backgroundColor: colors.fill('#963829') },
  label: { color: colors.ink('#ffffff'), fontWeight: '700', textAlign: 'center' },
  link: { color: colors.ink('#2e6b4b'), fontWeight: '700', padding: 10, textAlign: 'center' },
}));
