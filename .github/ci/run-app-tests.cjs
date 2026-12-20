// Run from app/. Pass paths as arguments, never interpolate PR filenames into shell code.
const { execFileSync } = require('node:child_process');
const { existsSync } = require('node:fs');
const { availableParallelism } = require('node:os');

function testArgs(files, listTests, exists = existsSync) {
  if (!files.length || !files.every(exists)) return [];
  const tests = listTests(files);
  return tests.length ? ['--runTestsByPath', ...tests] : [];
}

if (require.main === module) {
  const jest = require.resolve('jest/bin/jest', { paths: [process.cwd()] });
  const run = args => execFileSync(process.execPath, [jest, '--config', 'jest.config.js', '--watchman=false', ...args],
    { stdio: args.includes('--listTests') ? ['ignore', 'pipe', 'inherit'] : 'inherit', encoding: 'utf8' });
  const files = JSON.parse(process.env.RELATED_FILES || '[]');
  const args = testArgs(files, paths => JSON.parse(run(['--runInBand', '--listTests', '--json', '--findRelatedTests', ...paths])));
  const workers = Math.max(2, Math.min(4, availableParallelism()));
  console.log(args.length ? `Running ${args.length - 1} related suites` : 'Running all app suites');
  run([`--maxWorkers=${workers}`, ...args]);
}

module.exports = { testArgs };
