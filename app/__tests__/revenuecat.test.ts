import { Platform } from 'react-native';
import Purchases from 'react-native-purchases';
import { getPremiumStatus, loadPremiumOffers, restorePremium } from '@/lib/revenuecat';

let mockUser = 'alice';
jest.mock('@/lib/supabase', () => ({
  getSupabase: () => ({ auth: { getSession: async () => ({
    data: { session: mockUser ? { user: { id: mockUser } } : null },
  }) } }),
}));
jest.mock('react-native-purchases', () => ({
  __esModule: true, default: {
  isConfigured: jest.fn(), configure: jest.fn(), getAppUserID: jest.fn(), logIn: jest.fn(),
  getOfferings: jest.fn(), getCustomerInfo: jest.fn(), restorePurchases: jest.fn(),
  purchasePackage: jest.fn(),
  },
}));

const store = jest.mocked(Purchases);
const active = { entitlements: { active: { premium: {} } } };
const annual = { product: { priceString: '8,99 €' } };

beforeEach(() => {
  jest.resetAllMocks();
  delete process.env.EXPO_PUBLIC_REVENUECAT_TEST_API_KEY;
  mockUser = 'alice';
  process.env.EXPO_PUBLIC_REVENUECAT_IOS_API_KEY = 'test';
  store.getOfferings.mockResolvedValue({ current: { annual } } as never);
});

test('requires a key and a signed-in user', async () => {
  expect(Platform.OS).toBe('ios');
  mockUser = '';
  await expect(getPremiumStatus()).rejects.toThrow('anmelden');
  delete process.env.EXPO_PUBLIC_REVENUECAT_IOS_API_KEY;
  await expect(loadPremiumOffers()).rejects.toThrow('eingerichtet');
  expect(store.configure).not.toHaveBeenCalled();
});

test('uses the displayed package and checks the resulting entitlement', async () => {
  store.purchasePackage.mockResolvedValue({ customerInfo: active } as never);
  const { annual: offer } = await loadPremiumOffers();
  expect(store.configure).toHaveBeenCalledWith({ apiKey: 'test', appUserID: 'alice' });
  expect(offer?.price).toBe('8,99 €');
  expect(store.purchasePackage).not.toHaveBeenCalled();
  expect(await offer?.purchase()).toBe(true);
  expect(store.purchasePackage).toHaveBeenCalledWith(annual);
});

test('rejects stale offers after account changes', async () => {
  const { annual: offer } = await loadPremiumOffers();
  mockUser = 'bob';
  store.isConfigured.mockResolvedValue(true);
  store.getAppUserID.mockResolvedValue('alice');
  await expect(offer?.purchase()).rejects.toThrow('neu laden');
  expect(store.logIn).toHaveBeenCalledWith('bob');
  expect(store.purchasePackage).not.toHaveBeenCalled();
});

test('restores independently of offer availability', async () => {
  store.getOfferings.mockResolvedValue({ current: null } as never);
  store.getCustomerInfo.mockResolvedValue({ entitlements: { active: {} } } as never);
  store.restorePurchases.mockResolvedValue(active as never);
  expect(await loadPremiumOffers()).toEqual({ annual: null, pass: null });
  expect(await getPremiumStatus()).toBe(false);
  expect(await restorePremium()).toBe(true);
});

test('uses Test Store only in development', async () => {
  process.env.EXPO_PUBLIC_REVENUECAT_TEST_API_KEY = 'test_local';
  process.env.EXPO_PUBLIC_REVENUECAT_IOS_API_KEY = 'appl_example';
  const dev = __DEV__;
  try {
    expect((await loadPremiumOffers()).annual?.price).toBe('7,99 €');
    expect(store.configure).toHaveBeenLastCalledWith({ apiKey: 'test_local', appUserID: 'alice' });
    Reflect.set(globalThis, "__DEV__", false);
    expect((await loadPremiumOffers()).annual?.price).toBe('8,99 €');
    expect(store.configure).toHaveBeenLastCalledWith({ apiKey: 'appl_example', appUserID: 'alice' });
  } finally {
    Reflect.set(globalThis, "__DEV__", dev);
    delete process.env.EXPO_PUBLIC_REVENUECAT_TEST_API_KEY;
  }
});

test('purchases the consumable without requiring an annual entitlement', async () => {
  const pass = { identifier: 'vacation_pass', product: { identifier: 'hwb_vacation_pass', priceString: '2,99 €' } };
  store.getOfferings.mockResolvedValue({ all: { premium: { availablePackages: [pass] } } } as never);
  store.purchasePackage.mockResolvedValue({ productIdentifier: pass.product.identifier } as never);
  const offers = await loadPremiumOffers();
  expect(offers.annual).toBeNull();
  expect(offers.pass?.price).toBe('2,99 €');
  expect(await offers.pass?.purchase()).toBe(true);
  expect(store.purchasePackage).toHaveBeenCalledWith(pass);
});
