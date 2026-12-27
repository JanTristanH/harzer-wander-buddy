import { useControlGlass } from '@/components/control-glass';
import { KeyboardScrollView } from '@/components/keyboard-viewport';
import Feather from '@expo/vector-icons/Feather';
import { LinearGradient } from 'expo-linear-gradient';
import { useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import type { ComponentProps, PropsWithChildren, ReactNode } from 'react';
import { Image, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { MotionButton } from '@/components/ui/motion';
import { Fonts } from '@/constants/theme';
import { themedStyles, useStatusBarStyle, useTheme } from '@/hooks/use-theme';

/** Returns to the previous screen, or to a stable route when the page was opened directly. */
export function useBuddyBack(fallbackHref: string = '/(tabs)/profile') {
  const router = useRouter();
  return () => {
    if (router.canGoBack()) router.back();
    else router.replace(fallbackHref as never);
  };
}

/**
 * The only control for going back one page or step. Closing something that lies on top of a page
 * (dialog, sheet, picture) uses an "x" instead.
 */
export function BackButton({ onPress, label = 'Zurück', disabled, hidden }: {
  onPress: () => void;
  label?: string;
  disabled?: boolean;
  /** Keeps the space of the button, e.g. on the first step. */
  hidden?: boolean;
}) {
  const glass = useControlGlass();
  const styles = useStyles();
  const { buddy } = useTheme();
  return (
    <MotionButton accessibilityRole="button" accessibilityLabel={label} aria-hidden={hidden} disabled={disabled || hidden}
      onPress={onPress} style={[styles.backButton, glass.style, hidden && styles.backButtonHidden]}>
      {glass.background(styles.backButton.borderRadius)}
      <Feather color={buddy.backIcon} name="arrow-left" size={20} />
    </MotionButton>
  );
}

const grainTexture = require('@/assets/images/texture/grain.png');

/** Fine paper grain over a background gradient; purely decorative and ignores touches. */
export function GrainOverlay() {
  const styles = useStyles();
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <Image accessible={false} resizeMode="repeat" source={grainTexture} style={styles.grain} />
    </View>
  );
}

/**
 * Default app background: warm gradient with paper grain, filling its parent.
 * Render it as the first child of a screen's root view; later siblings draw on top.
 */
export function BuddyBackdrop() {
  const { buddy } = useTheme();
  return (
    <LinearGradient colors={[...buddy.gradient]} pointerEvents="none" style={StyleSheet.absoluteFill}>
      <GrainOverlay />
    </LinearGradient>
  );
}

/** Warm gradient page background with grain and safe areas; the base for every Buddy screen. */
export function BuddyBackground({ children, bottomInset = true }: PropsWithChildren<{ bottomInset?: boolean }>) {
  const styles = useStyles();
  const { buddy } = useTheme();
  const statusBarStyle = useStatusBarStyle();
  return (
    <LinearGradient colors={[...buddy.gradient]} style={styles.fill}>
      <GrainOverlay />
      <StatusBar style={statusBarStyle} />
      <SafeAreaView edges={bottomInset ? ['top', 'right', 'bottom', 'left'] : ['top', 'right', 'left']} style={styles.fill}>
        {children}
      </SafeAreaView>
    </LinearGradient>
  );
}

type PageShellProps = PropsWithChildren<{
  title: string;
  /** Small context label next to the back button, e.g. "Profil". */
  eyebrow?: string;
  subtitle?: string;
  fallbackHref?: string;
  onBack?: () => void;
  /** Rendered below the content, e.g. legal links. */
  footer?: ReactNode;
  /** Disable the scroll container for pages that bring their own (maps, lists). */
  scroll?: boolean;
  maxWidth?: number;
}>;

/**
 * Standard layout for secondary pages: back button, serif title, warm background and
 * a centered, width-limited content column.
 */
export function PageShell({
  title, eyebrow, subtitle, fallbackHref, onBack, footer, scroll = true, maxWidth = 640, children,
}: PageShellProps) {
  const styles = useStyles();
  const defaultBack = useBuddyBack(fallbackHref);
  const header = (
    <View style={styles.titleBlock}>
      <Text accessibilityRole="header" style={styles.title}>{title}</Text>
      {subtitle ? <Text style={styles.subtitle}>{subtitle}</Text> : null}
    </View>
  );
  return (
    <BuddyBackground>
      <View style={[styles.column, { maxWidth }]}>
        <View style={styles.topBar}>
          <BackButton onPress={onBack ?? defaultBack} />
          {eyebrow ? <Text style={styles.eyebrow}>{eyebrow}</Text> : null}
        </View>
        {scroll ? (
          <KeyboardScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" style={styles.fill}>
            {header}
            {children}
            {footer}
          </KeyboardScrollView>
        ) : (
          <View style={styles.fill}>
            <View style={styles.staticHeader}>{header}</View>
            {children}
          </View>
        )}
      </View>
    </BuddyBackground>
  );
}

export function PageCard({ children, style }: PropsWithChildren<{ style?: StyleProp<ViewStyle> }>) {
  const styles = useStyles();
  return <View style={[styles.card, style]}>{children}</View>;
}

export function PageButton({
  label, onPress, variant = 'primary', disabled, icon, accessibilityLabel, style, expanded,
}: {
  label: string;
  onPress: () => void;
  variant?: 'primary' | 'secondary' | 'danger';
  disabled?: boolean;
  icon?: ComponentProps<typeof Feather>['name'];
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
  /** Set for disclosure buttons so assistive tech announces the open state. */
  expanded?: boolean;
}) {
  const styles = useStyles();
  const { buddy } = useTheme();
  const filled = variant !== 'secondary';
  const textColor = variant === 'secondary' ? buddy.onSecondary : buddy.onPrimary;
  return (
    <MotionButton
      accessibilityLabel={accessibilityLabel}
      accessibilityRole="button"
      accessibilityState={expanded === undefined ? { disabled: !!disabled } : { disabled: !!disabled, expanded }}
      disabled={disabled}
      onPress={onPress}
      style={[
        styles.button,
        variant === 'primary' && styles.buttonPrimary,
        variant === 'secondary' && styles.buttonSecondary,
        variant === 'danger' && styles.buttonDanger,
        disabled && styles.buttonDisabled,
        style,
      ]}>
      {icon ? <Feather color={textColor} name={icon} size={18} /> : null}
      <Text style={[styles.buttonLabel, { color: textColor }, filled && styles.buttonLabelFilled]}>{label}</Text>
    </MotionButton>
  );
}

const useStyles = themedStyles(({ buddy, scheme }) => ({
  fill: { flex: 1 },
  // The light specks of the texture stand out much more on a dark page.
  grain: { height: '100%', width: '100%', opacity: scheme === 'dark' ? 0.3 : 1 },
  column: { flex: 1, width: '100%', alignSelf: 'center' },
  topBar: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 24, paddingTop: 12 },
  backButton: {
    width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center',
    backgroundColor: buddy.backSurface,
  },
  backButtonHidden: { opacity: 0 },
  eyebrow: {
    color: buddy.eyebrow, fontSize: 11, fontWeight: '700', letterSpacing: 2, textTransform: 'uppercase',
  },
  content: { paddingHorizontal: 28, paddingTop: 20, paddingBottom: 32, gap: 16 },
  staticHeader: { paddingHorizontal: 28, paddingTop: 20, paddingBottom: 8 },
  titleBlock: { gap: 8 },
  title: { fontFamily: Fonts.serif, color: buddy.titleText, fontSize: 28, lineHeight: 34 },
  subtitle: { color: buddy.body, fontSize: 15, lineHeight: 23 },
  card: { padding: 20, backgroundColor: buddy.card, borderRadius: 24, gap: 16 },
  button: {
    minHeight: 52, borderRadius: 18, paddingHorizontal: 18, paddingVertical: 12, flexDirection: 'row',
    alignItems: 'center', justifyContent: 'center', gap: 8,
  },
  buttonPrimary: { backgroundColor: buddy.primary },
  buttonSecondary: { backgroundColor: buddy.secondary },
  buttonDanger: { backgroundColor: buddy.error },
  buttonDisabled: { opacity: 0.48 },
  buttonLabel: { flexShrink: 1, fontSize: 14, lineHeight: 18, fontWeight: '600', textAlign: 'center' },
  buttonLabelFilled: { fontWeight: '700' },
}));
