import { getAppleLogoMapPadding, getMapTabBarBottomMargin } from '@/lib/tab-bar-layout';

// MapKit rests the 16-point logo 10 points above the safe area plus padding.
it.each([0, 20, 21, 29, 30, 34])('keeps the Apple logo between the tab bar and the screen edge (inset %i)', (inset) => {
  const logoBottom = inset + getAppleLogoMapPadding(inset).bottom + 10;
  expect(logoBottom).toBeGreaterThanOrEqual(10);
  expect(logoBottom + 16).toBeLessThan(getMapTabBarBottomMargin(inset));
});
