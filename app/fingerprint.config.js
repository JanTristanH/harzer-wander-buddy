/** @type {import('expo/fingerprint').Config} */
module.exports = {
  // SDK 58 defaults to 'balanced', which reduces native modules to name@version.
  // Hash their files so changes in modules/ or patched packages need a new native build.
  preset: 'strict',
  // SemVer and EAS build numbers do not change native API compatibility.
  // Keep Expo's default script normalization when adding this exclusion.
  sourceSkips: [
    'ExpoConfigVersions',
    'PackageJsonAndroidAndIosScriptsIfNotContainRun',
  ],
};
