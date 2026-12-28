// These helpers rely on internals of @cap-js/postgres and @cap-js/db-service.
// test/supabase-auth-postgres.test.js records the statements on the wire and fails if an update changes them,
// test/background-tasks-postgres.test.js closes connections.

const { failureKind } = require('./background-tasks');

/**
 * @cap-js/postgres looks up the collations only once per process by intent, but stores the
 * "already checked" flag on the transaction. Keep it on the service, from which transactions inherit.
 * A failed lookup is not remembered.
 */
function rememberCollation(db) {
  if (db?.kind !== 'postgres' || typeof db._checkCollation !== 'function') return;
  const check = db._checkCollation;
  db._checkCollation = async function () {
    await check.call(this);
    db._initalCollateCheck = true; // sic
  };
}

/**
 * Runs one read-only SQL statement on a pooled connection without session variables, BEGIN and COMMIT.
 * The connection may still carry the session variables of an earlier request: the statement must depend
 * on nothing but its parameters.
 */
async function runSingleStatement(db, sql, values) {
  // Only the regular transaction start sets the search path of a configured schema.
  if (db.options?.credentials?.schema) return db.tx(tx => tx.run(sql, values));
  const tx = db.tx();
  await tx.begin(true); // true: only acquire the connection
  try {
    return await (await tx.prepare(sql)).all(values);
  } finally {
    await tx.release();
  }
}

/**
 * pg emits `error` on a connection that the database or pooler closes. @cap-js/postgres does not listen, which
 * ends the whole process. Listen instead; the pool replaces the connection (`testOnBorrow` in package.json).
 */
function surviveLostConnections(db) {
  if (db?.kind !== 'postgres') return;
  const listen = dbc => dbc.on('error', error => {
    // pg rejects further queries at once, but @cap-js/postgres marks the connection only when its socket has closed.
    dbc.open = false;
    console.warn(`[db] Connection lost (${failureKind(error)}).`);
  });
  const watch = factory => {
    const { create } = factory;
    factory.create = async (...args) => {
      const dbc = await create(...args);
      listen(dbc);
      return dbc;
    };
  };
  watch(db.pools._factory);
  // The production start has used the database before this file is loaded.
  for (const pool of Object.values(db.pools)) {
    watch(pool.factory);
    for (const { obj } of pool._all) listen(obj);
  }
}

module.exports = { surviveLostConnections, rememberCollation, runSingleStatement };
