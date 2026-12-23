import * as AppleAuthentication from 'expo-apple-authentication';
import React from 'react';

/**
 * Apple verlangt den Systembutton (HIG); er beschriftet sich selbst in der
 * Systemsprache. Nur auf iOS rendern (`providersForPlatform`).
 */
export function AppleSignInButton({ type, disabled, onPress }: {
  type: 'SIGN_IN' | 'SIGN_UP' | 'CONTINUE';
  disabled: boolean;
  onPress: () => void;
}) {
  return (
    <AppleAuthentication.AppleAuthenticationButton
      accessibilityState={{ disabled }}
      buttonStyle={AppleAuthentication.AppleAuthenticationButtonStyle.WHITE_OUTLINE}
      buttonType={AppleAuthentication.AppleAuthenticationButtonType[type]}
      cornerRadius={18}
      onPress={() => { if (!disabled) onPress(); }}
      style={{ width: '100%', height: 56, opacity: disabled ? 0.48 : 1 }}
    />
  );
}
