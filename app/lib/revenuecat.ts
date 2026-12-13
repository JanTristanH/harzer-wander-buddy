import { Platform } from 'react-native';
import type Purchases from 'react-native-purchases';
import type { CustomerInfo, PurchasesPackage } from 'react-native-purchases';

import * as crypto from 'expo-crypto';
import { loadBasicAuthSession } from '@/lib/basic-auth-session';
import { appConfig } from '@/lib/config';
import { getSupabase } from '@/lib/supabase';

function sdkKey() {
  if (__DEV__ && (Platform.OS === 'ios' || Platform.OS === 'android')) {
    const testKey = process.env.EXPO_PUBLIC_REVENUECAT_TEST_API_KEY?.trim();
    if (testKey?.startsWith('test_')) return testKey;
  }
  if (appConfig.authMode === 'basic') return;
  const key = Platform.OS === 'ios' ? process.env.EXPO_PUBLIC_REVENUECAT_IOS_API_KEY?.trim()
    : Platform.OS === 'android' ? process.env.EXPO_PUBLIC_REVENUECAT_ANDROID_API_KEY?.trim() : undefined;
  return key?.startsWith('test_') ? undefined : key;
}

export function subscriptionsEnabled() {
  return !!sdkKey();
}

async function currentUserId() {
  if (__DEV__ && appConfig.authMode === 'basic' && sdkKey()?.startsWith('test_')) {
    const session = await loadBasicAuthSession();
    if (!session) throw new Error('Bitte erneut anmelden.');
    return 'dev-' + await crypto.digestStringAsync(crypto.CryptoDigestAlgorithm.SHA256, session.profile.id);
  }
  const { data, error } = await getSupabase().auth.getSession();
  if (error || !data.session) throw new Error('Bitte erneut anmelden.');
  return data.session.user.id;
}

// RevenueCat uses one shared identity. Keep it stable while the store dialog is open.
let busy = false;
async function withStore<T>(action: (store: typeof Purchases, userId: string) => Promise<T>) {
  const apiKey = sdkKey();
  if (!apiKey) throw new Error('Abos sind hier nicht eingerichtet.');
  if (busy) throw new Error('Ein Store-Vorgang läuft bereits.');
  busy = true;
  try {
    const userId = await currentUserId();
    // Load the native module only after checking platform and configuration.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const store: typeof Purchases = require('react-native-purchases').default;
    if (!(await store.isConfigured())) store.configure({ apiKey, appUserID: userId });
    else if ((await store.getAppUserID()) !== userId) await store.logIn(userId);
    if ((await currentUserId()) !== userId) throw new Error('Konto gewechselt.');
    const result = await action(store, userId);
    if ((await currentUserId()) !== userId) throw new Error('Konto gewechselt.');
    return result;
  } finally {
    busy = false;
  }
}

function hasPremium(info: CustomerInfo) {
  return !!info.entitlements.active.premium;
}

export function loadPremiumOffers() {
  return withStore(async (store, userId) => {
    const offerings = await store.getOfferings();
    const offering = offerings.all?.premium ?? offerings.current;
    const pass = offering?.availablePackages?.find(pkg =>
      pkg.identifier === 'vacation_pass' && pkg.product.identifier === 'hwb_vacation_pass');
    const offer = (pkg?: PurchasesPackage | null) => pkg ? {
      // German preview prices for the simulated Test Store only.
      price: isTestStore() ? (pkg === pass ? '2,99 €' : '7,99 €') : pkg.product.priceString,
      purchase: () => withStore(async (sdk, buyer) => {
        if (buyer !== userId) throw new Error('Angebot bitte neu laden.');
        const result = await sdk.purchasePackage(pkg);
        return pkg === pass ? result.productIdentifier === pkg.product.identifier : hasPremium(result.customerInfo);
      }),
    } : null;
    return { annual: offer(offering?.annual), pass: offer(pass) };
  });
}

export function getPremiumStatus() {
  return withStore(async store => hasPremium(await store.getCustomerInfo()));
}

export function restorePremium() {
  return withStore(async store => hasPremium(await store.restorePurchases()));
}

export function isTestStore() {
  return sdkKey()?.startsWith('test_') === true;
}

export function subscriptionManagementUrl() {
  return withStore(async store => (await store.getCustomerInfo()).managementURL);
}
