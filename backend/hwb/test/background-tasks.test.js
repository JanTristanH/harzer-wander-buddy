const assert = require('node:assert/strict');
const { test, mock } = require('node:test');
const { failureKind, withRetry, runTask } = require('../srv/background-tasks');

const lost = () => new Error('Pool resource could not be acquired within 5s');

test('logs name a fixed kind of failure and never what a driver or provider wrote', async () => {
  const secret = 'person@example.org supabase|6f1c token';
  assert.equal(failureKind(lost()), 'POOL_TIMEOUT');
  assert.equal(failureKind(new Error('Connection terminated unexpectedly')), 'CONNECTION_LOST');
  assert.equal(failureKind(new Error('Client has encountered a connection error and is not queryable')), 'CONNECTION_LOST');
  assert.equal(failureKind(Object.assign(new Error(secret), { code: '23505', detail: secret })), '23505');
  for (const error of [new Error(secret), Object.assign(new Error(secret), { code: secret }), { code: { toString: () => secret } },
    new Error(`${secret}: Connection terminated`), secret, null, undefined]) {
    assert.equal(failureKind(error), 'UNKNOWN');
  }
  const log = mock.method(console, 'error', () => {});
  try {
    await runTask('some-queue', async () => { throw Object.assign(new Error(secret), { code: '42P01', query: secret }); });
    assert.deepEqual(log.mock.calls.map(call => call.arguments), [['[some-queue] Processing failed (42P01); retry scheduled.']]);
  } finally { log.mock.restore(); }
});

test('only a lost connection is retried, and not forever', async () => {
  let calls = 0;
  assert.equal(await withRetry(async () => { if (++calls < 3) throw lost(); return 'done'; }, [0, 0, 0]), 'done');
  assert.equal(calls, 3);
  calls = 0;
  await assert.rejects(withRetry(async () => { calls += 1; throw lost(); }, [0, 0]), /Pool resource/);
  assert.equal(calls, 3);
  calls = 0;
  await assert.rejects(withRetry(async () => { calls += 1; throw new TypeError('bug'); }, [0, 0]), TypeError);
  assert.equal(calls, 1);
});
