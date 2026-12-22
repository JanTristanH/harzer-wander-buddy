/** @type {import('jest').Config} */
module.exports = {
  preset: 'jest-expo',
  setupFiles: ['react-native-gesture-handler/jestSetup'],
  setupFilesAfterEnv: ['<rootDir>/jest.setup.js'],
  // Leave room for several 5 s async waits in one test before Jest aborts it.
  testTimeout: 20000,
  // scripts/*.test.cjs use node:test; Jest 30 would pick them up as well.
  testPathIgnorePatterns: ['/node_modules/', '<rootDir>/scripts/'],
  // Neither Reanimated nor Worklets has a native runtime in Jest; this selects their JS implementations.
  resolver: 'react-native-reanimated/jest/resolver',
  moduleNameMapper: {
    '^@/(.*)$': '<rootDir>/$1',
    '^react-native-worklets$': 'react-native-worklets/src/mock',
  },
  transformIgnorePatterns: [
    'node_modules/(?!((jest-)?react-native|@react-native(-community)?|expo(nent)?|@expo(nent)?/.*|@expo-google-fonts/.*|react-navigation|standard-navigation|@unimodules/.*|unimodules|sentry-expo|native-base|react-native-svg|react-native-gesture-handler|react-native-reanimated|react-native-safe-area-context|@react-native-async-storage/.*))',
  ],
  collectCoverageFrom: [
    'components/**/*.{ts,tsx}',
    'lib/**/*.{ts,tsx}',
    'app/**/*.{ts,tsx}',
  ],
};
