/* eslint-disable no-undef */

// findBy*/waitFor default to 1 s. Cold transforms and busy CI runners can exceed
// that for modal render chains (e.g. app-announcement-host reconnect test).
require('@testing-library/react-native').configure({ asyncUtilTimeout: 5000 });

// AsyncStorage native module is unavailable under Jest; use the official mock.
jest.mock(
  '@react-native-async-storage/async-storage',
  () => require('@react-native-async-storage/async-storage/jest/async-storage-mock')
);

// Provide deterministic safe-area insets for components that rely on them.
jest.mock('react-native-safe-area-context', () => {
  const actual = jest.requireActual('react-native-safe-area-context');
  const inset = { top: 0, right: 0, bottom: 0, left: 0 };
  return {
    ...actual,
    useSafeAreaInsets: () => inset,
    SafeAreaProvider: ({ children }) => children,
    SafeAreaView: ({ children }) => children,
  };
});

// expo-image renders a heavy native component; a lightweight stub is enough.
jest.mock('expo-image', () => {
  const React = require('react');
  const { View } = require('react-native');
  return { Image: (props) => React.createElement(View, props) };
});

// expo-linear-gradient -> simple view.
jest.mock('expo-linear-gradient', () => {
  const React = require('react');
  const { View } = require('react-native');
  return { LinearGradient: (props) => React.createElement(View, props) };
});

// Icon fonts load asynchronously and trigger act() warnings; stub the icons.
const mockVectorIcon = () => {
  const React = require('react');
  const { Text } = require('react-native');
  return function MockIcon(props) { return React.createElement(Text, props, null); };
};
jest.mock('@expo/vector-icons/Feather', () => ({ __esModule: true, default: mockVectorIcon() }));
jest.mock('@expo/vector-icons/Ionicons', () => ({ __esModule: true, default: mockVectorIcon() }));
jest.mock('@expo/vector-icons/MaterialIcons', () => ({ __esModule: true, default: mockVectorIcon() }));

// The root layout provides GestureHandlerRootView; screens rendered in isolation do not have it.
jest.mock('react-native-gesture-handler/lib/module/v3/detectors/useEnsureGestureHandlerRootView', () => ({
  useEnsureGestureHandlerRootView: () => {},
}));

// UI-thread animations have no native runtime in Jest.
jest.mock('react-native-reanimated', () => ({
  ...require('react-native-reanimated/mock'),
  useReducedMotion: () => false,
}));

// Storage consumers test their serialization separately from the native AES adapter.
jest.mock('@/lib/private-storage', () => {
  const storage = require('@react-native-async-storage/async-storage');
  const privateStorage = storage.default ?? storage;
  return {
    privateStorage, draftStorage: privateStorage,
    isEncrypted: () => true,
    seal: async (_name, value) => value,
    unseal: async (_name, value) => value,
  };
});
