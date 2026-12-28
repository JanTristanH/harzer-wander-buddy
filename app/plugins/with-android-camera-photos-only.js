const { AndroidConfig, withAndroidManifest, withGradleProperties } = require('@expo/config-plugins');

// The app only takes photos with expo-camera. Its plugin can switch off the barcode scanner, but
// neither the document scanner nor the manifest entry that makes Google Play download a scanner.
// Both switches only work because package.json builds expo-camera from source on Android: the
// prebuilt library always brings the ML Kit scanners along.
const PROPERTY = 'expo.camera.document-scanner-enabled';
const META_DATA = 'com.google.mlkit.vision.DEPENDENCIES';

function disableDocumentScanner(properties) {
  const existing = properties.find((item) => item.type === 'property' && item.key === PROPERTY);
  if (existing) existing.value = 'false';
  else properties.push({ type: 'property', key: PROPERTY, value: 'false' });
  return properties;
}

function removeScannerDownload(manifest) {
  AndroidConfig.Manifest.ensureToolsAvailable(manifest);
  const application = AndroidConfig.Manifest.getMainApplicationOrThrow(manifest);
  application['meta-data'] = [
    ...(application['meta-data'] ?? []).filter((item) => item.$['android:name'] !== META_DATA),
    { $: { 'android:name': META_DATA, 'tools:node': 'remove' } },
  ];
  return manifest;
}

module.exports = function withAndroidCameraPhotosOnly(config) {
  config = withGradleProperties(config, (config) => {
    disableDocumentScanner(config.modResults);
    return config;
  });
  return withAndroidManifest(config, (config) => {
    removeScannerDownload(config.modResults);
    return config;
  });
};

module.exports.disableDocumentScanner = disableDocumentScanner;
module.exports.removeScannerDownload = removeScannerDownload;
