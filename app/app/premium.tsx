import Feather from '@expo/vector-icons/Feather';
import { useQuery } from '@tanstack/react-query';
import { Link, useRouter } from 'expo-router';
import React, { useState } from 'react';
import { ActivityIndicator, Linking, Platform, Pressable, Text, View } from 'react-native';

import { SignInRequiredScreen } from '@/components/auth-locked-state';
import { PageButton, PageCard, PageShell } from '@/components/page-shell';
import { themedStyles, useTheme } from '@/hooks/use-theme';
import { useAuth, useIdTokenClaims } from '@/lib/auth';
import { triggerHaptic } from '@/lib/haptics-preferences';
import { formatPassEnd, usePremiumStatus } from '@/lib/premium';
import {
  canPurchase, getSubscriptionManagementUrl, isTestStore, loadPremiumOffers, restorePurchases, type PremiumPlan,
} from '@/lib/revenuecat';

const PLANS: Record<PremiumPlan, { name: string; term: string; detail: string }> = {
  annual: {
    name: 'Jahresabo', term: 'pro Jahr',
    detail: 'Verlängert sich jedes Jahr automatisch, bis du es im Store kündigst.',
  },
  pass: {
    name: 'Urlaubspass', term: 'einmalig',
    detail: 'Gilt 14 Tage ab dem Kauf und endet von selbst. Kein Abo.',
  },
};

