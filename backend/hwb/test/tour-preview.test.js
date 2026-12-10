const assert = require('node:assert/strict');
const { test } = require('node:test');
const { createTourPreview } = require('../srv/tour-preview');

test('route previews only contain validated finite geometry and remain compact', () => {
  assert.equal(createTourPreview([{ positionString: 'NaN;invalid;0;' }]), null);
  assert.equal(createTourPreview([]), null);
  const svg = createTourPreview([
    { positionString: '10;51;0;11;52;0;10;51;0;999;999;0;' },
  ]);
  assert.ok(svg.startsWith('<svg'));
  assert.ok(svg.includes('polyline'));
  assert.ok(!svg.includes('NaN'));
  assert.ok(!svg.includes('999'));
  assert.ok(
    !svg.includes('http://') ||
      svg.includes('xmlns="http://www.w3.org/2000/svg"')
  );
  assert.ok(svg.length < 10000);
});

test('reuses a single polyline definition with integer coordinates and deduplicates adjacent pixels', () => {
  // Build a dense 300-point route
  const coords = [];
  for (let i = 0; i < 300; i += 1) {
    const t = i / 299;
    const lon = 10.6 + t * 0.05 + Math.sin(t * Math.PI * 4) * 0.004;
    const lat = 51.8 + t * 0.03 + Math.cos(t * Math.PI * 3) * 0.003;
    coords.push(`${lon};${lat};0`);
  }
  const svg = createTourPreview([{ positionString: coords.join(';') }]);

  assert.ok(svg.startsWith('<svg'));
  // Polyline defined once inside <defs> and reused via <use href="#r" .../>
  assert.equal((svg.match(/<polyline\b/g) || []).length, 1);
  assert.equal((svg.match(/<use href="#r"/g) || []).length, 2);
  assert.ok(svg.includes('stroke="#fff" stroke-width="9"'));
  assert.ok(svg.includes('stroke="#2e6b4b" stroke-width="4"'));

  const pointsMatch = svg.match(/points="([^"]+)"/);
  assert.ok(pointsMatch, 'expected points attribute');
  const pairs = pointsMatch[1].split(' ');
  assert.ok(pairs.length <= 91, `expected <= 91 sampled points, got ${pairs.length}`);
  for (let i = 0; i < pairs.length; i += 1) {
    assert.match(pairs[i], /^-?\d+,-?\d+$/, 'coordinates should be integers');
    if (i > 0) {
      assert.notEqual(pairs[i], pairs[i - 1], 'consecutive rounded points must be deduplicated');
    }
  }
  // Legacy duplicated 180-point SVG was ~4.5 KB; optimized SVG should be well under 1.5 KB
  assert.ok(svg.length < 1500, `expected compact SVG < 1500 bytes, got ${svg.length}`);
});
