const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const sqlite3 = require('sqlite3');
const {
  compactCoordinatesResult,
  compactPositionString,
  createTravelTimeCompactor,
  roundCoordinate,
} = require('../srv/route-geometry');

function parseTriples(positionString) {
  const raw = positionString.trim().replace(/;$/, '');
  const values = raw.split(';');
  assert.equal(values.length % 3, 0, 'must contain lon;lat;alt triples');
  assert.ok(values.length >= 6, 'must contain at least 2 points');
  const points = [];
  for (let i = 0; i < values.length; i += 3) {
    const lon = Number(values[i]);
    const lat = Number(values[i + 1]);
    const alt = Number(values[i + 2]);
    assert.ok(Number.isFinite(lon) && Math.abs(lon) <= 180);
    assert.ok(Number.isFinite(lat) && Math.abs(lat) <= 90);
    assert.ok(Number.isFinite(alt));
    points.push([lon, lat, alt]);
  }
  return points;
}

test('rounds coordinates to 5 decimal places, trims trailing zeros, and compacts altitudes', () => {
  const input = '10.467500000000001;51.785000000000004;0;10.5000000;51.8000000;412.6';
  const output = compactPositionString(input);
  assert.equal(output, '10.4675;51.785;0;10.5;51.8;413');
});

test('normalizes negative zero and preserves optional trailing semicolon', () => {
  const input = '-0.000001;51.800001;0;10.6;51.81;0;';
  const output = compactPositionString(input);
  assert.equal(output, '0;51.8;0;10.6;51.81;0;');
});

test('simplifies nearly collinear vertices while preserving bends and endpoints', () => {
  // Points along two segments meeting at a 55m bend, with intermediate points within 1m of each chord
  const pts = [
    [10.60000, 51.80000, 0], // start
    [10.60100, 51.80017, 0], // ~0.4m off start->bend chord -> dropped
    [10.60200, 51.80033, 0], // ~0.4m off start->bend chord -> dropped
    [10.60300, 51.80050, 0], // ~55m north bend -> kept
    [10.60400, 51.80025, 0], // collinear on bend->end chord -> dropped
    [10.60500, 51.80000, 0], // end
  ];
  const input = pts.flat().join(';');
  const output = compactPositionString(input, { precision: 5, toleranceMeters: 3 });
  const result = parseTriples(output);

  assert.equal(result.length, 3);
  assert.deepEqual(result[0], [10.6, 51.8, 0]);
  assert.deepEqual(result[1], [10.603, 51.8005, 0]);
  assert.deepEqual(result[2], [10.605, 51.8, 0]);
});

test('returns malformed inputs or strings with fewer than 2 points unchanged', () => {
  const cases = [
    null,
    undefined,
    '',
    '   ',
    'geometry:edge-1',
    '10.6;51.8;0',
    '10.6;51.8;0;10.61;51.81',
    '10.6;NaN;0;10.61;51.81;0',
    '999;51.8;0;10.61;51.81;0',
    '10.6;;0;10.61;51.81;0',
  ];
  for (const input of cases) {
    assert.equal(compactPositionString(input), input);
  }
});

test('shared geometry uses exact content and leaves custom compaction independent', (t) => {
  const compact = createTravelTimeCompactor();
  const raw = '10.123456;51;0;11;51;0;12;51;0';
  const expected = compactPositionString(raw);
  assert.equal(compact(raw), expected);
  const split = t.mock.method(String.prototype, 'split');
  assert.equal(compact(Buffer.from(raw).toString()), expected);
  assert.equal(split.mock.callCount(), 0);
  assert.equal(compact(raw + ';'), expected + ';');
  assert.equal(compact(raw.replace('12;51', '13;51')), '10.12346;51;0;13;51;0');
  assert.equal(compactPositionString(raw, { precision: 6, toleranceMeters: 0 }), raw);
  assert.equal(compact(raw), expected);
});

test('shared geometry evicts oldest entries under either limit', (t) => {
  const split = t.mock.method(String.prototype, 'split');
  const a = '10.0;51;0;11;51;0';
  const b = '11.0;51;0;12;51;0';
  const size = 2 * (a.length + compactPositionString(a).length);
  for (const limits of [{ maxEntries: 1 }, { maxBytes: size }]) {
    const compact = createTravelTimeCompactor(limits);
    compact(a);
    compact(b);
    split.mock.resetCalls();
    assert.equal(compact(b), '11;51;0;12;51;0');
    assert.equal(split.mock.callCount(), 0);
    assert.equal(compact(a), '10;51;0;11;51;0');
    assert.equal(split.mock.callCount(), 1);
  }
});

test('invalid and oversized inputs cannot displace shared geometry', (t) => {
  const compact = createTravelTimeCompactor({ maxEntries: 1 });
  const raw = '10.0;51;0;11;51;0';
  compact(raw);
  for (const input of [null, undefined, '10;51;0', '10;51;0;NaN;51;0', ' '.repeat(32768) + raw]) {
    assert.equal(compact(input), compactPositionString(input));
  }
  const split = t.mock.method(String.prototype, 'split');
  assert.equal(compact(raw), '10;51;0;11;51;0');
  assert.equal(split.mock.callCount(), 0);
});

