const assert = require('node:assert/strict');
const { test } = require('node:test');

const cds = require('@sap/cds/lib');
const { buildCurrentValidityFilter } = require('../srv/current-validity-filter');

// Regression: `{ val: null }` hinter `is` wurde als `is $1` gerendert. PostgreSQL lehnt
// das mit "syntax error at or near $n" ab, dadurch scheiterte jeder Stampboxes-Read ohne
// eigenen Validity-Filter (z. B. die Profilseite) mit HTTP 500.
test('current validity filter renders valid PostgreSQL without bind parameters after IS', async () => {
  const model = cds.linked(cds.compile.for.nodejs(await cds.load('*')));
  const { CQN2SQL } = require('@cap-js/postgres/lib/PostgresService.js');

  const nowIso = '2026-12-16T10:00:00.000Z';
  const query = SELECT.from('hwb.db.Stampboxes')
    .columns('ID')
    .where(buildCurrentValidityFilter(nowIso));
  const { sql, values } = new CQN2SQL({
    model,
    context: { locale: 'en', timestamp: new Date() },
  }).render(query);

  assert.doesNotMatch(sql, /\bis\s+\$\d+/i);
  assert.match(sql, /validFrom is null or validFrom <= \$1/);
  assert.match(sql, /validTo is null or validTo > \$2/);
  assert.deepEqual(values, [nowIso, nowIso]);
});
