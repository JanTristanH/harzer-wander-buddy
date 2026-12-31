import { useEffect, useState } from 'react';
import { Text, type TextProps } from 'react-native';

/** Usual loading is over by then; what is left is a weak signal. */
export const SLOW_LOADING_MS = 8_000;

/** Tells apart a weak signal from an app that hangs. Only for the first load without any stored data. */
export function SlowLoadingText({ children, slow, ...props }: Omit<TextProps, 'children'> & { children?: string; slow: string }) {
  const [isSlow, setIsSlow] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setIsSlow(true), SLOW_LOADING_MS);
    return () => clearTimeout(timer);
  }, []);
  const text = isSlow ? slow : children;
  return text ? <Text accessibilityLiveRegion="polite" {...props}>{text}</Text> : null;
}
