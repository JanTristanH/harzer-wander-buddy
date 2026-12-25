import type { Tour } from '@/lib/api';
import { getTourCreator, normalizeUserId } from '@/lib/tour-creator';

const tour = (createdBy: string, createdByName?: string) => ({ createdBy, createdByName }) as Tour;

describe('getTourCreator', () => {
  it('links other creators to their profile without a "Von" prefix', () => {
    expect(getTourCreator(tour('tom', 'Tom Wald'), 'lena')).toEqual({
      label: 'Tom Wald',
      name: 'Tom Wald',
      href: '/profile/tom',
    });
  });

  it('marks the own tour with "(Du)" and opens the own profile, ignoring id case', () => {
    expect(getTourCreator(tour('Lena', 'Lena Harz'), normalizeUserId('lena'))).toEqual({
      label: 'Lena Harz (Du)',
      name: 'Lena Harz',
      href: '/own-profile',
    });
  });

  it('hides login identifiers and falls back to "Du" or "Unbekannt"', () => {
    expect(getTourCreator(tour('lena', 'lena@example.de'), 'lena').label).toBe('Du');
    expect(getTourCreator(tour('tom', '1234'), 'lena')).toEqual({ label: 'Unbekannt', name: 'Unbekannt' });
  });

  it('shows own tours with the current profile instead of the loaded name and picture', () => {
    const own = { ...tour('lena', 'Alter Name'), createdByPicture: 'old.jpg' };
    expect(getTourCreator(own, 'lena', { name: 'Neuer Name', picture: 'new.jpg' }))
      .toMatchObject({ label: 'Neuer Name (Du)', picture: 'new.jpg' });
    // A removed picture must not come back from the cached tour.
    expect(getTourCreator(own, 'lena', { name: 'Neuer Name' }).picture).toBeUndefined();
    expect(getTourCreator(own, 'tom', { name: 'Tom', picture: 'tom.jpg' }))
      .toMatchObject({ label: 'Alter Name', picture: 'old.jpg' });
  });
});
