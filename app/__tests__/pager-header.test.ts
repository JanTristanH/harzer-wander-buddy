import { headerNeedsSurface, headerShift, isHeaderPinned, pagerHeaderShift } from '@/lib/pager-header';

const COLLAPSIBLE = 200;

describe('headerShift', () => {
  it('scrolls the header away with the list up to the collapsible part', () => {
    expect(headerShift(0, COLLAPSIBLE)).toBeCloseTo(0);
    expect(headerShift(80, COLLAPSIBLE)).toBe(-80);
    expect(headerShift(200, COLLAPSIBLE)).toBe(-200);
    // Further down the list the controls stay pinned.
    expect(headerShift(1200, COLLAPSIBLE)).toBe(-200);
  });

  it('follows the content down while pulling to refresh', () => {
    expect(headerShift(-60, COLLAPSIBLE)).toBe(60);
  });
});

describe('pagerHeaderShift', () => {
  const offsets = [1200, 0, 50];

  it('uses the offset of the page in view', () => {
    expect(pagerHeaderShift(offsets, 0, COLLAPSIBLE)).toBe(-200);
    expect(pagerHeaderShift(offsets, 1, COLLAPSIBLE)).toBeCloseTo(0);
    expect(pagerHeaderShift(offsets, 2, COLLAPSIBLE)).toBe(-50);
  });

  it('blends between the two visible pages while swiping', () => {
    expect(pagerHeaderShift(offsets, 0.25, COLLAPSIBLE)).toBe(-150);
    expect(pagerHeaderShift(offsets, 1.5, COLLAPSIBLE)).toBe(-25);
  });

  it('returns to the original position when a swipe is cancelled', () => {
    // The pager springs back to the page it started on; that page's offset was never touched.
    expect(pagerHeaderShift(offsets, 0.4, COLLAPSIBLE)).not.toBe(-200);
    expect(pagerHeaderShift(offsets, 0, COLLAPSIBLE)).toBe(-200);
  });

  it('stays within the first and last page while overscrolling at the edges', () => {
    expect(pagerHeaderShift(offsets, -0.2, COLLAPSIBLE)).toBe(-200);
    expect(pagerHeaderShift(offsets, 2.3, COLLAPSIBLE)).toBe(-50);
  });
});

describe('isHeaderPinned', () => {
  it('pins the controls once the collapsible part has scrolled away', () => {
    expect(isHeaderPinned(-199, COLLAPSIBLE)).toBe(false);
    expect(isHeaderPinned(-200, COLLAPSIBLE)).toBe(true);
  });

  it('never pins before the header has been measured', () => {
    expect(isHeaderPinned(-0, 0)).toBe(false);
  });
});

describe('headerNeedsSurface', () => {
  it('keeps the header on the backdrop while it moves with the visible list', () => {
    expect(headerNeedsSurface([0, 0, 0], 0, COLLAPSIBLE)).toBe(false);
    expect(headerNeedsSurface([120, 0, 0], 0, COLLAPSIBLE)).toBe(false);
    expect(headerNeedsSurface([-40, 0, 0], 0, COLLAPSIBLE)).toBe(false);
  });

  it('covers rows while the controls are pinned', () => {
    expect(headerNeedsSurface([1200, 0, 0], 0, COLLAPSIBLE)).toBe(true);
  });

  it('covers the rows of a scrolled page while swiping to a page at the top', () => {
    expect(headerNeedsSurface([1200, 0, 0], 0.5, COLLAPSIBLE)).toBe(true);
    expect(headerNeedsSurface([0, 1200, 0], 0.5, COLLAPSIBLE)).toBe(true);
  });

  it('needs no surface when both visible pages sit at the same position', () => {
    expect(headerNeedsSurface([0, 0, 0], 0.5, COLLAPSIBLE)).toBe(false);
  });
});
