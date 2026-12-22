import { Platform } from 'react-native';

const tintColorLight = '#0a7ea4';
const tintColorDark = '#189726';

// Fixed palette used by the existing branded screens. Keep the adaptive
// Colors below separate until those screens support dark mode end to end.
export const AppColors = {
  background: '#f5f3ee',
  surface: '#ffffff',
  primary: '#2e6b4b',
  text: '#1e2a1e',
  textSecondary: '#2e3a2e',
  textMuted: '#526351',
  primaryStrong: '#24543c',
  // Forest to warm olive: a visible hero gradient with readable light text.
  progressGradient: ['#244e38', '#397653', '#74633e'],
  border: '#d7dfd3',
  warning: '#71592f',
  onPrimary: '#ffffff',
  subtle: '#edf2ec',
  shadow: '#141e14',
  actionSurface: '#eef4ef',
  discoverySurface: '#fffaf0',
} as const;

// Buddy design language from Design.md (onboarding). Used by page shells and
// secondary pages so they share the warm background, cards and button roles.
export const BuddyColors = {
  gradient: ['#F7F5EF', '#F3EFE6', '#F0EBE1'],
  card: '#FFFFFFCC',
  tile: '#FFFFFF99',
  selected: '#E7EDDE',
  titleText: '#21382B',
  icon: '#315B43',
  backIcon: '#284C3B',
  backSurface: '#E7EBDD',
  primary: '#397B52',
  onPrimary: '#F5F3EE',
  secondary: '#E8DFCF',
  onSecondary: '#374337',
  body: '#4D604F',
  hint: '#5D6755',
  eyebrow: '#5D6755',
  accent: '#41664A',
  border: '#E1E4D8',
  input: '#F4F6ED',
  inputBorderStrong: '#7F9373',
  placeholder: '#667260',
  illustration: '#DFE7D4',
  error: '#8A2D1F',
  link: '#2F6B49',
} as const;

/** Matches the native splash background in app.json. */
export const LaunchBackground = '#e8e7de';

export const Spacing = { xs: 4, sm: 8, md: 12, lg: 16, xl: 20, xxl: 24 } as const;
export const Radii = { small: 8, sm: 12, card: 16, discovery: 22, sheet: 24, pill: 999 } as const;
export const Layout = { touchTarget: 48, contentWidth: 720 } as const;

// Compatibility names for migrated screens; canonical values live above.
export const Design = {
  color: {
    canvas: AppColors.background, surface: AppColors.surface, ink: AppColors.text,
    muted: AppColors.textMuted, brand: AppColors.primary, brandDeep: AppColors.primaryStrong,
    onBrand: AppColors.onPrimary, subtle: AppColors.subtle, border: AppColors.border, warning: AppColors.warning,
  },
  radius: { small: Radii.small, control: Radii.sm, card: Radii.card, sheet: Radii.sheet, pill: Radii.pill },
  touch: Layout.touchTarget,
  contentWidth: Layout.contentWidth,
} as const;

export const Colors = {
  light: {
    text: '#11181C',
    background: '#f4f4f4',
    tint: tintColorLight,
    icon: '#687076',
    tabIconDefault: '#687076',
    tabIconSelected: tintColorLight,
  },
  dark: {
    text: '#ECEDEE',
    background: '#151718',
    tint: tintColorDark,
    icon: '#9BA1A6',
    tabIconDefault: '#9BA1A6',
    tabIconSelected: tintColorDark,
  },
};

export const Fonts = Platform.select({
  ios: {
    /** iOS `UIFontDescriptorSystemDesignDefault` */
    sans: 'system-ui',
    /** iOS `UIFontDescriptorSystemDesignSerif` */
    serif: 'ui-serif',
    /** iOS `UIFontDescriptorSystemDesignRounded` */
    rounded: 'ui-rounded',
    /** iOS `UIFontDescriptorSystemDesignMonospaced` */
    mono: 'ui-monospace',
  },
  default: {
    sans: 'normal',
    serif: 'serif',
    rounded: 'normal',
    mono: 'monospace',
  },
  web: {
    sans: "system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif",
    serif: "Georgia, 'Times New Roman', serif",
    rounded: "'SF Pro Rounded', 'Hiragino Maru Gothic ProN', Meiryo, 'MS PGothic', sans-serif",
    mono: "SFMono-Regular, Menlo, Monaco, Consolas, 'Liberation Mono', 'Courier New', monospace",
  },
});
