import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { isSpecialStamp, matchesStampTheme, matchesStampType, regularStampCounts, stampThemeLabels, stampThemes } from '@/lib/stamp-catalog';
import { StampCatalogInfo } from '@/components/stamp-catalog-info';
import { AdminSpecialStampsPanel, isTrustedSourceUrl, unlocatedReason } from '@/components/admin-special-stamps-panel';
import { Linking } from 'react-native';
import { initializeSpecialStamps, type Stampbox } from '@/lib/api';
import { isMapStampVisible, MAP_DETAIL_LONGITUDE_DELTA } from '@/lib/map-stamp-visibility';

const mockAuth = { accessToken: 'test-only', isOffline: false, canPerformWrites: true };
const mockInvalidate = jest.fn();
jest.mock('@/lib/auth', () => ({ useAuth: () => mockAuth }));
jest.mock('@tanstack/react-query', () => ({ useQueryClient: () => ({ invalidateQueries: mockInvalidate }) }));
jest.mock('@/lib/api', () => ({ initializeSpecialStamps: jest.fn() }));
const mockPush = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush }) }));
const stamp = (input: Partial<Stampbox>): Stampbox => ({ ID: 'stamp', number: '12', name: 'Stempel', ...input });

test('specials and relocated duplicates cannot inflate regular progress; explicit special type takes priority', () => {
  const regular = stamp({ hasVisited: true });
  const special = stamp({ ID: 'special', number: '12', stampType: 'special', catalogKey: 'special-test', hasVisited: true });
  expect(regularStampCounts([regular, { ...regular, ID: 'relocated' }, special, stamp({ number: '13' })])).toEqual({ total: 2, visited: 1 });
  expect(isSpecialStamp(special)).toBe(true);
  expect(isSpecialStamp(stamp({ number: '9901' }))).toBe(true);
  expect(matchesStampType(special, 'regular')).toBe(false);
  expect(matchesStampType(special, 'special')).toBe(true);
  expect(stampThemes(stamp({ number: '59' }))).toEqual([]);
  expect(stampThemes(stamp({ themeKeys: 'invalid' }))).toEqual([]);
});

test('regular badge trail stamps match their theme without stored theme keys and keep their other themes', () => {
  // Production rows of regular stamps have no themeKeys, so the bundled mapping decides.
  const numbersFor = (theme: string) => Array.from({ length: 222 }, (_, i) => i + 1)
    .filter(number => matchesStampTheme(stamp({ number: String(number), themeKeys: undefined }), theme));
  expect(numbersFor('hexen-stieg')).toEqual([9, 13, 17, 22, 40, 41, 42, 52, 60, 62, 63, 69, 123, 128, 133, 136, 137, 140, 155, 178]);
  expect(numbersFor('grenzweg')).toEqual([1, 2, 3, 4, 9, 10, 11, 18, 19, 46, 90, 136, 156, 159, 164, 165, 166, 167, 168, 170]);
  expect(stampThemes(stamp({ number: '166' }))).toEqual(['grenzweg', 'karstwanderweg']);
  expect(stampThemeLabels['hexen-stieg']).toBe('Hexen-Stieg');
});

test('map default hides specials at overview zoom and reveals them only at parking detail level or by explicit choice', () => {
  const overview = { special: true, type: 'auto' as const, longitudeDelta: 0.42 };
  expect(isMapStampVisible(overview)).toBe(false);
  expect(isMapStampVisible({ ...overview, special: false })).toBe(true);
  expect(isMapStampVisible({ ...overview, longitudeDelta: MAP_DETAIL_LONGITUDE_DELTA })).toBe(false);
  expect(isMapStampVisible({ ...overview, longitudeDelta: 0.1 })).toBe(true);
  expect(isMapStampVisible({ ...overview, type: 'all' })).toBe(true);
  expect(isMapStampVisible({ ...overview, type: 'special' })).toBe(true);
  expect(isMapStampVisible({ ...overview, explicitFilter: true })).toBe(true);
  expect(isMapStampVisible({ ...overview, type: 'regular', longitudeDelta: 0.01, explicitFilter: true })).toBe(false);
});

test('admin preview does not initialize; explicit initialize refreshes data; offline writes are disabled', async () => {
  jest.mocked(initializeSpecialStamps).mockResolvedValue({ preview: true, checkedAt: '2026-11-07', total: 151, existing: 0, created: 0, pending: 151, withoutCoordinates: 27, conflicts: [] });
  const view = await render(<AdminSpecialStampsPanel />);
  await fireEvent.press(screen.getByRole('button', { name: 'Katalog prüfen (Vorschau)' }));
  await waitFor(() => expect(initializeSpecialStamps).toHaveBeenCalledWith('test-only', true));
  await screen.findByText(/151 fehlen/);
  expect(mockInvalidate).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByRole('button', { name: 'Fehlende Sonderstempel in der DB anlegen' }));
  await waitFor(() => expect(initializeSpecialStamps).toHaveBeenCalledWith('test-only', false));
  await waitFor(() => expect(mockInvalidate).toHaveBeenCalled());
  mockAuth.isOffline = true;
  await view.rerender(<AdminSpecialStampsPanel />);
  expect(screen.getByRole('button', { name: 'Fehlende Sonderstempel in der DB anlegen' })).toBeDisabled();
  mockAuth.isOffline = false;
});

