const { execFileSync } = require('node:child_process');
const { appendFileSync, readFileSync } = require('node:fs');
const jobs = ['docker', 'backend', 'app', 'release', 'static', 'preview'];
const all = () => Object.fromEntries(jobs.map(job => [job, true]));

// Deliberately narrow: Markdown under app/assets or a future unknown path may
// be runtime input. Unknown files run everything rather than silently losing CI.
function documentation(path) {
  return /^(docs|founder)\/.*\.md$/i.test(path) ||
    /^docs\/(app-store|screenshots|design|pr-tests)\/.*\.(png|jpe?g|webp|svg|gif|pdf|txt|json)$/i.test(path) ||
    /^(?:.*\/)?(?:README|CHANGELOG|AGENTS)\.md$/i.test(path) || path === 'app/xTODO.md';
}
// Only feature PRs use the shorter path. Pushes and release PRs keep full coverage.
function uiFile(path) {
  return /^app\/(app|components|__tests__)\/.+\.tsx?$/.test(path) &&
    !/(?:^|\/)(_layout|\+html|.*\.web|.*\.d)\.tsx?$/.test(path);
}
function relatedFiles(paths) {
  const app = paths.filter(path => path.startsWith('app/') && !documentation(path));
  if (!app.every(uiFile)) return [];
  const files = app.map(path => path.slice(4));
  return JSON.stringify(files).length <= 16000 ? files : [];
}
function selectJobs(paths, force = false, featurePR = false) {
  if (force || !Array.isArray(paths) || paths.length === 0) return all();
  const selected = Object.fromEntries(jobs.map(job => [job, false]));
  for (const path of paths) {
    if (typeof path !== 'string' || !path || path.includes('..')) return all();
    if (documentation(path)) continue;
    let affected;
    if (path.startsWith('.github/')) return all();
    if (path.startsWith('app/__tests__/') || /^app\/jest\.(config|setup)\.js$/.test(path)) affected = ['app'];
    else if (path.startsWith('backend/hwb/test/')) affected = ['backend'];
    else if (featurePR && uiFile(path)) affected = ['app', 'preview'];
    else if (featurePR && /^app\/(lib|hooks|constants)\//.test(path) && !path.endsWith('.web.ts') && !path.endsWith('.web.tsx')) {
      affected = ['app', 'preview'];
      if (['app/lib/static-website.ts', 'app/lib/query-persistence.ts'].includes(path)) affected.push('static');
    } else if (path.startsWith('app/')) affected = ['app', 'docker', 'static', 'preview'];
    else if (path.startsWith('backend/')) affected = ['backend', 'docker', 'preview'];
    else if (path.startsWith('.agents/skills/hwb-sites-preview/')) affected = ['static'];
    else if (path === 'scripts/build-static-website.mjs') affected = ['static'];
    else if (featurePR && /^scripts\/(prepare-backmerge-pr|prepare-promotion-pr|publish-prepared-releases)(\.test)?\.cjs$/.test(path)) affected = ['release'];
    else if (featurePR && (path === 'scripts/export-public-stamps.py' || path.startsWith('scripts/tests/'))) continue;
    else if (path.startsWith('scripts/')) affected = ['release', 'preview'];
    else if (path.startsWith('deploy/')) affected = ['docker', 'preview'];
    else return all();
    for (const job of affected) selected[job] = true;
  }
  return selected;
}
function changedPaths(eventName, event, git = args => execFileSync('git', args, { encoding: 'utf8' })) {
  let range;
  if (eventName === 'pull_request') {
    const base = event.pull_request?.base?.sha;
    const head = event.pull_request?.head?.sha;
    if (!/^[a-f0-9]{40}$/.test(base) || !/^[a-f0-9]{40}$/.test(head)) throw new Error('Missing PR SHAs');
    range = `${base}...${head}`;
  } else if (eventName === 'push') {
    if (![event.before, event.after].every(sha => /^[a-f0-9]{40}$/.test(sha) && !/^0+$/.test(sha))) throw new Error('No usable push range');
    range = `${event.before}..${event.after}`;
  } else throw new Error('No diff for this event');
  // Disable rename detection so both old and new paths are checked; NUL keeps
  // spaces, newlines and shell metacharacters in filenames intact. No API cap.
  return git(['diff', '--name-only', '--no-renames', '-z', range, '--']).split('\0').filter(Boolean);
}
async function previewChangesRelevant({ github, context, pr }) {
  try {
    const files = await github.paginate(github.rest.pulls.listFiles, {
      ...context.repo, pull_number: pr.number, per_page: 100,
    });
    // GitHub caps PR file listings at 3000. An incomplete or racing listing
    // must never suppress a deployment.
    if (files.length !== pr.changed_files || files.length >= 3000) return true;
    const { data: current } = await github.rest.pulls.get({ ...context.repo, pull_number: pr.number });
    if (current.head.sha !== pr.head.sha) return true;
    return selectJobs(files.flatMap(file => [file.filename, file.previous_filename].filter(Boolean))).preview;
  } catch {
    return true;
  }
}
function requiresLegacyDockerBuild(paths, ref = '') {
  if (ref === 'refs/heads/main') return true;
  if (!Array.isArray(paths)) return false;
  return paths.some(path => path === 'Dockerfile' || path === '.dockerignore');
}
if (require.main === module) {
  let selected;
  let files = [];
  let dockerLegacy = process.env.GITHUB_REF === 'refs/heads/main';
  try {
    const event = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, 'utf8'));
    const force = process.env.FORCE_FULL === 'true';
    const paths = force ? [] : changedPaths(process.env.GITHUB_EVENT_NAME, event);
    const featurePR = process.env.GITHUB_EVENT_NAME === 'pull_request' && event.pull_request.base.ref === 'develop' &&
      event.pull_request.head.ref !== 'main';
    selected = selectJobs(paths, force, featurePR);
    dockerLegacy = requiresLegacyDockerBuild(paths, process.env.GITHUB_REF);
    if (featurePR && !force && !selected.docker && !selected.release) files = relatedFiles(paths);
  } catch (error) {
    console.warn(`Cannot safely determine changes; running all jobs: ${error.message}`);
    selected = all();
  }
  for (const [job, value] of Object.entries(selected)) appendFileSync(process.env.GITHUB_OUTPUT, `${job}=${value}\n`);
  appendFileSync(process.env.GITHUB_OUTPUT, `docker_legacy=${dockerLegacy}\n`);
  appendFileSync(process.env.GITHUB_OUTPUT, `related_files=${JSON.stringify(files)}\n`);
  console.log({ ...selected, docker_legacy: dockerLegacy });
}
module.exports = { relatedFiles, selectJobs, changedPaths, documentation, previewChangesRelevant, requiresLegacyDockerBuild };
