import { Feather } from '@expo/vector-icons';
import { Link } from 'expo-router';
import React, { useState } from 'react';
import { ActivityIndicator, Linking, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { TourQuota } from '@/lib/api';
import {
  isTestStore, loadPremiumOffers, restorePremium, subscriptionManagementUrl, subscriptionsEnabled,
} from '@/lib/revenuecat';
import { PlannerButton, usePlannerColors } from '@/components/tour-planner-ui';

type Offer = Awaited<ReturnType<typeof loadPremiumOffers>>;

export function TourPremium({ quota, refresh }: { quota: TourQuota; refresh: () => Promise<TourQuota | undefined> }) {
  const colors = usePlannerColors();
  const [expanded, setExpanded] = useState(false);
  const [offer, setOffer] = useState<Offer | null>(null);
  const [plan, setPlan] = useState<'annual' | 'pass'>('annual');
  const selected = offer?.[plan];
  const [busy, setBusy] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [message, setMessage] = useState('');
  const available = quota.purchasesReady && subscriptionsEnabled();
  const active = quota.premium;
  const passEnd = active && quota.passExpiresAt ? new Date(quota.passExpiresAt).toLocaleString('de-DE', {
    day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit',
  }) : null;
  const title = passEnd ? 'Urlaubspass · Unbegrenzt planen' : active ? 'Premium · Unbegrenzt planen'
    : `${quota.remaining} von ${quota.limit} Berechnungen frei`;

  async function run(action: 'load' | 'purchase' | 'pass' | 'restore' | 'manage') {
    if (busy) return;
    setBusy(true);
    setMessage('');
    try {
      if (action === 'load') {
        const next = await loadPremiumOffers();
        setOffer(next);
        setPlan(next.annual ? 'annual' : 'pass');
        if (!next.annual && !next.pass) setMessage('Das Angebot ist gerade nicht verfügbar.');
      } else if (action === 'manage') {
        const url = await subscriptionManagementUrl();
        if (url) await Linking.openURL(url);
        else setMessage('Verwalte dein Abo in dem Store, in dem du es abgeschlossen hast.');
      } else {
        if (action === 'restore') {
          const restored = await restorePremium();
          const status = await refresh();
          if (status?.premium || restored) {
            setOffer(null);
            setMessage(status?.passExpiresAt ? 'Dein Urlaubspass ist aktiv.' : 'Der Store hat dein Premium-Abo wiederhergestellt.');
          } else {
            setMessage('Kein aktiver Premium-Zugang gefunden.');
          }
        } else {
          const product = action === 'pass' ? offer?.pass : offer?.annual;
          if (await product?.purchase()) {
            setOffer(null);
            setConfirmed(true);
            await refresh();
          } else {
            setMessage('Der Store hat deinen Kauf noch nicht bestätigt.');
          }
        }
      }
    } catch (error) {
      setMessage((error as { userCancelled?: boolean })?.userCancelled
        ? 'Kauf abgebrochen.' : 'Der Store ist gerade nicht erreichbar. Bitte versuche es erneut.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={[styles.panel, { backgroundColor: colors.soft }]}>
      <Pressable accessibilityRole={available ? 'button' : 'text'} disabled={!available || busy}
        accessibilityState={{ expanded }} onPress={() => {
          setExpanded(!expanded);
          if (!expanded && !active && !confirmed) void run('load');
        }} style={styles.row}>
        <Feather name={active ? 'check-circle' : 'compass'} size={22} color={colors.accent} />
        <View style={{ flex: 1, gap: 4 }}>
          <Text style={[styles.title, { color: colors.text }]}>{title}</Text>
          {passEnd && <Text style={{ color: colors.secondary }}>Gültig bis {passEnd} Uhr · Endet automatisch</Text>}
          {!active && <Text style={{ color: colors.secondary }}>Jeden Monat neu · Nur Treffer zählen</Text>}
          {available && !expanded && <Text style={[styles.link, { color: colors.accent }]}>
            {passEnd ? 'Passdetails' : active ? 'Abo verwalten' : 'Premium entdecken'}
          </Text>}
        </View>
        {available && <Feather name={expanded ? 'chevron-up' : 'chevron-down'} size={20} color={colors.accent} />}
      </Pressable>
      <Modal visible={!!(expanded && available)} animationType="slide" presentationStyle="pageSheet"
        onRequestClose={() => setExpanded(false)}>
        <SafeAreaView edges={['bottom']} style={{ flex: 1, backgroundColor: colors.background }}>
          <ScrollView contentContainerStyle={styles.sheet}>
            <View style={styles.toolbar}>
              <Text style={styles.eyebrow}>TOURENAUTOMATIK</Text>
              <Pressable accessibilityRole="button" accessibilityLabel="Schließen" onPress={() => setExpanded(false)}
                style={styles.close}><Feather name="x" size={22} color={colors.text} /></Pressable>
            </View>
            <View style={styles.hero}>
              <Svg width="100%" height="100%" viewBox="0 0 360 112" preserveAspectRatio="xMidYMax slice">
                <Circle cx="249" cy="38" r="26" fill="#F6C66E" />
                <Path fill="#B5C9B0" d="M0 56 L59 32 L105 49 L170 20 L235 53 L304 34 L360 51 V112 H0Z" />
                <Path fill="#749C80" d="M0 43 Q56 40 127 72 Q190 94 278 48 Q314 31 360 28 V112 H0Z" />
                <Path fill="#386F54" d="M0 56 Q59 53 130 81 T280 74 L360 47 V112 H0Z" />
                <Path fill="#204E39" d="M0 72 Q54 64 145 94 Q221 110 360 63 V112 H0Z" />
                <Path fill="#F5E4BD" d="M211 70 Q160 78 193 84 Q238 92 161 112 H124 Q214 94 185 87 Q150 79 211 70" />
                {[18, 45, 70, 303, 330, 350].map((x, i) => (
                  <Path key={x} fill="#204E39" transform={`translate(${x} ${i % 2 ? 20 : 39})`}
                    d="M0 0 L-11 24 H-6 L-16 41 H-10 L-21 61 H21 L10 41 H16 L6 24 H11Z" />
                ))}
              </Svg>
            </View>
            <Text accessibilityRole="header" style={styles.heading}>{active ? title : 'Unbegrenzt planen'}</Text>
            {passEnd && <Text style={styles.body}>Gültig bis {passEnd} Uhr · Endet automatisch</Text>}
        {confirmed && !active && <>
          <Text>Der Store hat Premium bestätigt. Dein Zugang wird aktualisiert.</Text>
          <PlannerButton title="Status aktualisieren" secondary onPress={() => void refresh()} />
        </>}
        {!active && !confirmed && <>
          <Text style={styles.body}>Finde so viele Touren, wie du möchtest. Für dich allein oder mit deiner Gruppe.</Text>
          <View accessibilityRole="radiogroup" style={styles.options}>
            {(['annual', 'pass'] as const).map(id => {
              const item = offer?.[id];
              if (!item) return null;
              const checked = id === plan;
              const annual = id === 'annual';
              return (
                <Pressable key={id} accessibilityRole="radio" accessibilityState={{ checked, disabled: busy }}
                  disabled={busy} onPress={() => setPlan(id)}
                  style={[styles.card, checked && styles.selected]}>
                  <View style={styles.cardRow}>
                    <Feather name={checked ? 'check-circle' : 'circle'} size={21}
                      color={checked ? colors.accent : '#829084'} />
                    <Text style={styles.name}>{annual ? 'Jahresabo' : 'Urlaubspass'}</Text>
                    <Text style={styles.price}>{item.price}</Text>
                  </View>
                  <Text style={styles.detail}>{annual ? 'Pro Jahr · Verlängert sich automatisch' : 'Einmalig · 14 Tage ab Kauf'}</Text>
                </Pressable>
              );
            })}
          </View>
          {selected && <>
            <Text style={styles.terms}>{plan === 'annual'
              ? 'Jährliche Verlängerung, bis du im Store kündigst.'
              : 'Gilt sofort ab Kauf und endet nach 14 Tagen automatisch.'}</Text>
            <PlannerButton title={plan === 'annual' ? `Für ${selected.price} pro Jahr abonnieren` : `Einmalig für ${selected.price} kaufen`}
              disabled={busy} onPress={() => void run(plan === 'annual' ? 'purchase' : 'pass')} />
          </>}
          {isTestStore() && <Text style={styles.test}>Test Store · Euro-Vorschau · Keine Abbuchung</Text>}
        </>}
        {active && !passEnd && <PlannerButton title="Abo verwalten" secondary disabled={busy} onPress={() => void run('manage')} />}
        <Pressable style={{alignSelf: 'center'}} accessibilityRole="button" disabled={busy} onPress={() => void run('restore')}>
          <Text style={styles.link}>Käufe wiederherstellen</Text>
        </Pressable>
        {busy && <ActivityIndicator color={colors.accent} />}
        {!!message && <Text accessibilityLiveRegion="polite">{message}</Text>}
        <View style={[styles.row, { justifyContent: 'center' }]}>
          <Link style={styles.link} href={'/legal/privacy' as never}>Datenschutz</Link>
          <Link style={styles.link} href={'/legal/terms' as never}>Nutzungshinweise</Link>
        </View>
          </ScrollView>
        </SafeAreaView>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  sheet: { paddingHorizontal: 22, paddingBottom: 20, paddingTop: 10, gap: 12, maxWidth: 520, width: '100%', alignSelf: 'center' },
  toolbar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  close: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  eyebrow: { color: '#38694e', letterSpacing: 1.8, fontWeight: '700', fontSize: 12 },
  hero: { height: 108, borderRadius: 20, overflow: 'hidden', backgroundColor: '#e5ece0' },
  heading: { color: '#183d2b', fontWeight: '700', fontSize: 30, letterSpacing: -0.8, marginTop: 3 },
  options: { gap: 10, marginTop: 5 },
  card: { padding: 16, borderRadius: 18, backgroundColor: 'white', borderWidth: 2, borderColor: '#dedfd8', gap: 6 },
  selected: { backgroundColor: '#e6f0e5', borderColor: '#2e6b4b' },
  cardRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 10 },
  name: { fontSize: 18, fontWeight: '700', color: '#1e2a1e', flexGrow: 1 },
  price: { fontSize: 22, fontWeight: '700', color: '#183d2b', fontVariant: ['tabular-nums'] },
  detail: { fontSize: 14, lineHeight: 20, color: '#48594b', paddingLeft: 31 },
  terms: { fontSize: 14, lineHeight: 20, color: '#48594b', textAlign: 'center' },
  test: { fontSize: 12, color: '#596553', textAlign: 'center' },
  panel: { borderRadius: 18, padding: 16, gap: 14 },
  row: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 12 },
  title: { fontWeight: '700', fontSize: 16, color: '#1e2a1e' },
  body: { fontSize: 16, lineHeight: 23, color: '#48594b' },
  link: { fontSize: 15, fontWeight: '600', color: '#2e6b4b', paddingVertical: 6 },
});
