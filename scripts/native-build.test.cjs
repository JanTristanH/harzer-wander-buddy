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
  const stubs = 'gh() { echo "$BACKEND"; }\neas() { echo "eas $*" >&2; case "$1 $*" in '
    + 'integrations:asc:status*) echo "$ASC" ;; integrations:github:status*) echo "$GITHUB_LINK" ;; '
    + 'submit*ios*) return "${IOS_SUBMIT_EXIT:-0}" ;; build*--json*) echo "$BUILDS"; return "${BUILD_EXIT:-0}" ;; esac; }\n';
  const { status, stdout, stderr } = spawnSync('bash', ['-e', '-o', 'pipefail', '-c', stubs + script], {
    encoding: 'utf8',
    env: {
      PATH: process.env.PATH, GITHUB_REF: 'refs/heads/main', GITHUB_REPOSITORY: 'owner/repo', GITHUB_SHA: 'sha',
      BUILD_PROFILE: 'production', WAIT_FOR_BUILD: 'true', BACKEND: 'success', ...env,
    },
  });
  return { status, output: stdout + stderr };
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

const finished = (platform, status = 'FINISHED') => ({ platform, status, id: `${platform}-id` });
const build = (env, builds = [], exit = 0) =>
  runStep('Build on EAS', { ...env, BUILDS: JSON.stringify(builds), BUILD_EXIT: String(exit) });
const PLAY = /eas submit --platform android --profile production --id ANDROID-id .*--wait/;
const TESTFLIGHT = /eas submit --platform ios --profile production --id IOS-id .*--wait/;

test('finished builds are only uploaded to the stores that were opted in', () => {
  const none = build(uploads(false, false, 'all'));
  assert.equal(none.status, 0);
  assert.match(none.output, /eas build --platform all /);
  assert.doesNotMatch(none.output, /submit|integrations/);

  const all = [finished('ANDROID'), finished('IOS')];
  for (const [play, testflight, platform] of [[true, false, 'android'], [false, true, 'ios'], [true, true, 'all']]) {
    const { status, output } = build(uploads(play, testflight, platform), all);
    assert.equal(status, 0);
    assert.match(output, new RegExp(`eas build --platform ${platform} .*--wait --json`));
    assert.equal(PLAY.test(output), play);
    assert.equal(TESTFLIGHT.test(output), testflight);
  }
  assert.match(workflow, /if: inputs\.play_closed_test \|\| inputs\.testflight\n/);
  assert.match(workflow, /WAIT_FOR_BUILD: \$\{\{ inputs\.wait \|\| inputs\.play_closed_test \|\| inputs\.testflight \}\}/);
});

test('a failed or canceled build fails the job but does not hold back the other platform', () => {
  const partial = build(uploads(true, true, 'all'), [finished('ANDROID', 'ERRORED'), finished('IOS')], 1);
  assert.equal(partial.status, 1);
  assert.doesNotMatch(partial.output, PLAY);
  assert.match(partial.output, TESTFLIGHT);

  const canceled = build(uploads(false, true, 'ios'), [finished('IOS', 'CANCELED')]);
  assert.equal(canceled.status, 1);
  assert.doesNotMatch(canceled.output, TESTFLIGHT);
});

test('the external group never blocks the upload, but a missing connection is pointed out', () => {
  const ios = [finished('IOS')];
  const run = env => build({ ...uploads(false, true, 'ios'), ...env }, ios);
  const connected = { ASC: '{"status":"connected"}', GITHUB_LINK: '{"connected":true}' };

  const automatic = run(connected);
  assert.equal(automatic.status, 0);
  assert.match(automatic.output, /::notice /);
  assert.doesNotMatch(automatic.output, /::warning /);

  // Not connected, revoked key, or the status command itself failed (no output).
  for (const env of [{ ASC: '{"status":"not-connected"}' }, { ASC: '{"status":"invalid"}' }, { ASC: '' }, { GITHUB_LINK: '{"connected":false}' }]) {
    const { status, output } = run({ ...connected, ...env });
    assert.equal(status, 0);
    assert.match(output, /::warning .*Extern/);
    assert.doesNotMatch(output, /::notice /);
  }

  const failed = run({ ...connected, IOS_SUBMIT_EXIT: '1' });
  assert.equal(failed.status, 1);
  assert.doesNotMatch(failed.output, /::(notice|warning) /);
});
