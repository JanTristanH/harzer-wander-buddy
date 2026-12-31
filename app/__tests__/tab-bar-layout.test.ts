import { getAppleLogoMapPadding, getDuoMapColumn, getFloatingActionBottomOffset, getMapSheetBottomOffset, getMapTabBarBottomMargin, getPadMapColumn } from '@/lib/tab-bar-layout';

// MapKit rests the 16-point logo 10 points above the safe area plus padding.
it.each([0, 20, 21, 29, 30, 34])('keeps the Apple logo between the tab bar and the screen edge (inset %i)', (inset) => {
  const logoBottom = inset + getAppleLogoMapPadding(inset).bottom + 10;
  expect(logoBottom).toBeGreaterThanOrEqual(10);
  expect(logoBottom + 16).toBeLessThan(getMapTabBarBottomMargin(inset));
});

it.each([0, 20, 96])('uses the native bar inset once and leaves MapKit credits visible (inset %i)', inset => {
  expect(getFloatingActionBottomOffset(inset, true)).toBe(inset + 16);
  const logoBottom = inset + getAppleLogoMapPadding(inset, true).bottom + 10;
  const logoTop = logoBottom + 16;
  expect(logoBottom).toBeGreaterThan(inset);
  expect(getMapSheetBottomOffset(inset, true)).toBeGreaterThan(logoTop);
});

it('keeps map controls left of the fold without halving compact windows', () => {
  expect(getDuoMapColumn(951, 669, 0, 84).maxWidth + 32).toBe(951 / 2);
  expect(getDuoMapColumn(466, 678, 0, 84).maxWidth).toBe(350);
  expect(getDuoMapColumn(460, 360, 20, 0).maxWidth).toBe(408);
});

it('centers the map column in wide iPad windows and leaves narrow ones alone', () => {
  expect(getPadMapColumn(1376, 0, 0)).toEqual({ left: 340, maxWidth: 696 });
  expect(getPadMapColumn(744, 0, 0)).toEqual({ left: 24, maxWidth: 696 });
  expect(getPadMapColumn(743, 0, 0)).toBeUndefined();
  expect(getPadMapColumn(760, 20, 0)).toBeUndefined();
});
