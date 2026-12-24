import { useEffect, useState, type ComponentPropsWithRef, type PropsWithChildren } from 'react';
import { Keyboard, KeyboardAvoidingView, Platform, ScrollView, type ViewProps } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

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

// Maps keep their size and let the keyboard lie on top, so they need to know how much it covers.
export function useKeyboardHeight() {
  const insets = useSafeAreaInsets();
  const [height, setHeight] = useState(0);
  useEffect(() => {
    if (Platform.OS === 'web') return;
    const isIos = Platform.OS === 'ios';
    const subscriptions = [
      Keyboard.addListener(isIos ? 'keyboardWillShow' : 'keyboardDidShow', ({ endCoordinates }) => {
        // Android does not count the navigation bar below the keyboard.
        setHeight(endCoordinates.height + (isIos ? 0 : insets.bottom));
      }),
      Keyboard.addListener(isIos ? 'keyboardWillHide' : 'keyboardDidHide', () => setHeight(0)),
    ];
    return () => subscriptions.forEach((subscription) => subscription.remove());
  }, [insets.bottom]);
  return height;
}

// Scrolls inside the space above the keyboard; a tap selects a result without closing the keyboard first.
export function MapSearchResults({ children }: PropsWithChildren) {
  if (Platform.OS === 'web') return children;
  return <ScrollView keyboardShouldPersistTaps="handled">{children}</ScrollView>;
}
