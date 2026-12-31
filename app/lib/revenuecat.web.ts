import type { PremiumOffers } from './revenuecat';

// Premium is sold in the stores only; this keeps their SDK out of the web app.
export type { PremiumOffer, PremiumOffers, PremiumPlan } from './revenuecat';

const unavailable = () => Promise.reject(new Error('Käufe sind nur in der App möglich.'));

export const canPurchase = () => false;
export const isTestStore = () => false;
export const loadPremiumOffers = (): Promise<PremiumOffers> => unavailable();
export const restorePurchases = (): Promise<void> => unavailable();
export const getSubscriptionManagementUrl = (): Promise<string | null> => unavailable();
