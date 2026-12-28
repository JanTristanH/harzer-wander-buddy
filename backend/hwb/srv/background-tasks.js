// Shared by the queues that run outside of a request (account deletion, moderation mails, retention).
// Cloud Run takes the CPU away between requests, so a run can stall anywhere: acquiring a connection then
// exceeds the pool's timeout, and the pooler may close connections meanwhile. Queues must be safe to repeat.

const TRANSIENT = new Set(['POOL_TIMEOUT', 'CONNECTION_LOST',
  'ECONNRESET', 'ECONNREFUSED', 'EPIPE', 'ETIMEDOUT', 'ENOTFOUND', 'EAI_AGAIN', 'EHOSTUNREACH', 'ENETUNREACH',
  '08000', '08001', '08003', '08006', '40001', '40P01', '53300', '57P01', '57P02', '57P03']);
const PERMANENT = new Set(['NOT_CONFIGURED', 'DB_CONFIG_MISSING', 'PROVIDER_ERROR',
  '22001', '23502', '23505', '25006', '28P01', '42501', '42703', '42P01', '53100', '57014', 'XX000']);

/**
 * A fixed code for logs. Messages, details and unknown codes are never passed on: drivers and providers
 * put names, addresses, IDs, SQL parameters or tokens into them.
 */
function failureKind(error) {
  const code = error?.code;
  if (TRANSIENT.has(code) || PERMANENT.has(code)) return code;
  // The pool and pg report these without a code.
  const message = String(error?.message ?? '');
  if (message.startsWith('Pool resource could not be acquired within')) return 'POOL_TIMEOUT';
  if (/^(Connection terminated|Client has encountered a connection error|Client was closed)/.test(message)) return 'CONNECTION_LOST';
  return 'UNKNOWN';
}

/** Like failureKind, but for an unknown error also its class, HTTP status and place in the code. Never its message. */
function describeFailure(error) {
  const kind = failureKind(error?.cause?.code ? error.cause : error);
  if (kind !== 'UNKNOWN') return kind;
  const code = /^ERR_[A-Z_]+$/.test(error?.code) ? error.code : null;
  const status = Number.isInteger(error?.status) ? `HTTP ${error.status}` : null;
  const place = /^\s+at .*?([^\s(/\\]+:\d+:\d+)\)?$/m.exec(String(error?.stack ?? '').replace(String(error?.message), ''))?.[1];
  return [error?.name || 'UNKNOWN', code, status, place && `at ${place}`].filter(Boolean).join(' ');
}

/** The database connection was lost or not available; the same statement may succeed shortly after. */
const isTransient = error => TRANSIENT.has(failureKind(error));

const RETRY_DELAYS_MS = [1000, 3000, 5000];

/** Repeats a task that lost its database connection. The task must be safe to run again from the start. */
async function withRetry(task, delays = RETRY_DELAYS_MS) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await task();
    } catch (error) {
      if (attempt >= delays.length || !isTransient(error)) throw error;
      await new Promise(resolve => setTimeout(resolve, delays[attempt]));
    }
  }
}

/** Runs a queue and logs the kind of a failure. Never rejects. */
async function runTask(name, task) {
  try {
    return await withRetry(task);
  } catch (error) {
    console.error(`[${name}] Processing failed (${failureKind(error)}); retry scheduled.`);
  }
}

/** Runs a queue now and then at an interval, never twice at the same time in this process. */
function startWorker(name, task, intervalMs) {
  let running = false;
  const run = async () => {
    if (running) return;
    running = true;
    try { await runTask(name, task); } finally { running = false; }
  };
  void run();
  setInterval(run, intervalMs).unref();
}

// Cloud Run may pause the CPU once the response is sent, so the request waits for the first
// attempt, but not longer than ten seconds. `done` runs after the transaction is released.
function runAfterCommit(req, name, task) {
  let committed = false;
  req.on('succeeded', () => { committed = true; });
  req.on('done', async () => {
    if (!committed) return;
    let timer;
    await Promise.race([runTask(name, task), new Promise(resolve => { timer = setTimeout(resolve, 10000); })]);
    clearTimeout(timer);
  });
}

module.exports = { failureKind, describeFailure, isTransient, withRetry, runTask, startWorker, runAfterCommit };