test('admin can expand stamps without confirmed map location, open them and see where to find information', async () => {
  const openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
  const source = 'https://www.harzer-wandernadel.de/defektmeldungen/';
  jest.mocked(initializeSpecialStamps).mockResolvedValue({ preview: true, checkedAt: '2026-11-07', total: 151, existing: 150, created: 0, pending: 1, withoutCoordinates: 4,
    conflicts: [{ catalogKey: 'special-9910', name: 'Baumwipfelpfad', existingId: 'legacy' }], unlocated: [
      { catalogKey: 'special-kartoffelhaus-wernigerode', number: 'S', name: 'Kartoffelhaus Wernigerode', locationStatus: 'unverified', availability: 'active', sourceUrl: source, stampId: 'kartoffel-id' },
      { catalogKey: 'special-brandberg-unresolved', number: 'S', name: 'Brandberg', locationStatus: 'unverified', availability: 'unknown', sourceUrl: source, stampId: null },
      { catalogKey: 'special-9910', number: '9910', name: 'Baumwipfelpfad', locationStatus: 'unverified', availability: 'active', sourceUrl: source, stampId: null },
      { catalogKey: 'special-fake', number: 'S', name: 'Fremde Quelle', locationStatus: 'mobile', availability: 'active', sourceUrl: 'http://example.org/x', stampId: 'fake-id' },
    ] });
  await render(<AdminSpecialStampsPanel />);
  await fireEvent.press(screen.getByRole('button', { name: 'Katalog prüfen (Vorschau)' }));
  const toggle = await screen.findByRole('button', { name: '4 Sonderstempel ohne Standort anzeigen' });
  expect(toggle.props.accessibilityState).toMatchObject({ expanded: false });
  await fireEvent.press(toggle);
  expect(screen.getByRole('button', { name: 'Liste ausblenden' }).props.accessibilityState).toMatchObject({ expanded: true });
  expect(screen.getByText(/versionierten Sonderstempel-Katalog, keine aktuelle Aufgabenliste/)).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: 'Kartoffelhaus Wernigerode, Koordinaten nicht bestätigt' }));
  expect(mockPush).toHaveBeenCalledWith('/admin/stamps/kartoffel-id');
  expect(screen.getByRole('button', { name: 'Brandberg, Verfügbarkeit und Standort unklar · Noch nicht in der DB' })).toBeDisabled();
  expect(screen.getByRole('button', { name: '9910 · Baumwipfelpfad, Koordinaten nicht bestätigt · Konflikt mit bestehendem Eintrag' })).toBeDisabled();
  await fireEvent.press(screen.getByRole('link', { name: 'Quelle zu Brandberg öffnen' }));
  expect(openURL).toHaveBeenCalledWith(source);
  openURL.mockClear();
  await fireEvent.press(screen.getByRole('link', { name: 'Quelle zu Fremde Quelle öffnen' }));
  expect(openURL).not.toHaveBeenCalled();
  expect(screen.getByRole('alert')).toHaveTextContent(/keine geprüfte Seite/);
  openURL.mockRejectedValueOnce(new Error('no handler'));
  await fireEvent.press(screen.getByRole('link', { name: 'Quelle zu Brandberg öffnen' }));
  expect(await screen.findByText('Die Quellseite konnte nicht geöffnet werden.')).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: 'Liste ausblenden' }));
  expect(screen.queryByText('Kartoffelhaus Wernigerode')).toBeNull();
  expect(unlocatedReason({ locationStatus: 'mobile', availability: 'active' })).toBe('Mobiler Stempel ohne festen Ort');
  expect(unlocatedReason({ locationStatus: 'unverified', availability: 'withdrawn' })).toBe('Entfallen');
  expect(isTrustedSourceUrl('https://harzer-wandernadel.de/stempelstellen/')).toBe(true);
  expect(isTrustedSourceUrl('https://harzer-wandernadel.de.evil.example/')).toBe(false);
  expect(isTrustedSourceUrl('javascript:alert(1)')).toBe(false);
  openURL.mockRestore();
});

test('legacy theme keys remain special while canonical regular keys still count', () => {
  const regular = stamp({ catalogKey: 'hwn-12', stampType: 'regular', hasVisited: true });
  const legacy = stamp({ ID: 'legacy', number: '12', catalogKey: 'hwn:special:jungborn', hasVisited: true });
  expect(isSpecialStamp(regular)).toBe(false);
  expect(isSpecialStamp(legacy)).toBe(true);
  expect(regularStampCounts([regular, legacy])).toEqual({ total: 1, visited: 1 });
});

test('special stamp info shows no source line even when source data exists', async () => {
  await render(<StampCatalogInfo stamp={stamp({
    ID: 'blankenburg', number: '9901', name: 'Kleines Schloss Blankenburg', stampType: 'special', catalogKey: 'special-9901',
    sourceUrl: 'https://www.harzer-wandernadel.de/stempelstellen/sonderstempel/', sourceCheckedAt: '2026-11-07',
  })} />);
  expect(screen.getByText(/Sonderstempel/)).toBeTruthy();
  expect(screen.queryByText(/Quelle/)).toBeNull();
  expect(screen.queryByText(/geprüft am/)).toBeNull();
});
