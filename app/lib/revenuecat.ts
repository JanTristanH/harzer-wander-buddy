import * as Crypto from 'expo-crypto';
import { Platform } from 'react-native';
import type PurchasesModule from 'react-native-purchases';
import type { PurchasesPackage } from 'react-native-purchases';

import { loadBasicAuthSession } from '@/lib/basic-auth-session';
import { appConfig } from '@/lib/config';
import { getSupabase } from '@/lib/supabase';

// The store only sells and restores. Whether an account has Premium is decided by the server.

export type PremiumPlan = 'annual' | 'pass';
export type PremiumOffer = {
  /** Price as the store states it for this customer. */
  price: string;
  buy: () => Promise<'done' | 'cancelled' | 'pending'>;
};
export type PremiumOffers = Record<PremiumPlan, PremiumOffer | null>;

const isTestKey = (key?: string) => key?.startsWith('test_') === true;

function sdkKey() {
  // The SDK ends a release build that uses a key of the Test Store.
  const testKey = process.env.EXPO_PUBLIC_REVENUECAT_TEST_API_KEY?.trim();
  if (__DEV__ && isTestKey(testKey)) return testKey;
  if (appConfig.authMode === 'basic') return undefined;
  const key = (Platform.OS === 'ios'
    ? process.env.EXPO_PUBLIC_REVENUECAT_IOS_API_KEY
    : process.env.EXPO_PUBLIC_REVENUECAT_ANDROID_API_KEY)?.trim();
  return key && !isTestKey(key) ? key : undefined;
}

export const canPurchase = () => !!sdkKey();
export const isTestStore = () => isTestKey(sdkKey());

/** The same ID as `customerOf` in the backend; never an e-mail address. */
async function currentCustomer() {
  if (appConfig.authMode === 'basic') {
    const session = await loadBasicAuthSession();
    if (!session) throw new Error('Bitte melde dich erneut an.');
    return `dev-${await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, session.profile.id)}`;
  }
  const { data, error } = await getSupabase().auth.getSession();
  if (error || !data.session) throw new Error('Bitte melde dich erneut an.');
  return data.session.user.id;
}

// The SDK has one customer at a time, who must not change while a store dialog is open.
let busy = false;
async function withStore<T>(action: (store: typeof PurchasesModule, customer: string) => Promise<T>) {
  const apiKey = sdkKey();
  if (!apiKey) throw new Error('Käufe sind hier nicht eingerichtet.');
  if (busy) throw new Error('Ein Vorgang im Store läuft bereits.');
  busy = true;
  try {
    const customer = await currentCustomer();
    // Loaded with the first use: nobody else needs the store.
    const store: typeof PurchasesModule = require('react-native-purchases').default;
    if (!(await store.isConfigured())) store.configure({ apiKey, appUserID: customer });
    else if ((await store.getAppUserID()) !== customer) await store.logIn(customer);
    // A purchase must not go to the previous account.
    if ((await currentCustomer()) !== customer) throw new Error('Das Konto wurde gewechselt.');
    return await action(store, customer);
  } finally {
    busy = false;
  }
}

export function loadPremiumOffers(): Promise<PremiumOffers> {
  return withStore(async (store, customer) => {
    const offerings = await store.getOfferings();
    // Any other offering could sell something the server does not accept.
    const offering = offerings.all.premium;
    const offer = (item?: PurchasesPackage | null): PremiumOffer | null => item ? {
      price: item.product.priceString,
      buy: () => withStore(async (current, buyer) => {
        if (buyer !== customer) throw new Error('Das Konto wurde gewechselt.');
        try {
          await current.purchasePackage(item);
          return 'done';
        } catch (error) {
          const { code } = error as { code?: string };
          if (code === current.PURCHASES_ERROR_CODE.PURCHASE_CANCELLED_ERROR) return 'cancelled';
          if (code === current.PURCHASES_ERROR_CODE.PAYMENT_PENDING_ERROR) return 'pending';
          throw error;
        }
      }),
    } : null;
    return {
      annual: offer(offering?.annual),
      pass: offer(offering?.availablePackages.find(({ identifier }) => identifier === 'vacation_pass')),
    };
  });
}

export function restorePurchases() {
  return withStore(async (store) => { await store.restorePurchases(); });
}

/** Page of the store where the subscription can be cancelled, if it is known. */
export function getSubscriptionManagementUrl() {
  return withStore(async (store) => (await store.getCustomerInfo()).managementURL);
}
