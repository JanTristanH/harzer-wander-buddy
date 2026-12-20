const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');

// Google Cloud Build's main trigger uses the legacy Docker builder without BuildKit.
// Most CI runs use BuildKit for GHA layer caching and parallel stages; this guard
// rejects BuildKit-only syntax on every run, while Dockerfile changes and main
// releases also execute the real legacy builder.
const FORBIDDEN_PATTERNS = [
  { name: 'BuildKit syntax directive', regex: /^\s*#\s*syntax=/im },
  { name: 'RUN/COPY/ADD --mount', regex: /^\s*(?:RUN|COPY|ADD)\b[^\n]*--mount=/im },
  { name: 'RUN --network', regex: /^\s*RUN\b[^\n]*--network=/im },
  { name: 'RUN --security', regex: /^\s*RUN\b[^\n]*--security=/im },
  { name: 'COPY/ADD --link', regex: /^\s*(?:COPY|ADD)\b[^\n]*--link\b/im },
  { name: 'COPY --parents', regex: /^\s*COPY\b[^\n]*--parents\b/im },
  { name: 'COPY --exclude', regex: /^\s*COPY\b[^\n]*--exclude=/im },
  { name: 'COPY/ADD --chmod', regex: /^\s*(?:COPY|ADD)\b[^\n]*--chmod=/im },
  { name: 'ADD --keep-git-dir/--checksum', regex: /^\s*ADD\b[^\n]*--(?:keep-git-dir|checksum)=/im },
  { name: 'Dockerfile heredoc', regex: /^\s*(?:RUN|COPY)\b[^\n]*<<-?\s*['"]?[A-Za-z_]/im },
];

function joinContinuations(dockerfileContent) {
  return dockerfileContent.replace(/\\\r?\n[ \t]*/g, ' ');
}

function findLegacyViolations(dockerfileContent) {
  const normalized = joinContinuations(dockerfileContent);
  return FORBIDDEN_PATTERNS.filter(({ regex }) => regex.test(normalized)).map(({ name }) => name);
}

test('root Dockerfile contains no BuildKit-only syntax for Google Cloud Build', () => {
  const dockerfile = readFileSync(resolve(__dirname, '../../Dockerfile'), 'utf8');
  assert.deepEqual(findLegacyViolations(dockerfile), []);
});

test('legacy Dockerfile guard detects BuildKit-only directives including multiline flags', () => {
  assert.deepEqual(findLegacyViolations('# syntax=docker/dockerfile:1\nFROM node:22\n'), ['BuildKit syntax directive']);
  assert.deepEqual(findLegacyViolations('RUN --mount=type=cache,target=/root/.npm npm ci\n'), ['RUN/COPY/ADD --mount']);
  assert.deepEqual(findLegacyViolations('RUN \\\n  --network=none \\\n  echo hi\n'), ['RUN --network']);
  assert.deepEqual(findLegacyViolations('RUN --security=insecure id\n'), ['RUN --security']);
  assert.deepEqual(findLegacyViolations('COPY --link app ./app\n'), ['COPY/ADD --link']);
  assert.deepEqual(findLegacyViolations('RUN <<EOF\necho hi\nEOF\n'), ['Dockerfile heredoc']);
});
