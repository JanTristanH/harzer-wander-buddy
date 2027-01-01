import { useRouter } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { Keyboard, Modal, Platform, ScrollView, Share, Text, TextInput, View } from 'react-native';
import { DialogBackdrop, dialogSurface } from '@/components/ui/dialog-backdrop';
import { LegalLinks } from '@/components/legal-links';
import { PageButton, PageCard, PageShell } from '@/components/page-shell';
import { DialogCard } from '@/components/ui/motion';
import { Fonts } from '@/constants/theme';
import { themedStyles, useTheme } from '@/hooks/use-theme';
import { deleteMyAccount, exportMyData } from '@/lib/api';
import { hasAppleIdentity, MANUAL_APPLE_REVOCATION_HINT, requestAppleAuthorizationCode, supportsNativeAppleSignIn } from '@/lib/apple-auth';
import { useAuth } from '@/lib/auth';
import { triggerHaptic } from '@/lib/haptics-preferences';
import { useLegacyAccountOffer } from '@/lib/legacy-account';
import { usePremiumStatus } from '@/lib/premium';

export default function AccountPrivacyScreen() {
  const styles = useStyles();
  const { buddy } = useTheme();
  const { isAuthenticated, isOffline, getValidAccessToken, logout } = useAuth();
  const router = useRouter();
  const [confirmation, setConfirmation] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [confirmingDeletion, setConfirmingDeletion] = useState(false);
  const [deleteError, setDeleteError] = useState('');
  const [deleteResult, setDeleteResult] = useState('');
  const { offer: legacyAccount } = useLegacyAccountOffer({ active: isAuthenticated });
  const { data: premium } = usePremiumStatus();
  const [manualAppleRevocation, setManualAppleRevocation] = useState(false);
  useEffect(() => {
    let active = true;
    if (isAuthenticated && !supportsNativeAppleSignIn()) {
      void hasAppleIdentity().then(linked => { if (active) setManualAppleRevocation(linked); }).catch(() => undefined);
    }
    return () => { active = false; };
  }, [isAuthenticated]);
  async function run(action: 'export' | 'delete') {
    if (busy || isOffline) return;
    setBusy(true);
    if (action === 'delete') setDeleteError('');
    else setMessage('');
    try {
      const token = await getValidAccessToken();
      if (!token) throw new Error('Bitte melde dich erneut an.');
      if (action === 'delete') {
        // Apple verlangt beim Löschen den Widerruf des Apple-Tokens. Dafür bestätigt
        // der Nutzer seine Apple-ID einmal; das Backend widerruft das Token.
        // Ohne iOS gibt es keinen Code; das Backend löscht trotzdem und der Hinweis
        // zum manuellen Widerruf steht schon über dem Löschbutton.
        const nativeApple = supportsNativeAppleSignIn() && await hasAppleIdentity();
        const appleCode = nativeApple ? await requestAppleAuthorizationCode() : null;
        if (nativeApple && !appleCode) {
          setDeleteError('Kontolöschung abgebrochen. Bestätige deine Apple-ID, um dein Konto zu löschen.');
          return;
        }
        const result = await deleteMyAccount(token, appleCode);
        setConfirmation('');
        try {
          await logout({ discardOfflineData: true });
          setDeleteResult(result);
        } catch {
          setDeleteResult(`${result}\n\nBeim Entfernen lokaler Sitzungsdaten ist ein Fehler aufgetreten.`);
        }
      } else {
        const json = await exportMyData(token);
        if (Platform.OS === 'web') {
          const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
          const a = document.createElement('a');
          a.href = url; a.download = 'harzer-wanderbuddy-meine-daten.json';
          document.body.appendChild(a); a.click(); a.remove();
          setTimeout(() => URL.revokeObjectURL(url), 1000);
        } else {
          await Share.share({ title: 'Harzer Wanderbuddy – meine Daten', message: json });
        }
        setMessage('Deine Kontodaten wurden exportiert. Der Export kann persönliche Daten enthalten.');
      }
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'Die Aktion ist fehlgeschlagen. Bitte versuche es erneut.';
      void triggerHaptic('error');
      if (action === 'delete') setDeleteError(errorMessage);
      else setMessage(errorMessage);
    } finally { setBusy(false); }
  }
  const disabled = busy || isOffline;
  const deleteDisabled = disabled || confirmation !== 'LÖSCHEN';
  function closeDeletionDialog() {
    setConfirmingDeletion(false);
    setDeleteResult('');
  }
  return <PageShell
    eyebrow="Profil"
    footer={<LegalLinks />}
    subtitle="Du kannst deine Kontodaten exportieren oder dein Konto mit den zugehörigen App-Daten endgültig löschen."
    title="Konto und Datenschutz">
    {message ? <PageCard><Text accessibilityRole="alert" selectable style={styles.text}>{message}</Text></PageCard> : null}
    {!isAuthenticated ? <PageCard>
      <Text style={styles.text}>Melde dich an, um dein Konto zu verwalten.</Text>
      <PageButton icon="log-in" label="Anmelden" onPress={() => router.push('/login' as never)} />
    </PageCard> : <>
      <PageCard>
        <Text accessibilityRole="header" style={styles.cardTitle}>Deine Daten</Text>
        <Text style={styles.text}>Exportiere eine Kopie deiner Kontodaten oder berichtige dein Profil.</Text>
        <PageButton disabled={disabled} icon="download" label="Meine Daten exportieren" onPress={() => void run('export')} />
        <PageButton icon="edit-2" label="Profil berichtigen" onPress={() => router.push('/profile/edit' as never)} variant="secondary" />
      </PageCard>
      {legacyAccount ? <PageCard>
        <Text accessibilityRole="header" style={styles.cardTitle}>Bisheriges Konto übernehmen</Text>
        <Text style={styles.text}>Unter deiner E-Mail-Adresse gibt es ein Konto aus der Zeit vor unserem neuen Login. Du kannst es mit deinem aktuellen Login weiterführen.</Text>
        <PageButton disabled={disabled} icon="link" label="Bisheriges Konto ansehen" onPress={() => router.push({ pathname: '/account-link', params: { from: 'profile' } } as never)} variant="secondary" />
      </PageCard> : null}
      <PageCard>
        <Text accessibilityRole="header" style={styles.cardTitle}>Konto endgültig löschen</Text>
        <Text style={styles.text}>Die Löschung ist endgültig. Exportiere deine Daten vorher, wenn du sie behalten möchtest.</Text>
        {premium?.kind === 'annual' ? <Text style={styles.text}>Dein Premium-Abo läuft im Store weiter, auch ohne Konto. Kündige es vorher dort.</Text> : null}
        {manualAppleRevocation ? <Text style={styles.text}>{MANUAL_APPLE_REVOCATION_HINT}</Text> : null}
        <Text style={styles.hint}>Gib zur Bestätigung LÖSCHEN ein. Weitere Informationen zu Sicherungskopien und Löschfristen findest du in der Datenschutzerklärung.</Text>
        <TextInput accessibilityLabel="Bestätigung der Kontolöschung" autoCapitalize="characters" autoCorrect={false} value={confirmation} onChangeText={setConfirmation} editable={!busy} placeholder="LÖSCHEN" placeholderTextColor={buddy.placeholder} style={styles.input} />
        <PageButton disabled={deleteDisabled} label={busy ? 'Wird verarbeitet…' : 'Konto endgültig löschen'} onPress={() => {
          Keyboard.dismiss();
          setConfirmingDeletion(true);
        }} variant="danger" />
        {deleteError ? <Text accessibilityRole="alert" style={styles.error}>{deleteError}</Text> : null}
        {isOffline ? <Text style={styles.hint}>Für Export und Löschung brauchst du eine Internetverbindung.</Text> : null}
      </PageCard>
    </>}
    <PageCard>
      <Text accessibilityRole="header" style={styles.cardTitle}>Hilfe und Meldungen</Text>
      <Text style={styles.text}>Für Auskunft, Berichtigung weiterer Daten, Einschränkung, Widerspruch, Widerruf oder bei verlorenem Kontozugang: info@harzer-wander-buddy.de. Bitte sende niemals dein Passwort.</Text>
      <PageButton icon="flag" label="Melden und Blockierungen verwalten" onPress={() => router.push('/community-safety' as never)} variant="secondary" />
    </PageCard>
    <Modal onRequestClose={closeDeletionDialog} transparent visible={(isAuthenticated && confirmingDeletion) || !!deleteResult}>
      <View style={styles.dialogFill}>
        <DialogBackdrop />
        <ScrollView accessibilityViewIsModal contentContainerStyle={styles.dialogCenter} style={styles.dialogFill}>
          <DialogCard style={styles.dialogCard}>
            <Text accessibilityRole="header" style={styles.dialogTitle}>{deleteResult ? 'Kontolöschung bestätigt' : 'Konto wirklich endgültig löschen?'}</Text>
            {deleteResult ? <>
              <Text accessibilityRole="alert" style={styles.text}>{deleteResult}</Text>
              <PageButton label="Schließen" onPress={closeDeletionDialog} />
            </> : <>
              <Text style={styles.text}>Dein Profil, deine Bilder, Stempelbesuche, Notizen, Touren, Freundschaften und offene Anfragen werden dauerhaft gelöscht. Das lässt sich nicht rückgängig machen.</Text>
              <Text style={styles.text}>Du wirst abgemeldet. Die Löschung deines Anmeldekontos wird automatisch verarbeitet und bei einem Dienstausfall erneut versucht.</Text>
              <PageButton label="Abbrechen" onPress={closeDeletionDialog} variant="secondary" />
              <PageButton disabled={deleteDisabled} label="Jetzt endgültig löschen" onPress={() => {
                void triggerHaptic('deleteConfirmed');
                closeDeletionDialog();
                void run('delete');
              }} variant="danger" />
            </>}
          </DialogCard>
        </ScrollView>
      </View>
    </Modal>
  </PageShell>;
}
const useStyles = themedStyles(({ buddy, scheme }) => ({
  cardTitle: { fontSize: 16, lineHeight: 20, fontWeight: '700', color: buddy.cardTitle },
  text: { fontSize: 15, lineHeight: 23, color: buddy.body },
  hint: { fontSize: 13, lineHeight: 20, color: buddy.hint },
  error: { fontSize: 15, lineHeight: 23, color: buddy.error },
  dialogFill: { flex: 1 },
  dialogCenter: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  dialogCard: { width: '100%', maxWidth: 420, ...dialogSurface({ buddy, scheme }), borderRadius: 22, padding: 24, gap: 12 },
  dialogTitle: { color: buddy.titleText, fontFamily: Fonts.serif, fontSize: 22, lineHeight: 28 },
  input: { color: buddy.titleText, backgroundColor: buddy.input, borderWidth: 1, borderColor: buddy.inputBorderStrong, borderRadius: 16, padding: 16, fontSize: 20, minHeight: 58 },
}));
