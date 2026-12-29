import React from 'react';
import { Platform, StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { AppleSignInButton, PROVIDER_BUTTON_RADIUS } from '@/components/apple-sign-in-button';
import { ProviderLogo, providerName } from '@/components/provider-logo';
import { MotionButton } from '@/components/ui/motion';
import { themedStyles } from '@/hooks/use-theme';
import { APPLE_PROVIDER } from '@/lib/apple-auth';

// Same as PageButton: Apple's button must not be smaller than any other sign-in option.
const HEIGHT = 52;

const actions = {
  continue: { verb: 'fortfahren', apple: 'CONTINUE' },
  login: { verb: 'anmelden', apple: 'SIGN_IN' },
  signup: { verb: 'registrieren', apple: 'SIGN_UP' },
} as const;

/**
 * Social sign-in options as one group of equal buttons. Apple's system button sizes its title by its
 * height and ignores the text size setting, so on iOS both follow the same height and title size.
 */
export function ProviderButtons({ providers, action, disabled, onProvider }: {
  providers: readonly string[];
  action: keyof typeof actions;
  disabled: boolean;
  onProvider: (provider: string) => void;
}) {
  const styles = useStyles();
  const { fontScale } = useWindowDimensions();
  const ios = Platform.OS === 'ios';
  const height = ios ? Math.round(HEIGHT * Math.min(Math.max(fontScale, 1), 1.4)) : HEIGHT;
  const fontSize = ios ? height * 0.38 : 16;
  const { verb, apple } = actions[action];
  return (
    <View style={styles.group}>
      {providers.map((provider) => provider === APPLE_PROVIDER ? (
        <AppleSignInButton key={provider} disabled={disabled} height={height} onPress={() => onProvider(provider)} type={apple} />
      ) : (
        <MotionButton
          key={provider}
          accessibilityRole="button"
          accessibilityState={{ disabled }}
          disabled={disabled}
          onPress={() => onProvider(provider)}
          style={[styles.button, { minHeight: height }, disabled && styles.disabled]}>
          <ProviderLogo provider={provider} />
          <Text adjustsFontSizeToFit={ios} allowFontScaling={!ios} numberOfLines={ios ? 1 : undefined}
            style={[styles.label, { fontSize }]}>{`Mit ${providerName(provider)} ${verb}`}</Text>
        </MotionButton>
      ))}
    </View>
  );
}

/** Separates the social options from signing in by e-mail. */
export function OrDivider() {
  const styles = useStyles();
  return (
    <View style={styles.divider}>
      <View style={styles.line} />
      <Text style={styles.or}>oder</Text>
      <View style={styles.line} />
    </View>
  );
}

const useStyles = themedStyles(({ buddy, scheme }) => ({
  group: { gap: 10 },
  // Google's light button in both designs: it matches Apple's white one, which dark backgrounds require.
  button: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 16, paddingVertical: 8,
    borderRadius: PROVIDER_BUTTON_RADIUS, borderCurve: 'continuous',
    borderWidth: scheme === 'dark' ? 0 : 2 * StyleSheet.hairlineWidth, borderColor: '#000000', backgroundColor: '#ffffff',
  },
  label: { flexShrink: 1, color: '#1f1f1f', fontWeight: '500', textAlign: 'center' },
  disabled: { opacity: 0.48 },
  divider: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  line: { flex: 1, height: 1, backgroundColor: buddy.hint, opacity: 0.35 },
  or: { color: buddy.hint, fontSize: 13, lineHeight: 18 },
}));
