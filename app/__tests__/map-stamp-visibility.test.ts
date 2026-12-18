import { filtersForRequestedStamp } from '@/lib/map-stamp-visibility';

const special = { special: true, themes: ['huy'] };

test('a direct map link clears only filters hiding the requested stamp', () => {
  expect(filtersForRequestedStamp(special, 'regular', 'huy')).toEqual({ type: 'auto', theme: 'huy' });
  expect(filtersForRequestedStamp(special, 'special', 'grenzweg')).toEqual({ type: 'special', theme: '' });
  expect(filtersForRequestedStamp({ special: false, themes: [] }, 'special', 'huy'))
    .toEqual({ type: 'auto', theme: '' });
  expect(filtersForRequestedStamp(special, 'all', 'huy')).toEqual({ type: 'all', theme: 'huy' });
});
