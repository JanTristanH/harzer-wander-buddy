const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');

const workflow = readFileSync(join(__dirname, '../.github/workflows/native-build.yml'), 'utf8');

// Runs a step's real shell script; gh and eas are replaced by shell functions.
function runStep(name, env) {
  const step = workflow.split(/^ {6}- /m).find(part => part.startsWith(`name: ${name}\n`));
  assert.ok(step, `step "${name}" not found`);
  const script = step.split('run: |\n')[1].replace(/^ {10}/gm, '');
  const stubs = 'gh() { echo "$BACKEND"; }\neas() { echo "eas $*"; }\n';
  const { status, stdout } = spawnSync('bash', ['-e', '-o', 'pipefail', '-c', stubs + script], {
    encoding: 'utf8',
    env: {
      PATH: process.env.PATH, GITHUB_REF: 'refs/heads/main', GITHUB_REPOSITORY: 'owner/repo', GITHUB_SHA: 'sha',
      BUILD_PROFILE: 'production', WAIT_FOR_BUILD: 'true', BACKEND: 'success', ...env,
    },
  });
  return { status, stdout };
}
const uploads = (play, testflight, platform) => ({
  PLAY_CLOSED_TEST: String(play), TESTFLIGHT: String(testflight), BUILD_PLATFORM: platform,
});
const check = env => runStep('Check store upload conditions', env).status;

test('store uploads only run for exactly the platforms that were opted in', () => {
  const matching = { 'true/false': 'android', 'false/true': 'ios', 'true/true': 'all' };
  for (const [options, expected] of Object.entries(matching)) {
    const [play, testflight] = options.split('/');
    for (const platform of ['android', 'ios', 'all']) {
      assert.equal(check(uploads(play, testflight, platform)), platform === expected ? 0 : 1, `${options} ${platform}`);
    }
  }
});

test('store uploads require main, production and a deployed backend', () => {
  for (const env of [uploads(true, false, 'android'), uploads(false, true, 'ios'), uploads(true, true, 'all')]) {
    assert.equal(check({ ...env, GITHUB_REF: 'refs/heads/develop' }), 1);
    assert.equal(check({ ...env, BUILD_PROFILE: 'preview' }), 1);
    assert.equal(check({ ...env, BACKEND: 'failure' }), 1);
    assert.equal(check({ ...env, BACKEND: 'missing or still running' }), 1);
  }
});

test('EAS only submits when an upload option is set', () => {
  const build = env => runStep('Build on EAS', env).stdout;
  assert.doesNotMatch(build(uploads(false, false, 'all')), /submit/);
  for (const env of [uploads(true, false, 'android'), uploads(false, true, 'ios'), uploads(true, true, 'all')]) {
    assert.match(build(env), new RegExp(`--platform ${env.BUILD_PLATFORM} .*--wait --auto-submit-with-profile production`));
  }
  assert.match(workflow, /if: inputs\.play_closed_test \|\| inputs\.testflight\n/);
  assert.match(workflow, /WAIT_FOR_BUILD: \$\{\{ inputs\.wait \|\| inputs\.play_closed_test \|\| inputs\.testflight \}\}/);
});