export default function PremiumScreen() {
  const styles = useStyles();
  const { buddy } = useTheme();
  const router = useRouter();
  const { isAuthenticated, isOffline } = useAuth();
  const { sub: userId } = useIdTokenClaims<{ sub?: string }>() ?? {};
  const { data: status, isError, isFetchedAfterMount, isFetching, refetch } = usePremiumStatus();
  const [chosen, setChosen] = useState<PremiumPlan>('annual');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  // Bought in the store or waiting for its payment, but the server does not know it yet.
  const [bought, setBought] = useState(false);
  const active = !!status?.premium;
  // Never offer something to an account that may have paid already. After an error the status is an old one.
  const unconfirmed = !!status?.unconfirmed || isError;
  const forSale = !!status?.enabled && isFetchedAfterMount && !active && !unconfirmed && !bought && !!status.purchasesReady && canPurchase();
  const offers = useQuery({
    queryKey: ['premium-offers', userId],
    queryFn: loadPremiumOffers,
    enabled: forSale && isAuthenticated && !isOffline,
    gcTime: 0,
    staleTime: 0,
    retry: false,
  });

  if (!isAuthenticated) {
    return <SignInRequiredScreen
      body="Melde dich an, um Premium für dein Konto anzusehen."
      fallbackHref="/(tabs)/profile"
      onSignIn={() => router.push('/login' as never)}
      showBack
      title="Premium gehört zu deinem Konto"
    />;
  }

  if (!status?.enabled || (!isFetchedAfterMount && !isOffline)) {
    return <PageShell title="Premium">
      <PageCard>
        {isOffline ? <Text style={styles.text}>Für diese Seite brauchst du eine Internetverbindung.</Text>
          : status && isFetchedAfterMount ? <Text style={styles.text}>Diese Seite ist gerade nicht verfügbar.</Text>
            : isError ? <>
              <Text accessibilityRole="alert" style={styles.text}>Der Stand deines Kontos konnte nicht geladen werden.</Text>
              <PageButton disabled={isFetching} label="Erneut versuchen" onPress={() => void refetch()} />
            </> : <ActivityIndicator accessibilityLabel="Premium wird geladen" color={buddy.primary} />}
      </PageCard>
    </PageShell>;
  }

  const available = (['annual', 'pass'] as const).filter((plan) => offers.data?.[plan]);
  const plan = available.includes(chosen) ? chosen : available[0];
  const offer = plan ? offers.data?.[plan] : null;

  async function run(action: () => Promise<string>) {
    if (busy) return;
    setBusy(true);
    setMessage('');
    try {
      setMessage(await action());
    } catch {
      setMessage('Der Store ist gerade nicht erreichbar. Bitte versuche es erneut.');
    } finally {
      setBusy(false);
    }
  }
  const buy = () => run(async () => {
    const result = await offer!.buy();
    if (result === 'cancelled') return 'Kauf abgebrochen. Es wurde nichts abgebucht.';
    setBought(true);
    if (result === 'pending') return 'Der Kauf wartet noch auf eine Bestätigung im Store. Danach wird Premium freigeschaltet.';
    const { data } = await refetch();
    if (!data?.premium) return 'Danke für deinen Kauf! Die Freischaltung dauert noch einen Moment.';
    void triggerHaptic('success');
    return 'Danke für deinen Kauf! Premium ist jetzt aktiv.';
  });
  const restore = () => run(async () => {
    await restorePurchases();
    const { data, isError: failed } = await refetch();
    if (data?.premium && !failed) return 'Premium ist für dein Konto aktiv.';
    return failed || !data || data.unconfirmed
      ? 'Premium kann gerade nicht geprüft werden. Bitte versuche es später erneut.'
      : 'Es wurde kein laufender Kauf gefunden.';
  });
  const manage = () => run(async () => {
    const url = await getSubscriptionManagementUrl();
    if (!url) return 'Verwalte dein Abo in dem Store, in dem du es abgeschlossen hast.';
    await Linking.openURL(url);
    return '';
  });

  const waiting = !active && (bought || unconfirmed);
  const primary = waiting
    ? <PageButton disabled={busy || isFetching || isOffline} label="Status aktualisieren" onPress={() => void refetch()} />
    : forSale && offer
      ? <PageButton
          disabled={busy || isOffline}
          label={plan === 'annual' ? `Für ${offer.price} pro Jahr abonnieren` : `Einmalig für ${offer.price} kaufen`}
          onPress={() => void buy()} />
      : forSale && offers.isFetched
        ? <PageButton disabled={offers.isFetching || isOffline} label="Angebote erneut laden" onPress={() => void offers.refetch()} />
        : forSale ? null
          : <PageButton label="Runde planen" onPress={() => router.dismissTo('/tours/automatic' as never)} />;

  return <PageShell
    eyebrow="Tourenautomatik"
    footer={<View style={styles.links}>
      <Link href={'/legal/privacy' as never} style={styles.link}>Datenschutz</Link>
      <Link href={'/legal/terms' as never} style={styles.link}>Nutzungshinweise</Link>
    </View>}
    subtitle={active ? undefined : 'Plane so viele Runden, wie du möchtest, direkt ab deinem Standort.'}
    title="Premium">
    <PageCard style={active && styles.activeCard}>
      <View style={styles.row}>
        <Feather color={buddy.icon} name={active ? 'check-circle' : 'compass'} size={22} />
        <View style={styles.fill}>
          <Text style={styles.cardTitle}>
            {status.kind === 'pass' ? 'Dein Urlaubspass ist aktiv' : active ? 'Dein Premium ist aktiv' : 'Du nutzt die kostenlose Version'}
          </Text>
          <Text style={styles.text}>
            {active && status.passExpiresAt ? `Gültig bis ${formatPassEnd(status.passExpiresAt)}. Er endet von selbst.`
              : active ? 'Laufzeit und Verlängerung findest du in deinem Store.'
                : unconfirmed ? 'Premium kann gerade nicht geprüft werden. Falls du es gekauft hast, versuche es gleich noch einmal.'
                  : `Noch ${status.remaining} von ${status.limit} Berechnungen in diesem Monat.`}
          </Text>
        </View>
      </View>
    </PageCard>

    <PageCard>
      <Text accessibilityRole="header" style={styles.cardTitle}>In Premium enthalten</Text>
      <Benefit icon="repeat" title="Touren finden ohne Monatslimit"
        text={`Kostenlos sind ${status.limit} Berechnungen im Monat. Es zählen nur Suchen mit Ergebnis.`} />
      <Benefit icon="navigation" title="Anfahrt ab deinem Standort"
        text="Autofahrt zum Parkplatz und zurück, mit Fahrzeit und Strecke. Kostenlos beginnt die Runde am nächsten passenden Parkplatz." />
    </PageCard>

    {forSale ? <View accessibilityLabel="Angebot wählen" accessibilityRole="radiogroup" style={styles.plans}>
      {offers.isFetching && !available.length ? <ActivityIndicator accessibilityLabel="Angebote werden geladen" color={buddy.primary} /> : null}
      {!offers.isFetching && !available.length ? <Text accessibilityRole="alert" style={styles.text}>
        Die Angebote sind gerade nicht verfügbar.
      </Text> : null}
      {available.map((id) => {
        const checked = id === plan;
        return <Pressable
          key={id}
          accessibilityRole="radio"
          accessibilityState={{ checked, disabled: busy }}
          aria-checked={checked}
          disabled={busy}
          onPress={() => setChosen(id)}
          style={[styles.plan, checked && styles.planChecked]}>
          <View style={styles.planHead}>
            <Feather color={checked ? buddy.accent : buddy.hint} name={checked ? 'check-circle' : 'circle'} size={22} />
            <Text style={[styles.cardTitle, styles.planName]}>{PLANS[id].name}</Text>
            <Text style={styles.price}>{`${offers.data?.[id]?.price} ${PLANS[id].term}`}</Text>
          </View>
          <Text style={styles.text}>{PLANS[id].detail}</Text>
        </Pressable>;
      })}
      {isTestStore() ? <Text style={styles.hint}>Test Store: Es wird nichts abgebucht.</Text> : null}
    </View> : !active && !waiting ? <Text style={styles.text}>
      {Platform.OS === 'web'
        ? 'Kaufen kannst du Premium in der App für iPhone, iPad und Android. Es gilt danach auch hier.'
        : 'Käufe sind gerade nicht möglich.'}
    </Text> : null}

    {message ? <Text accessibilityLiveRegion="polite" accessibilityRole="alert" style={styles.message}>{message}</Text> : null}
    {isOffline ? <Text style={styles.hint}>Dafür brauchst du eine Internetverbindung.</Text> : null}
    {primary}
    {busy ? <ActivityIndicator accessibilityLabel="Bitte warten" color={buddy.primary} /> : null}
    {status.kind === 'annual' && canPurchase()
      ? <PageButton disabled={busy || isOffline} label="Abo verwalten" onPress={() => void manage()} variant="secondary" /> : null}
    {status.purchasesReady && canPurchase()
      ? <PageButton disabled={busy || isOffline} label="Käufe wiederherstellen" onPress={() => void restore()} variant="secondary" /> : null}

    <PageCard>
      <Text accessibilityRole="header" style={styles.cardTitle}>Bleibt kostenlos</Text>
      <Text style={styles.text}>Stempeln, Karte, Freunde und Gruppenvergleich, selbst geplante Touren, GPX-Export und Offline-Daten.</Text>
      <Text style={styles.text}>Gespeicherte Touren behältst du immer, auch wenn Premium endet.</Text>
    </PageCard>
  </PageShell>;
}

