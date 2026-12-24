import React from 'react';
import { render } from '@testing-library/react-native';
import { ThemeBookletsView } from '@/components/theme-booklets-view';
import type { ThemeCatalogItem } from '@/lib/api';
const collection: ThemeCatalogItem = {
  ID: 'theme', code: 'grenzweg', edition: '20+3', name: 'Harzer Grenzweg', kind: 'booklet', badgeId: 'border',
  sourceUrl: 'https://example.org/source', rulesNote: 'Regeln der gewählten Ausgabe.', expectedStampCount: 2, collectedCount: 1,
  requiredCount: 2, requiredCollected: 1, optionalCollected: 0, minimumOptionalCount: 0, regularVisitTarget: 0, regularVisited: 1, complete: false,
  stamps: [
    { stampId: 'regular', number: '1', name: 'Eckertalsperre', stampType: 'regular', required: true, visited: true },
    { stampId: 'special', number: '9901', name: 'Jungborn', stampType: 'special', required: true, visited: false },
  ],
};
test('keeps cached collections visible when refreshing fails', async () => {
  const view = await render(<ThemeBookletsView collections={[collection]} error="Aktualisierung fehlgeschlagen" onStampPress={() => {}} onRefresh={() => {}} />);
  expect(view.getByText('Harzer Grenzweg')).toBeTruthy();
  expect(view.getByRole('alert')).toBeTruthy();
});
