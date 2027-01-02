import { Fonts, Layout, Radii, type Theme } from '@/constants/theme';

/** Title of a tab, in the same serif as the titles of PageShell. */
export const tabTitle = (colors: Theme) => ({
  color: colors.buddy.titleText, fontFamily: Fonts.serif, fontSize: 24, lineHeight: 30,
} as const);

/** Filter chips of all lists: light surface with a fine line, the active one filled green. */
export const filterChip = (colors: Theme) => ({
  minHeight: Layout.touchTarget, alignItems: 'center', justifyContent: 'center',
  paddingHorizontal: 15, paddingVertical: 8, borderRadius: Radii.pill,
  borderWidth: 1, borderColor: colors.buddy.border, backgroundColor: colors.app.surface,
} as const);

export const filterChipLabel = (colors: Theme) => ({
  color: colors.app.text, fontSize: 14, lineHeight: 18, fontWeight: '600',
} as const);