function Benefit({ icon, title, text }: { icon: React.ComponentProps<typeof Feather>['name']; title: string; text: string }) {
  const styles = useStyles();
  const { buddy } = useTheme();
  return <View style={styles.row}>
    <Feather color={buddy.icon} name={icon} size={22} />
    <View style={styles.fill}>
      <Text style={styles.benefitTitle}>{title}</Text>
      <Text style={styles.text}>{text}</Text>
    </View>
  </View>;
}

const useStyles = themedStyles(({ buddy }) => ({
  fill: { flex: 1, gap: 4 },
  row: { flexDirection: 'row', gap: 14 },
  activeCard: { backgroundColor: buddy.selected },
  cardTitle: { fontSize: 16, lineHeight: 22, fontWeight: '700', color: buddy.cardTitle },
  benefitTitle: { fontSize: 15, lineHeight: 21, fontWeight: '600', color: buddy.cardTitle },
  text: { fontSize: 15, lineHeight: 23, color: buddy.body },
  hint: { fontSize: 13, lineHeight: 20, color: buddy.hint },
  message: { fontSize: 15, lineHeight: 23, fontWeight: '600', color: buddy.titleText },
  plans: { gap: 12 },
  plan: { padding: 18, borderRadius: 24, borderWidth: 2, borderColor: buddy.border, backgroundColor: buddy.card, gap: 8 },
  planChecked: { borderColor: buddy.accent, backgroundColor: buddy.selected },
  planHead: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 10 },
  planName: { flexGrow: 1 },
  price: { fontSize: 16, lineHeight: 22, fontWeight: '700', color: buddy.titleText, fontVariant: ['tabular-nums'] },
  links: { flexDirection: 'row', flexWrap: 'wrap', gap: 16 },
  link: { color: buddy.link, fontSize: 14, textDecorationLine: 'underline', paddingVertical: 14 },
}));
