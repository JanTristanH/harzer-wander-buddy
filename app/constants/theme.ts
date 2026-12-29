import { Platform } from 'react-native';

import { DarkFill, DarkInk, DarkLine } from '@/constants/dark-colors';

const tintColorLight = '#0a7ea4';
const tintColorDark = '#189726';

// Light values. Screens read colors through useTheme()/themedStyles() so they follow the chosen
// design; direct AppColors/BuddyColors access marks a screen that is not migrated and stays light.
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
  skeleton: '#E6E0D4',
  skeletonMuted: '#ECE6DA',
  skeletonStrong: '#DDD5C7',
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
  cardTitle: '#263127',
  label: '#36503C',
  lockedText: '#445244',
  dialog: '#FFFFFF',
  dialogBorder: '#E1E4D8',
  backdrop: 'rgba(30, 42, 30, 0.42)',
  popoverBackdrop: 'rgba(20, 30, 20, 0.16)',
  // Order of the stops on a tour, with OnImage text.
  routeOrder: '#2f7dd7',
  // Track of ThemeSwitch while on, with an OnImage thumb; only used in the dark design.
  switchOn: '#397B52',
} as const;

type Palette<T> = { readonly [K in keyof T]: T[K] extends string ? string : readonly [string, string, string] };

// In the dark design actions are light green with dark text: the same `primary` has to stay
// readable both as a button surface and as text or icon color on dark cards.
const DarkAppColors: Palette<typeof AppColors> = {
  background: '#171c18',
  surface: '#232a24',
  primary: '#8cc59b',
  text: '#e8ede3',
  textSecondary: '#d3dccf',
  textMuted: '#a9b7a6',
  primaryStrong: '#a8d8b4',
  progressGradient: ['#1e4230', '#2e5f43', '#5c4f33'],
  border: '#3a443c',
  warning: '#dcc08a',
  onPrimary: '#12241a',
  subtle: '#2b342c',
  shadow: '#000000',
  actionSurface: '#2a352d',
  discoverySurface: '#2b2a22',
  skeleton: '#303830',
  skeletonMuted: '#2a312b',
  skeletonStrong: '#3a433b',
};

const DarkBuddyColors: Palette<typeof BuddyColors> = {
  gradient: ['#1B211C', '#181E19', '#151A16'],
  card: '#262E27E6',
  tile: '#2A332BCC',
  selected: '#34452F',
  titleText: '#E8EDE3',
  icon: '#9CCBA8',
  backIcon: '#CFE0CF',
  backSurface: '#2E3A2F',
  primary: '#8CC59B',
  onPrimary: '#12241A',
  secondary: '#3B3A30',
  onSecondary: '#ECE6D8',
  body: '#B9C5B6',
  hint: '#A9B5A5',
  eyebrow: '#A9B5A5',
  accent: '#8CC59B',
  border: '#3A443C',
  input: '#1C231D',
  inputBorderStrong: '#76897A',
  placeholder: '#94A192',
  illustration: '#33402F',
  error: '#F2A999',
  link: '#9CD0AB',
  cardTitle: '#E3E9DE',
  label: '#C3D3C4',
  lockedText: '#BDC9BA',
  dialog: '#2A322B',
  dialogBorder: '#4F5C52',
  backdrop: 'rgba(0, 0, 0, 0.55)',
  popoverBackdrop: 'rgba(0, 0, 0, 0.5)',
  routeOrder: '#286bb8',
  switchOn: '#4A9562',
};

export type ColorScheme = 'light' | 'dark';
export type Theme = {
  scheme: ColorScheme;
  app: Palette<typeof AppColors>;
  buddy: Palette<typeof BuddyColors>;
  /** For inputs that keep the platform's own placeholder color in the light design. */
  placeholder: string | undefined;
  /** Text and icons: a light value and its dark counterpart from dark-colors.ts. */
  ink: (light: keyof typeof DarkInk) => string;
  /** Surfaces, see `ink`. */
  fill: (light: keyof typeof DarkFill) => string;
  /** Borders and dividers, see `ink`. */
  line: (light: keyof typeof DarkLine) => string;
  /** Borders of input fields: every light value turns into `inputBorderStrong` in the dark design. */
  inputLine: (light: string) => string;
};

const same = (light: string) => light;

export const Themes: Record<ColorScheme, Theme> = {
  light: { scheme: 'light', app: AppColors, buddy: BuddyColors, placeholder: undefined, ink: same, fill: same, line: same, inputLine: same },
  dark: {
    scheme: 'dark', app: DarkAppColors, buddy: DarkBuddyColors, placeholder: DarkBuddyColors.placeholder,
    ink: (light) => DarkInk[light], fill: (light) => DarkFill[light], line: (light) => DarkLine[light],
    inputLine: () => DarkBuddyColors.inputBorderStrong,
  },
};

/** Text, icons and bars on photos, dark overlays and the progress gradient; the same in both designs. */
export const OnImage = '#f5f3ee';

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
