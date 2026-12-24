import { render, screen } from '@testing-library/react-native';
import React from 'react';

import StampBookletsScreen from '@/app/booklets';
import type { StampBooklet } from '@/lib/api';

const booklet = (ID: string, name: string, isPrimary = false): StampBooklet => ({ ID, name, isPrimary, visitedCount: 1, totalCount: 222 });
let mockBooklets: StampBooklet[] = [];

jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn() }) }));
jest.mock('expo-crypto', () => ({ randomUUID: () => 'booklet' }));
jest.mock('@tanstack/react-query', () => ({ useQueryClient: () => ({ invalidateQueries: jest.fn() }) }));
jest.mock('@/components/auth-locked-state', () => ({ SignInRequiredScreen: () => null }));
jest.mock('@/lib/api', () => ({ createStampBooklet: jest.fn() }));
jest.mock('@/lib/auth', () => ({ useAuth: () => ({ canPerformWrites: true, isAuthenticated: true }) }));
jest.mock('@/lib/queries', () => ({
  useAuthorizedRequest: () => jest.fn(),
  useStampBookletsQuery: () => ({ data: mockBooklets, refetch: jest.fn() }),
}));

test('presents further booklets as optional and hides the role of a single booklet', async () => {
  mockBooklets = [booklet('first', 'Mein Stempelheft', true)];
  await render(<StampBookletsScreen />);
  expect(screen.getByText(/Ein Heft reicht völlig aus/)).toBeTruthy();
  expect(screen.queryByText(/Primärheft/)).toBeNull();
});

test('marks the primary booklet once there are several', async () => {
  mockBooklets = [booklet('first', 'Mein Stempelheft', true), booklet('second', 'Heft mit Mia')];
  await render(<StampBookletsScreen />);
  expect(screen.getAllByText('Primärheft')).toHaveLength(1);
  expect(screen.queryByText(/Ein Heft reicht/)).toBeNull();
});
