import { Platform } from 'react-native';

import { canPurchase, isTestStore, loadPremiumOffers, restorePurchases } from '@/lib/revenuecat';

let mockUserId: string | null = 'user-a';
let mockAuthMode = 'sso';
const mockCustomers: string[] = [];
const mockPurchase = jest.fn();
const mockCode = { PURCHASE_CANCELLED_ERROR: '1', PAYMENT_PENDING_ERROR: '20' };
const mockOffering = {
  annual: { product: { priceString: '7,99 €' } },
  availablePackages: [{ identifier: 'vacation_pass', product: { priceString: '2,99 €' } }],
};
const mockStore = {
  PURCHASES_ERROR_CODE: mockCode,
  isConfigured: async () => mockCustomers.length > 0,
  getAppUserID: async () => mockCustomers.at(-1),
  configure: jest.fn(({ appUserID }: { appUserID: string }) => { mockCustomers.push(appUserID); }),
  logIn: jest.fn(async (id: string) => { mockCustomers.push(id); }),
  getOfferings: async () => ({ all: { premium: mockOffering }, current: null }),
  purchasePackage: (item: unknown) => mockPurchase(item),
  restorePurchases: jest.fn(async () => {}),
};
jest.mock('react-native-purchases', () => ({ __esModule: true, get default() { return mockStore; } }));
jest.mock('@/lib/config', () => ({ appConfig: { get authMode() { return mockAuthMode; } } }));
jest.mock('@/lib/supabase', () => ({
  getSupabase: () => ({ auth: { getSession: async () => ({ data: { session: mockUserId && { user: { id: mockUserId } } } }) } }),
}));
jest.mock('@/lib/basic-auth-session', () => ({ loadBasicAuthSession: async () => ({ profile: { id: 'user@example.test' } }) }));
jest.mock('expo-crypto', () => ({
  CryptoDigestAlgorithm: { SHA256: 'SHA-256' }, digestStringAsync: async (_: string, value: string) => `hash-of-${value.length}`,
}));

const setKeys = (ios?: string, test?: string) => {
  process.env.EXPO_PUBLIC_REVENUECAT_IOS_API_KEY = ios ?? '';
  process.env.EXPO_PUBLIC_REVENUECAT_TEST_API_KEY = test ?? '';
};

beforeEach(() => {
  Platform.OS = 'ios';
  mockUserId = 'user-a';
  mockAuthMode = 'sso';
  mockCustomers.length = 0;
  jest.clearAllMocks();
  mockPurchase.mockReset();
  setKeys('appl_key');
});

test('without a key nothing can be bought', async () => {
  setKeys();
  expect(canPurchase()).toBe(false);
  await expect(loadPremiumOffers()).rejects.toThrow('nicht eingerichtet');
});

test('the Test Store is only used in development builds, where a release build would crash', () => {
  setKeys(undefined, 'test_key');
  expect(isTestStore()).toBe(true);
  setKeys('test_key');
  expect(canPurchase()).toBe(false);
  setKeys('appl_key', 'test_key');
  const global = globalThis as unknown as { __DEV__: boolean };
  global.__DEV__ = false;
  try {
    expect(isTestStore()).toBe(false);
    expect(canPurchase()).toBe(true);
  } finally {
    global.__DEV__ = true;
  }
});

test('offers carry the prices of the store', async () => {
  const offers = await loadPremiumOffers();
  expect([offers.annual?.price, offers.pass?.price]).toEqual(['7,99 €', '2,99 €']);
});

test('a cancelled and a waiting purchase are no errors, others are', async () => {
  const { pass } = await loadPremiumOffers();
  mockPurchase.mockResolvedValueOnce({});
  await expect(pass!.buy()).resolves.toBe('done');
  expect(mockPurchase).toHaveBeenCalledWith(mockOffering.availablePackages[0]);
  mockPurchase.mockRejectedValueOnce({ code: '1' });
  await expect(pass!.buy()).resolves.toBe('cancelled');
  mockPurchase.mockRejectedValueOnce({ code: '20' });
  await expect(pass!.buy()).resolves.toBe('pending');
  mockPurchase.mockRejectedValueOnce({ code: '10' });
  await expect(pass!.buy()).rejects.toEqual({ code: '10' });
});

test('after an account change nothing is bought for the previous account', async () => {
  const { annual } = await loadPremiumOffers();
  mockUserId = 'user-b';
  await expect(annual!.buy()).rejects.toThrow('Konto wurde gewechselt');
  expect(mockPurchase).not.toHaveBeenCalled();
  await restorePurchases();
  expect(mockCustomers).toEqual(['user-a', 'user-b']);
  mockUserId = null;
  await expect(restorePurchases()).rejects.toThrow('erneut an');
});

test('only one action runs in the store at a time', async () => {
  const { annual } = await loadPremiumOffers();
  let finish = () => {};
  mockPurchase.mockReturnValue(new Promise<void>((resolve) => { finish = resolve; }));
  const first = annual!.buy();
  await expect(annual!.buy()).rejects.toThrow('läuft bereits');
  finish();
  await expect(first).resolves.toBe('done');
});

test('a local account never sends its e-mail address to the store', async () => {
  mockAuthMode = 'basic';
  setKeys('appl_key');
  expect(canPurchase()).toBe(false);
  setKeys(undefined, 'test_key');
  await loadPremiumOffers();
  expect(mockCustomers).toEqual(['dev-hash-of-17']);
});
