import type { ComponentPropsWithRef, PropsWithChildren } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, type ViewProps } from 'react-native';

// iOS scroll views adjust their own insets and reveal the focused input.
// Applying padding as well would reserve the keyboard height twice.
export function KeyboardViewport({ children, style, scroll = true, ...props }: PropsWithChildren<ViewProps & { scroll?: boolean }>) {
  return (
    <KeyboardAvoidingView
      {...props}
      style={[{ flex: 1 }, style]}
      enabled={Platform.OS === 'android' || (Platform.OS === 'ios' && !scroll)}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
      {children}
    </KeyboardAvoidingView>
  );
}

export function KeyboardScrollView(props: ComponentPropsWithRef<typeof ScrollView>) {
  // Keep the web scroll view in its original stacking context (fullscreen tour map).
  if (Platform.OS === 'web') return <ScrollView {...props} />;

  return (
    <KeyboardViewport>
      <ScrollView {...props} automaticallyAdjustKeyboardInsets />
    </KeyboardViewport>
  );
}
