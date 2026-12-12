import { geometry, markerHeight, resolveMapMarkerLabelStyle } from '@/lib/map-marker-style';

it('fits one to four digits without shrinking the number', () => {
  const styles = ['7', '42', '121', '9900'].map(resolveMapMarkerLabelStyle);
  expect(styles[0].badgeWidth).toBe(geometry.badgeHeight);
  for (const [index, style] of styles.entries()) {
    expect(style.fontSize).toBe(geometry.fontSize);
    if (index) expect(style.badgeWidth).toBeGreaterThan(styles[index - 1].badgeWidth);
  }
  expect(styles[3].badgeWidth).toBeLessThanOrEqual(geometry.badgeWidth);
});

it('keeps the pin proportions when selected', () => {
  expect(markerHeight(geometry.outputWidth)).toBe(56);
  expect(markerHeight(geometry.selectedWidth)).toBe(66);
});
