import path from 'node:path';
import { addStripPhase, moveDebugInfoToSourceMap } from '../plugins/with-ios-size-optimization';

const xcode = require('xcode');

const STRIP = 'Strip symbols from prebuilt frameworks';
const EMBED = '[CP] Embed Pods Frameworks';

function loadProject() {
  const file = path.join(__dirname, '..', 'node_modules/react-native-svg/apple/RNSVG.xcodeproj/project.pbxproj');
  return xcode.project(file).parseSync();
}

function phaseNames(project: ReturnType<typeof loadProject>): string[] {
  return project.getFirstTarget().firstTarget.buildPhases.map((phase: { comment: string }) => phase.comment);
}

describe('with-ios-size-optimization plugin', () => {
  it('strips the frameworks before CocoaPods embeds and signs them', () => {
    const project = loadProject();
    project.addBuildPhase([], 'PBXShellScriptBuildPhase', EMBED, project.getFirstTarget().uuid, {
      shellPath: '/bin/sh',
      shellScript: 'true',
    });

    addStripPhase(project);
    addStripPhase(project);

    expect(phaseNames(project).slice(-2)).toEqual([STRIP, EMBED]);
    expect(project.writeSync().split(`name = "${STRIP}"`)).toHaveLength(2);
  });

  it('writes a source map in release builds only', () => {
    const project = loadProject();
    moveDebugInfoToSourceMap(project);
    expect(project.writeSync().match(/SOURCEMAP_FILE = .*/g)).toEqual([
      'SOURCEMAP_FILE = "$(DERIVED_FILE_DIR)/main.jsbundle.map";',
    ]);
  });
});
