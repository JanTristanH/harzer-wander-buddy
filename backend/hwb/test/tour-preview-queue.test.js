const assert = require('node:assert/strict');
const { test } = require('node:test');
const { createMapPreviewQueue } = require('../srv/tour-preview-queue');

function deferred() {
  let resolve;
  const promise = new Promise((r) => { resolve = r; });
  return { promise, resolve };
}

function setup(overrides = {}) {
  const stored = [];
  const rendered = [];
  const queue = createMapPreviewQueue({
    loadEdges: async (ids) => ids.map((ID) => ({ ID })),
    render: async (edges) => { rendered.push(edges.map((e) => e.ID).join(';')); return Buffer.from('webp'); },
    store: async (preview) => { stored.push(preview); },
    log: { warn() {} },
    ...overrides,
  });
  return { queue, stored, rendered };
}

test('schedule returns immediately and stores the rendered image with a content version', async () => {
  const gate = deferred();
  const { queue, stored } = setup({ render: async () => { await gate.promise; return Buffer.from('webp'); } });
  assert.equal(queue.schedule('t1', 'a;b'), true);
  assert.deepEqual(stored, [], 'scheduling must not wait for rendering');
  gate.resolve();
  await queue.idle();
  assert.equal(stored.length, 1);
  assert.equal(stored[0].tourId, 't1');
  assert.equal(stored[0].idList, 'a;b');
  assert.equal(stored[0].image, Buffer.from('webp').toString('base64'));
  assert.match(stored[0].version, /^[0-9a-f]{16}$/);
});

test('runs at most `concurrency` renders at once and deduplicates queued tours', async () => {
  let running = 0, peak = 0;
  const { queue } = setup({
    concurrency: 2,
    render: async (edges) => {
      running += 1; peak = Math.max(peak, running);
      await new Promise((r) => setTimeout(r, 5));
      running -= 1;
      return Buffer.from(edges.map((e) => e.ID).join(''));
    },
  });
  for (let i = 0; i < 6; i += 1) queue.schedule(`t${i}`, `e${i}`);
  assert.equal(queue.schedule('t0', 'e0'), false, 'same tour and route is queued once');
  await queue.idle();
  assert.equal(peak, 2);
});

test('backs off after failures and respects the queue limit and the enabled switch', async () => {
  let time = 1000;
  const { queue } = setup({
    now: () => time,
    retryMs: 60_000,
    maxQueued: 1,
    concurrency: 1,
    render: async () => { throw new Error('tiles down'); },
  });
  queue.schedule('broken', 'x');
  await queue.idle();
  assert.equal(queue.schedule('broken', 'x'), false, 'recent failure is not retried');
  time += 60_001;
  assert.equal(queue.schedule('broken', 'x'), true, 'retried after the back-off');
  await queue.idle();

  const disabled = setup({ enabled: () => false }).queue;
  assert.equal(disabled.schedule('t', 'x'), false);
  assert.equal(disabled.schedule('t', ''), false);
});

test('a render without a result (e.g. invalid geometry) stores nothing', async () => {
  const { queue, stored } = setup({ render: async () => null });
  queue.schedule('t', 'x');
  await queue.idle();
  assert.deepEqual(stored, []);
});
