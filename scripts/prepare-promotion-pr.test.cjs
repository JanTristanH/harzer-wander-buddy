const { test } = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { promotionDetails, updateBody, preparePromotion, inspectPreparation } = require('./prepare-promotion-pr.cjs');
const { loadPlan } = require('./publish-prepared-releases.cjs');
const release = { path: 'app', version: '1.6.0', notes: 'New filters' };
const inputs = { releases: [release], mainManifest: { app: '1.5.3' }, pending: [], changedAfterPreparation: false };

test('ready promotion has conventional title, versions, notes and merge instructions', () => {
  const result = promotionDetails(inputs);
  assert.equal(result.draft, false);
  assert.equal(result.title, 'chore(release): promote develop to main (App 1.6.0)');
  assert.match(result.body, /New filters/);
  assert.match(result.body, /Merge-Commit/);
});
test('open version PRs keep the promotion draft and linked', () => {
  const result = promotionDetails({ ...inputs, pending: [{ number: 42, title: 'chore: release app' }] });
  assert.equal(result.draft, true);
  assert.match(result.body, /#42/);
});
test('baseline versions without a new prepared release remain draft', () => {
  assert.equal(promotionDetails({ ...inputs, mainManifest: { app: '1.6.0' } }).draft, true);
});
test('source changes after the version bump require another review', () => {
  assert.equal(promotionDetails({ ...inputs, changedAfterPreparation: true }).draft, true);
});
test('updates generated content while preserving user notes', () => {
  const first = promotionDetails(inputs).body;
  const next = promotionDetails({ ...inputs, pending: [{ number: 7, title: 'release' }] }).body;
  assert.equal(updateBody(`User introduction\n${first}\nUser conclusion`, next), `User introduction\n${next}\nUser conclusion`);
  assert.equal(updateBody('Existing notes', next), `Existing notes\n\n${next}`);
});
function mocks({ existing = [], pending = [], eventName = 'workflow_dispatch', tip = 'tested', changed = '' } = {}) {
  const calls = [];
  const deps = {
    context: { repo: { owner: 'owner', repo: 'repo' }, sha: 'tested', eventName },
    core: { info() {}, summary: { addLink() { return this; }, async write() {} } },
    readPlan: () => [release],
    runGit: (...args) => ({
      'rev-list': '3',
      show: args[1].startsWith('bump:') ? '{"app":"1.6.0"}' : '{"app":"1.5.3"}',
      log: 'bump',
      diff: changed,
    })[args[0]],
    github: {
      rest: {
        git: { getRef: async () => ({ data: { object: { sha: tip } } }) },
        pulls: {
          list() {},
          create: async data => { calls.push(['create', data]); return { data: { html_url: 'https://example.org/1' } }; },
          update: async data => calls.push(['update', data]),
        },
      },
      paginate: async (_, query) => query.base === 'main' ? existing : pending,
      graphql: async (query, variables) => calls.push(['graphql', query, variables]),
    },
  };
  return { deps, calls };
}
test('manual preparation creates a draft while versions are still open', async () => {
  const { deps, calls } = mocks({ pending: [{ number: 2, title: 'release', labels: [{ name: 'autorelease: pending' }] }] });
  await preparePromotion(deps);
  assert.equal(calls[0][0], 'create');
  assert.equal(calls[0][1].draft, true);
  assert.equal(calls[0][1].head, 'develop');
  assert.equal(calls[0][1].base, 'main');
});
test('push refreshes the existing PR and marks it ready after preparation merges', async () => {
  const { deps, calls } = mocks({ eventName: 'push', existing: [{ number: 9, node_id: 'node', draft: true, body: 'User notes', html_url: 'url' }] });
  await preparePromotion(deps);
  assert.equal(calls[0][0], 'update');
  assert.match(calls[0][1].body, /User notes/);
  assert.match(calls[1][1], /markPullRequestReadyForReview/);
});
test('new changes return an existing ready PR to draft', async () => {
  const { deps, calls } = mocks({ changed: 'app/new-feature.ts', existing: [{ number: 9, node_id: 'node', draft: false, html_url: 'url' }] });
  await preparePromotion(deps);
  assert.match(calls[1][1], /convertPullRequestToDraft/);
});
test('pushes do not create promotion PRs before manual preparation', async () => {
  const { deps, calls } = mocks({ eventName: 'push' });
  await preparePromotion(deps);
  assert.deepEqual(calls, []);
});
test('stale tested runs never update a newer promotion', async () => {
  const { deps, calls } = mocks({ tip: 'newer' });
  await preparePromotion(deps);
  assert.deepEqual(calls, []);
});
test('failed tests return an existing ready promotion to draft', async () => {
  const { deps, calls } = mocks({ eventName: 'push', existing: [{ number: 9, node_id: 'node', draft: false, html_url: 'url' }] });
  await preparePromotion({ ...deps, testsPassed: false });
  assert.match(calls[0][1].body, /CI-Prüfungen/);
  assert.match(calls[1][1], /convertPullRequestToDraft/);
});

test('each prepared component requires a refresh for its current source', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'prepared-release-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  const write = (file, value) => fs.writeFileSync(path.join(root, file), value);
  const writeJSON = (file, value) => write(file, JSON.stringify(value));
  const commit = message => {
    git('add', '.');
    git('commit', '-m', message);
    return git('rev-parse', 'HEAD');
  };
  const paths = ['app', 'backend/hwb'];
  const manifest = {};
  function prepare(component, version) {
    manifest[component] = version;
    writeJSON('.release-please-manifest.json', manifest);
    writeJSON(`${component}/package.json`, { version });
    writeJSON(`${component}/package-lock.json`, { version, packages: { '': { version } } });
    write(`${component}/CHANGELOG.md`, `## ${version}\n\nOriginal notes\n`);
  }
  git('init');
  git('config', 'user.name', 'Test');
  git('config', 'user.email', 'test@example.org');
  writeJSON('release-please-config.json', { packages: { app: { component: 'app' }, 'backend/hwb': { component: 'cap' } } });
  for (const component of paths) {
    fs.mkdirSync(path.join(root, component), { recursive: true });
    prepare(component, '1.0.0');
  }
  git('update-ref', 'refs/remotes/origin/main', commit('Published baseline'));
  prepare('app', '2.0.0');
  commit('Prepare app release');
  write('app/feature', 'App follow-up');
  commit('Change app before CAP bump');
  prepare('backend/hwb', '3.0.0');
  const capBump = commit('Prepare CAP release');
  write('backend/hwb/feature', 'CAP follow-up');
  const source = commit('Change CAP after bump');
  const inspect = () => inspectPreparation(git, () => loadPlan(root, git));
  const refresh = (component, anchor) => write(`${component}/CHANGELOG.md`,
    `## ${manifest[component]}\n\nOriginal notes\n\n### Nachträge\n\n- Follow-up\n\n<!-- release-refresh: ${anchor} -->\n`);

  assert.equal(inspect().changedAfterPreparation, true);
  refresh('app', source);
  refresh('backend/hwb', capBump);
  commit('Document app and outdated CAP follow-ups');
  assert.equal(inspect().changedAfterPreparation, true);
  assert.deepEqual(inspect().refreshed.map(item => item.path), ['app']);
  refresh('backend/hwb', source);
  commit('Document CAP follow-up at the current source');
  const updated = inspect();
  assert.equal(updated.changedAfterPreparation, false);
  assert.deepEqual(updated.refreshed.map(item => item.path), paths);
  assert.doesNotMatch(updated.releases[1].notes, /release-refresh/);
  assert.match(updated.releases[1].notes, /Follow-up/);
  assert.equal(promotionDetails({ ...updated, pending: [] }).draft, false);
  git('tag', 'cap-v3.0.0');
  assert.equal(inspect().changedAfterPreparation, true);
  git('tag', '-d', 'cap-v3.0.0');
  write('app/feature', 'Another app change');
  commit('Change app again');
  assert.equal(inspect().changedAfterPreparation, true);
  assert.deepEqual(inspect().refreshed.map(item => item.path), ['backend/hwb']);
});
