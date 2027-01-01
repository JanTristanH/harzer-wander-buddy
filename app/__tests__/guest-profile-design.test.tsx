import React from 'react';
import { render, screen } from '@testing-library/react-native';

import OwnProfileScreen from '@/components/profile/own-profile-screen';

jest.mock('@/components/booklet-scanner', () => ({}));
jest.mock('@/components/profile-view', () => ({}));
jest.mock('@/components/buddy-illustration', () => ({ BuddyIllustration: () => null }));
jest.mock('@/components/legal-links', () => ({ LegalLinks: () => null }));
jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn() }) }));
jest.mock('expo-router/react-navigation', () => ({ useIsFocused: () => true, useScrollToTop: jest.fn() }));
jest.mock('@/lib/auth', () => ({
  useAdminAccess: () => ({}), useAuth: () => ({ isAuthenticated: false }), useIdTokenClaims: () => null,
}));
jest.mock('@/lib/queries', () => ({
  useStampBookletsQuery: () => ({}), usePendingNoticeBadge: () => null, useProfileOverviewQuery: () => ({}),
}));
jest.mock('@/lib/premium', () => ({ usePremiumStatus: () => ({}) }));

// The onboarding promises guests that the profile can change the design.
test('guests can change the design in the locked profile', async () => {
  await render(<OwnProfileScreen />);
  expect(screen.getByRole('radio', { name: 'System' })).toBeChecked();
  expect(screen.getByRole('button', { name: 'Anmelden' })).toBeTruthy();
});
