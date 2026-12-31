// https://docs.expo.dev/guides/using-eslint/
const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');

module.exports = defineConfig([
  expoConfig,
  {
    ignores: ['dist/*'],
  },
  {
    // SDK 58 brings the React Compiler rules of eslint-plugin-react-hooks 7. Existing code reads
    // refs during render (e.g. Animated values); adopt these rules separately from SDK upgrades.
    rules: {
      'react-hooks/immutability': 'off',
      'react-hooks/preserve-manual-memoization': 'off',
      'react-hooks/purity': 'off',
      'react-hooks/refs': 'off',
      'react-hooks/set-state-in-effect': 'off',
    },
  },
  {
    // The library alone ignores the window controls on iPad, which then cover the back button.
    files: ['app/**', 'components/**', 'hooks/**', 'lib/**'],
    rules: {
      'no-restricted-imports': ['error', {
        paths: [{
          name: 'react-native-safe-area-context',
          importNames: ['SafeAreaView', 'useSafeAreaInsets'],
          message: "Import it from '@/components/safe-area'.",
        }],
      }],
    },
  },
]);
