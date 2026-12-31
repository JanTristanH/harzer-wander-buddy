const fs = require('node:fs');
const path = require('node:path');
const cds = require('@sap/cds');
const { walkingTimesSql, tourTimesSql } = require('./normalizeWalkingTimes');

const MODES = ['enforce', 'warn', 'off'];
const PREFIX = '[cap-data-api]';

/**
 * Error text for logs. Driver messages may quote values, users or hosts, and CAP appends
 * the seed rows of a failed INSERT, so database errors are reduced to code and object.
 */
function describeError(error) {
  const code = String(error?.code ?? '');
  if (/^[0-9A-Z]{5}$/.test(code) && /\d/.test(code)) {
    const object = [error.table, error.constraint].filter(Boolean).join(', ');
    return `PostgreSQL error ${code}${object ? ` (${object})` : ''}`;
  }
  if (error?.syscall || /^E[A-Z]+$/.test(code)) return `Database or network connection failed (${code || error.syscall})`;
  return String(error?.message ?? 'unknown error').split('\n')[0];
}

function guardMode(value = process.env.CAP_DATA_API_GUARD) {
  if (!value || MODES.includes(value)) return value || 'enforce';
  console.warn(`${PREFIX} Unknown CAP_DATA_API_GUARD value, using "enforce". Allowed: ${MODES.join(', ')}.`);
  return 'enforce';
}

/** Runs the shared SQL in the given transaction. A failure leaves the transaction usable. */
async function secure(tx, { checkOnly = false } = {}) {
  const sql = fs.readFileSync(path.join(__dirname, 'secureCapDataApi.sql'), 'utf8');
  await tx.run('SAVEPOINT hwb_data_api');
  try {
    await tx.run("SELECT set_config('hwb.cap_data_api_check_only', $1, true)", [checkOnly ? 'on' : 'off']);
    const report = JSON.parse((await tx.exec(sql)).at(-1).rows[0].report);
    const [{ state }] = await tx.run("SELECT current_setting('hwb.cap_data_api_state') AS state");
    await tx.run('RELEASE SAVEPOINT hwb_data_api');
    return { ...report, ...JSON.parse(state) };
  } catch (error) {
    await tx.run('ROLLBACK TO SAVEPOINT hwb_data_api');
    return { status: 'failed', issues: [], opened: [], closed: [], model: [], error: describeError(error) };
  }
}

/** Logs object names and issue codes only. */
function log(report) {
  if (report.status === 'no_client_roles') {
    console.log(`${PREFIX} No Data API roles in this database, nothing to secure.`);
  } else if (report.status === 'failed') {
    console.error(`${PREFIX} Check failed: ${report.error}`);
  } else {
    for (const [issue, found] of Object.entries(Object.groupBy(report.issues, entry => entry.issue))) {
      const objects = found.map(({ object, code }) => object + (code ? ` (${code})` : ''));
      console[issue === 'public_access' ? 'error' : 'warn'](`${PREFIX} ${issue}: ${objects.join(', ')}`);
    }
    console.log(`${PREFIX} ${report.objects} CAP objects checked, ${report.changed} changes, `
      + `${report.opened.length} publicly accessible.`);
  }
}

const tableNames = async tx => (await tx.run(`SELECT relname FROM pg_class
  WHERE relnamespace = current_schema()::regnamespace AND relkind IN ('r', 'p')`)).map(row => row.relname);

/**
 * Objects this deployment would open. What was open before stays open whether or not this
 * process starts, so it must not stop a restart. CAP also drops and recreates some views on
 * every start: with such an open state, a view that is only missing right now is not new.
 */
function newlyOpened(before, after) {
  const closed = new Set(before.closed);
  const known = new Set(before.opened.length ? [...before.opened, ...before.model] : []);
  return after.opened.filter(name => closed.has(name) || !known.has(name));
}

/**
 * Deploys the CAP schema (unless deploy is false) and closes it for the Supabase Data API,
 * both in one transaction: a new table is never visible with public rights.
 */
async function deployDatabase({ runtime = cds, deploy = true, guard = guardMode() } = {}) {
  await runtime.plugins;
  if (runtime.requires.db?.kind !== 'postgres') {
    if (deploy) await runtime.deploy('*').to('db');
    return;
  }
  if (guard === 'off') console.warn(`${PREFIX} Disabled by CAP_DATA_API_GUARD=off.`);
  if (!deploy && guard === 'off') return;

  const model = await runtime.load('*').then(runtime.minify);
  const db = await runtime.connect.to('db');
  // cds.deploy would only set this on the transaction, but the server reuses this service.
  if (!db.model) db.model = model;

  if (!deploy) {
    // Without a deployment the server never needed the database to start.
    await db.tx(async tx => log(await secure(tx))).catch(error => {
      console.error(`${PREFIX} Check failed: ${describeError(error)}`);
    });
    return;
  }

  await db.tx(async tx => {
    // Parallel starts deploy one after another; later ones find the finished schema.
    await tx.run("SET LOCAL lock_timeout = '30s'");
    await tx.run("SELECT pg_advisory_xact_lock(hashtext('hwb-cap-schema'))");
    const before = guard === 'off' ? null : await secure(tx, { checkOnly: true });
    const tablesBefore = guard === 'off' ? null : new Set(await tableNames(tx));
    await runtime.deploy(model).to(tx);
    await tx.run(walkingTimesSql);
    await tx.run(tourTimesSql);
    if (guard === 'off') return;
    const after = await secure(tx);
    log(after);

    const opened = after.status !== 'failed' && before.status !== 'failed'
      ? newlyOpened(before, after)
      // Without a result only new tables are certain to need protection.
      : (await tableNames(tx)).filter(name => !tablesBefore.has(name));
    if (opened.length && guard === 'enforce') {
      throw new Error(`Schema deployment rolled back, it would open or could not check: ${opened.join(', ')}. `
        + 'See docs/data-api-access-review.md; CAP_DATA_API_GUARD=warn deploys anyway.');
    }
    if (after.opened.length) {
      console.error(`${PREFIX} Continuing although CAP objects are publicly accessible, see docs/data-api-access-review.md.`);
    }
  });
}

module.exports = { deployDatabase, describeError };
