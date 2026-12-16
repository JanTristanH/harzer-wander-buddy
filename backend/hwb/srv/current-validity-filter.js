'use strict';

// NULL-Vergleiche in CQN-Ausdrücken müssen mit dem Keyword 'null' formuliert werden.
// `{ val: null }` wird von CAP als Bind-Parameter gerendert (`is $1`), was PostgreSQL
// als Syntaxfehler ablehnt (SQLite und HANA tolerieren es).
function isNull(column) {
  return [{ ref: [column] }, 'is', 'null'];
}

function buildCurrentValidityFilter(nowIso) {
  return [
    { xpr: [...isNull('validFrom'), 'or', { ref: ['validFrom'] }, '<=', { val: nowIso }] },
    'and',
    { xpr: [...isNull('validTo'), 'or', { ref: ['validTo'] }, '>', { val: nowIso }] }
  ];
}

module.exports = { buildCurrentValidityFilter };
