// Metro asset plugin, used by metro.config.js for the bundle inside the iOS app. Images of packages
// stay complete: OTA updates list them (assetPatternsToBeBundled) and would download a missing size.
module.exports = function drop1xImages(asset) {
  if (asset.fileSystemLocation.includes('/node_modules/') || !asset.scales.some((scale) => scale >= 2)) return asset;
  const kept = asset.scales.map((scale, index) => ({ scale, file: asset.files[index] })).filter(({ scale }) => scale !== 1);
  return { ...asset, scales: kept.map(({ scale }) => scale), files: kept.map(({ file }) => file) };
};
