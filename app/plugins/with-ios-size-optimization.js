const { withXcodeProject } = require('@expo/config-plugins');

const PHASE_NAME = 'Strip symbols from prebuilt frameworks';

// React Native, Hermes and the Expo modules arrive as prebuilt frameworks that still contain
// their local symbols. Xcode strips only the app binary, and CocoaPods copies the frameworks as
// they are. Archives therefore strip the copies in the build folder before CocoaPods embeds and
// signs them; global symbols stay. Where the vendor ships no dSYM, one is created first, so crash
// reports keep the function names.
const STRIP_SCRIPT = `set -euo pipefail
if [[ "\${DEPLOYMENT_POSTPROCESSING:-NO}" != "YES" || ! -d "\${PODS_XCFRAMEWORKS_BUILD_DIR:-}" ]]; then
  exit 0
fi
vendor_dsyms="$(find "$PODS_ROOT" "$PODS_XCFRAMEWORKS_BUILD_DIR" -type d -name '*.framework.dSYM' -prune)"
find "$PODS_XCFRAMEWORKS_BUILD_DIR" -type d -name '*.framework' -prune -print0 | while IFS= read -r -d '' framework; do
  name="$(basename "$framework" .framework)"
  binary="$framework/$name"
  if [[ "$(file -b "$binary")" != *"dynamically linked shared library"* ]]; then
    continue
  fi
  if [[ "$vendor_dsyms" != *"/$name.framework.dSYM"* ]]; then
    if ! xcrun dsymutil "$binary" -o "$DWARF_DSYM_FOLDER_PATH/$name.framework.dSYM" >/dev/null 2>&1; then
      echo "warning: Kept the symbols of $name, because no dSYM could be created"
      continue
    fi
  fi
  xcrun strip -S -x "$binary"
done
`;

function addStripPhase(project) {
  const phases = project.hash.project.objects.PBXShellScriptBuildPhase ?? {};
  if (Object.values(phases).some((phase) => phase.name === JSON.stringify(PHASE_NAME))) return project;

  const target = project.getFirstTarget();
  const { buildPhase } = project.addBuildPhase([], 'PBXShellScriptBuildPhase', PHASE_NAME, target.uuid, {
    shellPath: '/bin/bash',
    shellScript: STRIP_SCRIPT,
  });
  buildPhase.alwaysOutOfDate = 1;

  // On a clean prebuild CocoaPods adds its phase afterwards. In an existing project it is already there.
  const order = target.firstTarget.buildPhases;
  const embed = order.findIndex((phase) => phase.comment === '[CP] Embed Pods Frameworks');
  if (embed !== -1) order.splice(embed, 0, order.pop());
  return project;
}

// Without a source map, React Native's build script leaves Hermes' debug info in the bundle. OTA
// updates and Android builds already go without it.
function moveDebugInfoToSourceMap(project) {
  const target = project.getFirstTarget().firstTarget;
  const lists = project.pbxXCConfigurationList();
  const configurations = project.pbxXCBuildConfigurationSection();
  for (const { value } of lists[target.buildConfigurationList].buildConfigurations) {
    if (configurations[value].name === 'Release') {
      configurations[value].buildSettings.SOURCEMAP_FILE = '"$(DERIVED_FILE_DIR)/main.jsbundle.map"';
    }
  }
  return project;
}

module.exports = function withIosSizeOptimization(config) {
  return withXcodeProject(config, (config) => {
    addStripPhase(config.modResults);
    moveDebugInfoToSourceMap(config.modResults);
    return config;
  });
};

module.exports.addStripPhase = addStripPhase;
module.exports.moveDebugInfoToSourceMap = moveDebugInfoToSourceMap;
