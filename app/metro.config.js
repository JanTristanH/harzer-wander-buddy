const path = require("path");
const { getDefaultConfig } = require("expo/metro-config");
const { resolve } = require("metro-resolver");

const config = getDefaultConfig(__dirname);
const baseResolveRequest = config.resolver.resolveRequest || resolve;

config.resolver.resolveRequest = (context, moduleName, platform) => {
  if (platform === "web" && moduleName === "react-native-maps") {
    return {
      type: "sourceFile",
      filePath: path.resolve(__dirname, "web/react-native-maps.tsx"),
    };
  }

  return baseResolveRequest(context, moduleName, platform);
};

// Every iPhone uses @2x or @3x images, but each @1x file still takes up at least 4 KB there. Xcode sets
// PLATFORM_NAME for the bundle inside the iOS app. Android, web and OTA updates keep all sizes.
if (process.env.PLATFORM_NAME?.startsWith("iphone")) {
  config.transformer.assetPlugins = [require.resolve("./scripts/drop-1x-images.js"), ...config.transformer.assetPlugins];
}

module.exports = config;