test('significantly shrinks real TravelTimes.positionString rows from db.sqlite while keeping valid triples', async (t) => {
  const dbPath = path.join(__dirname, '..', 'db.sqlite');
  if (!fs.existsSync(dbPath)) {
    t.skip('db.sqlite not present');
    return;
  }

  const rows = await new Promise((resolve, reject) => {
    const db = new sqlite3.Database(dbPath, sqlite3.OPEN_READONLY, (err) => {
      if (err) return reject(err);
    });
    db.all(
      'SELECT ID, positionString FROM hwb_db_TravelTimes WHERE positionString IS NOT NULL LIMIT 200',
      (err, result) => {
        db.close();
        if (err) return reject(err);
        resolve(result);
      }
    );
  });

  assert.ok(rows.length > 0, 'expected TravelTimes rows in db.sqlite');

  let totalBefore = 0;
  let totalAfter = 0;
  let validRows = 0;
  for (const row of rows) {
    const before = Buffer.byteLength(row.positionString, 'utf8');
    const compacted = compactPositionString(row.positionString);
    const after = Buffer.byteLength(compacted, 'utf8');
    totalBefore += before;
    totalAfter += after;

    const raw = row.positionString.trim().replace(/;$/, '');
    const tokens = raw ? raw.split(';') : [];
    if (tokens.length < 6 || tokens.length % 3 !== 0) {
      // Malformed / truncated DB rows must be returned unchanged
      assert.equal(compacted, row.positionString);
      continue;
    }

    validRows += 1;
    const origPoints = parseTriples(row.positionString);
    const compPoints = parseTriples(compacted);
    assert.ok(compPoints.length <= origPoints.length);
    // Endpoints preserved within 5-decimal rounding (~1.1m)
    assert.ok(Math.abs(compPoints[0][0] - origPoints[0][0]) <= 1e-5);
    assert.ok(Math.abs(compPoints[0][1] - origPoints[0][1]) <= 1e-5);
    assert.ok(
      Math.abs(compPoints[compPoints.length - 1][0] - origPoints[origPoints.length - 1][0]) <= 1e-5
    );
    assert.ok(
      Math.abs(compPoints[compPoints.length - 1][1] - origPoints[origPoints.length - 1][1]) <= 1e-5
    );
  }

  assert.ok(validRows > 100, `expected > 100 valid TravelTimes rows, got ${validRows}`);
  const reductionPct = ((totalBefore - totalAfter) / totalBefore) * 100;
  assert.ok(
    reductionPct >= 50,
    `expected >= 50% byte reduction on real TravelTimes rows, got ${reductionPct.toFixed(1)}% (${totalBefore} -> ${totalAfter})`
  );
});

test('roundCoordinate and compactCoordinatesResult normalize float noise to 6 decimals and ignore CAP req arg', () => {
  assert.equal(roundCoordinate(51.799110000000035), 51.79911);
  assert.equal(roundCoordinate(10.615559999999982), 10.61556);
  assert.ok(Object.is(roundCoordinate(-0.0000001), 0));
  assert.equal(roundCoordinate(null), null);
  assert.equal(roundCoordinate(undefined), undefined);
  assert.ok(Number.isNaN(roundCoordinate(Number.NaN)));

  const rows = [
    { ID: '1', latitude: 51.799110000000035, longitude: 10.615559999999982 },
    { ID: '2', latitude: null, longitude: -0.0000004 },
    { ID: '3', name: 'no coords' },
  ];
  // Simulate CAP passing (results, req) into this.after('READ', ...)
  compactCoordinatesResult(rows, { user: { id: 'alice' } });
  assert.deepEqual(rows, [
    { ID: '1', latitude: 51.79911, longitude: 10.61556 },
    { ID: '2', latitude: null, longitude: 0 },
    { ID: '3', name: 'no coords' },
  ]);

  const single = { ID: '4', latitude: 51.123456789, longitude: 10.987654321 };
  compactCoordinatesResult(single, { user: { id: 'alice' } });
  assert.deepEqual(single, { ID: '4', latitude: 51.123457, longitude: 10.987654 });

  // Single-entity by-key reads and $top=1 lookups preserve raw precision for admin editors
  const byKey = { ID: '5', latitude: 51.123456789, longitude: 10.987654321 };
  compactCoordinatesResult(byKey, { params: [{ ID: '5' }] });
  assert.deepEqual(byKey, { ID: '5', latitude: 51.123456789, longitude: 10.987654321 });

  const topOne = [{ ID: '6', latitude: 51.123456789, longitude: 10.987654321 }];
  compactCoordinatesResult(topOne, { query: { SELECT: { limit: { rows: { val: 1 } } } } });
  assert.deepEqual(topOne, [{ ID: '6', latitude: 51.123456789, longitude: 10.987654321 }]);
});

