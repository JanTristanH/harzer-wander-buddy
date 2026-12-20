/**
 * Vertical shift of a header that sits above a list and scrolls away with it, up to
 * `collapsible` pixels. The rest of the header stays pinned. Pulling past the top
 * (negative offset on iOS) drags the header down with the content.
 */
export function headerShift(offset: number, collapsible: number) {
  'worklet';
  return offset < 0 ? -offset : -Math.min(offset, collapsible);
}

/**
 * Header shift above a swipe pager whose pages scroll independently. While swiping, the
 * header blends between the positions of the two visible pages, so each page keeps its own
 * scroll position and the header still lines up with the page that ends up in view.
 */
export function pagerHeaderShift(offsets: readonly number[], position: number, collapsible: number) {
  'worklet';
  const at = Math.max(0, Math.min(offsets.length - 1, position));
  const lower = Math.floor(at);
  const upper = Math.ceil(at);
  const from = headerShift(offsets[lower] ?? 0, collapsible);
  const to = headerShift(offsets[upper] ?? 0, collapsible);
  return from + (to - from) * (at - lower);
}

/** Whether the pinned part of the header covers scrolled content and needs its own surface. */
export function isHeaderPinned(shift: number, collapsible: number) {
  'worklet';
  return collapsible > 0 && -shift >= collapsible - 0.5;
}

/**
 * Whether the header needs an opaque surface. That is the case while the controls are pinned
 * above scrolled rows, and while swiping when the header sits lower than a visible page would
 * place it, so that page's rows would show through the header.
 */
export function headerNeedsSurface(offsets: readonly number[], position: number, collapsible: number) {
  'worklet';
  const shift = pagerHeaderShift(offsets, position, collapsible);
  if (isHeaderPinned(shift, collapsible)) return true;
  const at = Math.max(0, Math.min(offsets.length - 1, position));
  const lower = Math.floor(at);
  const upper = Math.ceil(at);
  const covers = (page: number) => headerShift(offsets[page] ?? 0, collapsible) < shift - 0.5;
  return covers(lower) || (upper !== lower && covers(upper));
}
