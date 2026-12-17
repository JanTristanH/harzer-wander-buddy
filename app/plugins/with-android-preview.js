const { withSettingsGradle } = require('expo/config-plugins');

module.exports = function withAndroidPreview(config) {
  return withSettingsGradle(config, (config) => {
    const settings = config.modResults;
    const anchor = 'expoAutolinking.useExpoModules()';
    const exclusion = "expoAutolinking.exclude = (expoAutolinking.exclude ?: []) + ['expo-dev-client', 'expo-dev-launcher', 'expo-dev-menu']";
    if (!settings.contents.includes(anchor)) {
      throw new Error('Cannot locate Expo autolinking in settings.gradle');
    }
    if (!settings.contents.includes(exclusion)) {
      settings.contents = settings.contents.replace(anchor, exclusion + '\n' + anchor);
    }
    return config;
  });
};
