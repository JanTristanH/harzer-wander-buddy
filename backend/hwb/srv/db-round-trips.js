// Both helpers rely on internals of @cap-js/postgres and @cap-js/db-service.
// test/supabase-auth-postgres.test.js records the statements on the wire and fails if an update changes them.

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

module.exports = { rememberCollation, runSingleStatement };
