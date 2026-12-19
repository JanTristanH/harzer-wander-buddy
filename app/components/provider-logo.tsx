import React from 'react';
import Svg, { Path } from 'react-native-svg';

import { BuddyColors } from '@/constants/theme';

/** Mehrfarbiges Google-„G“ nach den Markenvorgaben von Google. */
export function GoogleLogo({ size = 22 }: { size?: number }) {
  return (
    <Svg accessibilityElementsHidden height={size} importantForAccessibility="no-hide-descendants" viewBox="0 0 48 48" width={size}>
      <Path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
      <Path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
      <Path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
      <Path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
    </Svg>
  );
}

function AppleLogo({ color = BuddyColors.titleText, size = 24 }: { color?: string; size?: number }) {
  return (
    <Svg accessibilityElementsHidden height={size} importantForAccessibility="no-hide-descendants" viewBox="0 0 24 24" width={size}>
      <Path
        fill={color}
        d="M17.05 20.28c-.98.95-2.05.8-3.08.35-1.09-.46-2.09-.48-3.24 0-1.44.62-2.2.44-3.06-.35C2.79 15.25 3.51 7.59 9.05 7.31c1.35.07 2.29.74 3.08.8 1.18-.24 2.31-.93 3.57-.84 1.51.12 2.65.72 3.4 1.8-3.12 1.87-2.38 5.98.48 7.13-.57 1.5-1.31 2.99-2.54 4.09zM12.03 7.25c-.15-2.23 1.66-4.07 3.74-4.25.29 2.58-2.34 4.5-3.74 4.25z"
      />
    </Svg>
  );
}

function FacebookLogo({ size = 24 }: { size?: number }) {
  return (
    <Svg accessibilityElementsHidden height={size} importantForAccessibility="no-hide-descendants" viewBox="0 0 24 24" width={size}>
      <Path
        fill="#1877F2"
        d="M22.675 0H1.325C.593 0 0 .593 0 1.325v21.351C0 23.407.593 24 1.325 24H12.82v-9.294H9.692v-3.622h3.128V8.413c0-3.1 1.893-4.788 4.659-4.788 1.325 0 2.463.099 2.795.143v3.24l-1.918.001c-1.504 0-1.795.715-1.795 1.763v2.313h3.587l-.467 3.622h-3.12V24h6.116c.73 0 1.323-.593 1.323-1.325V1.325C24 .593 23.407 0 22.675 0z"
      />
    </Svg>
  );
}

const KNOWN_NAMES: Record<string, string> = {
  google: 'Google', apple: 'Apple', facebook: 'Facebook', github: 'GitHub', azure: 'Microsoft',
};

/** Anzeigename eines OAuth-Anbieters, z. B. `google` → `Google`. */
export function providerName(provider: string) {
  const key = provider.trim().toLowerCase();
  return KNOWN_NAMES[key] ?? key.charAt(0).toUpperCase() + key.slice(1);
}

/** Symbol eines OAuth-Anbieters; Anbieter ohne eigenes Symbol zeigen nur ihren Namen. */
export function ProviderLogo({ provider }: { provider: string }) {
  switch (provider.trim().toLowerCase()) {
    case 'google': return <GoogleLogo />;
    case 'apple': return <AppleLogo />;
    case 'facebook': return <FacebookLogo />;
    default: return null;
  }
}
