import * as AppleAuthentication from 'expo-apple-authentication';
import React from 'react';

import { useTheme } from '@/hooks/use-theme';

export const PROVIDER_BUTTON_RADIUS = 16;

/**
 * Apple verlangt den Systembutton (HIG); er beschriftet sich selbst in der
 * Systemsprache. Nur auf iOS rendern (`providersForPlatform`).
 */
export function AppleSignInButton({ type, disabled, height, onPress }: {
  type: 'SIGN_IN' | 'SIGN_UP' | 'CONTINUE';
  disabled: boolean;
  height: number;
  onPress: () => void;
}) {
  const { scheme } = useTheme();
  return (
    <AppleAuthentication.AppleAuthenticationButton
      accessibilityState={{ disabled }}
      buttonStyle={AppleAuthentication.AppleAuthenticationButtonStyle[scheme === 'dark' ? 'WHITE' : 'WHITE_OUTLINE']}
      buttonType={AppleAuthentication.AppleAuthenticationButtonType[type]}
      // Above about a third of the height, the system draws the button smaller than its frame.
      cornerRadius={PROVIDER_BUTTON_RADIUS}
      onPress={() => { if (!disabled) onPress(); }}
      style={{ width: '100%', height, opacity: disabled ? 0.48 : 1 }}
    />
  );
}
