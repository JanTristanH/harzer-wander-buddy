import { Platform } from 'react-native';

const DEFAULT_BOTTOM_MARGIN = 20;
const ANDROID_NAVBAR_CLEARANCE = 12;
const TAB_BAR_HEIGHT = 72;
const MAP_SHEET_GAP = 8;
const FLOATING_ACTION_GAP = 16;
// Apple's logo is 16 points tall and rests 10 points above the map's bottom margin.
const APPLE_LOGO_HEIGHT = 16;
const APPLE_LOGO_MARGIN = 10;
const APPLE_LOGO_GAP = 4;
const APPLE_LOGO_SIDE_PADDING = 16;

export const FLOATING_BAR_MAX_WIDTH = 600;

/** Centers absolutely positioned bars and sheets (with left/right set) on wide web screens. */
export const webCenteredBar = Platform.OS === 'web'
  ? { maxWidth: FLOATING_BAR_MAX_WIDTH, marginHorizontal: 'auto' as const }
  : undefined;

export function getTabBarBottomMargin(bottomInset: number) {
  if (Platform.OS === 'android' && bottomInset > 0) {
    return bottomInset + ANDROID_NAVBAR_CLEARANCE;
  }

  return Math.max(DEFAULT_BOTTOM_MARGIN, bottomInset);
}

export function getFloatingActionBottomOffset(bottomInset: number, nativeTabs = false) {
  if (nativeTabs) return bottomInset + FLOATING_ACTION_GAP;
  return getTabBarBottomMargin(bottomInset) + TAB_BAR_HEIGHT + FLOATING_ACTION_GAP;
}

export function getMapTabBarBottomMargin(bottomInset: number) {
  const margin = getTabBarBottomMargin(bottomInset);
  // Even without a home indicator, leave MapKit a nonnegative effective margin.
  return Platform.OS === 'ios'
    ? Math.max(margin, APPLE_LOGO_GAP + APPLE_LOGO_HEIGHT + APPLE_LOGO_MARGIN)
    : margin;
}

export function getMapSheetBottomOffset(bottomInset: number, nativeTabs = false) {
  // Native tab bars are already included in the safe area. Keep MapKit credits clear.
  if (nativeTabs) return bottomInset + APPLE_LOGO_HEIGHT + APPLE_LOGO_MARGIN + MAP_SHEET_GAP;
  return getMapTabBarBottomMargin(bottomInset) + TAB_BAR_HEIGHT + MAP_SHEET_GAP;
}

/**
 * Map padding (added to the safe area) that places Apple's logo and legal link in
 * the strip below the tab bar, where neither the bar nor a sheet covers them.
 * Equal side padding clears the rounded screen corner and keeps the map centered.
 * Native tab bars leave no such strip; there the safe area keeps both right above the bar.
 */
export function getAppleLogoMapPadding(bottomInset: number, nativeTabs = false) {
  const bottom = nativeTabs ? 0 : getMapTabBarBottomMargin(bottomInset) - bottomInset
    - APPLE_LOGO_GAP - APPLE_LOGO_HEIGHT - APPLE_LOGO_MARGIN;
  return { top: 0, right: APPLE_LOGO_SIDE_PADDING, bottom, left: APPLE_LOGO_SIDE_PADDING };
}

// The smallest full-screen iPad window (iPad mini in portrait) is 744 points wide.
const PAD_MAP_MIN_WIDTH = 744;
// The search in the 720-point tour column has 12 points of padding on each side.
const PAD_MAP_COLUMN_WIDTH = 696;

/** Centered column for the map controls and sheets of a wide iPad window; narrow windows have none. */
export function getPadMapColumn(width: number, left: number, right: number) {
  const available = width - left - right;
  if (available < PAD_MAP_MIN_WIDTH) return undefined;
  return { left: (available - PAD_MAP_COLUMN_WIDTH) / 2, maxWidth: PAD_MAP_COLUMN_WIDTH };
}

export function getDuoMapColumn(width: number, height: number, left: number, right: number) {
  const available = width - left - right;
  // A narrow window (including Split View) needs its full usable width.
  const column = width > height && available >= 720 ? width / 2 - left : available;
  return { maxWidth: Math.max(0, Math.min(FLOATING_BAR_MAX_WIDTH, column - 32)) };
}
