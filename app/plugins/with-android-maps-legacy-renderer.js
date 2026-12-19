const { withAppBuildGradle, withMainApplication } = require('@expo/config-plugins');

// Google's LATEST Android renderer draws map pins late while panning, so they
// pop in at the edges. LEGACY draws them sliding over the edge like iOS.
// react-native-maps' googleRenderer prop does not reach native code under the
// New Architecture, and only the first MapsInitializer call picks the renderer,
// so request LEGACY before any map exists.
const MARKER = '// HWB maps legacy renderer';
const CALL = `    ${MARKER}
    com.google.android.gms.maps.MapsInitializer.initialize(
      this,
      com.google.android.gms.maps.MapsInitializer.Renderer.LEGACY,
      null
    )`;
// Same version expression as react-native-maps, which keeps the SDK private.
const DEPENDENCY = `    ${MARKER}
    implementation "com.google.android.gms:play-services-maps:\${rootProject.ext.has('playServicesVersion') ? rootProject.ext.get('playServicesVersion') : '18.2.0'}"`;

function addLegacyRenderer(contents) {
  if (contents.includes(MARKER)) return contents;
  const anchor = /override fun onCreate\(\) \{\n\s*super\.onCreate\(\)\n/;
  if (!anchor.test(contents)) {
    throw new Error('Expo MainApplication.onCreate changed; review the maps renderer plugin.');
  }
  return contents.replace(anchor, (match) => `${match}${CALL}\n`);
}

function addMapsDependency(contents) {
  if (contents.includes(MARKER)) return contents;
  const anchor = /\ndependencies \{\n/;
  if (!anchor.test(contents)) {
    throw new Error('Expo app/build.gradle changed; review the maps renderer plugin.');
  }
  return contents.replace(anchor, (match) => `${match}${DEPENDENCY}\n`);
}

module.exports = function withAndroidMapsLegacyRenderer(config) {
  config = withAppBuildGradle(config, (config) => {
    config.modResults.contents = addMapsDependency(config.modResults.contents);
    return config;
  });
  return withMainApplication(config, (config) => {
    if (config.modResults.language !== 'kt') {
      throw new Error('The maps renderer plugin requires a Kotlin MainApplication.');
    }
    config.modResults.contents = addLegacyRenderer(config.modResults.contents);
    return config;
  });
};

module.exports.addLegacyRenderer = addLegacyRenderer;
module.exports.addMapsDependency = addMapsDependency;
