const { withGradleProperties } = require('@expo/config-plugins');

const EXCLUDED_RESOURCES = ['org/bouncycastle/pqc/**'];

function upsertProperty(properties, key, value) {
  const existing = properties.find((item) => item.type === 'property' && item.key === key);
  if (existing) {
    existing.value = value;
  } else {
    properties.push({ type: 'property', key, value });
  }
}

function applySizeOptimizationProperties(properties) {
  // Pre-optimized 8-bit palette PNGs can be inflated back by AAPT2 PNG crunching.
  upsertProperty(properties, 'android.enablePngCrunchInReleaseBuilds', 'false');
  // The app uses animated WebP rather than GIF, so Fresco's native GIF decoders are unused.
  upsertProperty(properties, 'expo.gif.enabled', 'false');

  const excludesKey = 'android.packagingOptions.excludes';
  const existingExcludes = properties.find(
    (item) => item.type === 'property' && item.key === excludesKey
  );
  const entries = (existingExcludes?.value || '')
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean);
  for (const pattern of EXCLUDED_RESOURCES) {
    if (!entries.includes(pattern)) {
      entries.push(pattern);
    }
  }
  upsertProperty(properties, excludesKey, entries.join(','));
  return properties;
}

module.exports = function withAndroidSizeOptimization(config) {
  return withGradleProperties(config, (config) => {
    applySizeOptimizationProperties(config.modResults);
    return config;
  });
};

module.exports.applySizeOptimizationProperties = applySizeOptimizationProperties;
