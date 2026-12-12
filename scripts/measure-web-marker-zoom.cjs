// Run from the repository root with playwright-core on NODE_PATH and Chrome installed.
const { chromium } = require('playwright-core');
const ts = require('../app/node_modules/typescript');
const { readFileSync } = require('node:fs');
const { execFileSync } = require('node:child_process');
const { pois } = require('../backend/hwb/util/2022_10_18_09_11__stampBoxes.json');
const read = path => readFileSync(path, 'utf8');
const file = 'app/lib/canvas-map-markers.ts';
const baseline = process.argv[2] || '9fcb251';

async function run(browser, source, name) {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, hasTouch: true });
  const session = await page.context().newCDPSession(page);
  await session.send('Emulation.setCPUThrottlingRate', { rate: 6 });
  await page.setContent('<style>body{margin:0}#map{height:100vh}</style><div id="map"></div>');
  await page.addStyleTag({ path: 'app/node_modules/leaflet/dist/leaflet.css' });
  await page.addScriptTag({ path: 'app/node_modules/leaflet/dist/leaflet.js' });
  // Load the actual renderer without starting Expo or accessing a tile service.
  const js = ts.transpileModule(source, { compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true,
  }}).outputText;
  await page.addScriptTag({ content: `
    const exports = {};
    const modules = {leaflet:L, './map-marker-style.json':${read('app/lib/map-marker-style.json')},
      './map-marker-selection':{SELECTED_MAP_PIN:${read('app/lib/selected-map-pin.json')}}};
    const require = key => modules[key];
    { const module = {}; ${read('app/lib/map-marker-style.js')}
      modules['./map-marker-style'] = module.exports; }
    ${js}` });
  const metrics = await page.evaluate(async ({points, redraw}) => {
    const map = L.map('map', { maxZoom: 18, zoomControl: false }).setView([51.75, 10.75], 8);
    const renderer = new exports.CanvasMapMarkers(map);
    if (!renderer.attach() || points.length !== 222) throw Error('Invalid fixture');
    const targets = points.map((point, i) => {
      renderer.set(Symbol(), { latitude: point.lat, longitude: point.lng, label: String(i+1),
        color: '#2e6b4b', stampType: "regular", size: 46, anchorX: .5, anchorY: 1, zIndex: 0 });
      const marker = L.marker(point, { icon: L.divIcon({ className: 'target', iconSize: [46,56], iconAnchor: [23,56] }) }).addTo(map);
      exports.deferTargetZoom?.(map, marker);
      return marker;
    });
    if (redraw) map.on('zoom', () => renderer.draw());
    const frame = () => new Promise(requestAnimationFrame);
    await frame(); await frame();
    const gaps = [], costs = [];
    let last = await frame();
    // Same fractional zoom path as TouchZoom, with a drifting pinch centre.
    for (let cycle = 0; cycle < 4; cycle++) {
      map._moveStart(true, false);
      for (let i = 1; i <= 45; i++) {
        const t = cycle % 2 ? 1-i/45 : i/45;
        const now = await frame();
        if (cycle && i > 1) gaps.push(now-last);
        last = now;
        const start = performance.now();
        map._move(L.latLng(51.75+t*.05,10.75+t*.1), 8+2*t, { pinch: true });
        if (cycle) costs.push(performance.now()-start);
      }
      map._moveEnd(true);
      await frame(); await frame();
      for (const marker of targets) {
        if (!L.DomUtil.getPosition(marker.getElement()).equals(map.latLngToLayerPoint(marker.getLatLng()))) throw Error('Target drift');
      }
    }
    // Untimed checks for the live renderer and Leaflet's animated snap.
    if (exports.deferTargetZoom) {
      const probe = targets[0];
      const draw = CanvasRenderingContext2D.prototype.drawImage;
      let calls = [];
      CanvasRenderingContext2D.prototype.drawImage = function (...args) {
        if (this.canvas.classList.contains('hwb-marker-live')) calls.push(args.slice(-4));
        return draw.apply(this, args);
      };
      map._moveStart(true, false);
      map._move(map.getCenter(), 8.6, { pinch: true });
      const expected = map.latLngToContainerPoint(probe.getLatLng());
      if (!calls.some(([x,y,w,h]) => x+31 === expected.x && y+64 === expected.y && w === 62 && h === 72))
        throw Error('Pin size or position changed during pinch');
      calls = [];
      const end = new Promise(resolve => map.once('zoomend', resolve));
      map._animateZoom(map.getCenter(), 9, true, true);
      await end;
      await frame();
      if (!calls.length || calls.some(([, , w,h]) => w !== 62 || h !== 72) ||
          document.querySelector('.hwb-marker-live') || document.querySelector('.hwb-marker-canvas').style.visibility)
        throw Error('Animated snap failed');
      CanvasRenderingContext2D.prototype.drawImage = draw;
      for (const zoom of [10, 8]) {
        map._moveStart(true, false);
        map._move(map.getCenter(), zoom, { pinch: true });
        map._moveEnd(true);
      }
      await frame();
      if (document.querySelector('.hwb-marker-live') || document.querySelectorAll('.target').length !== 222)
        throw Error('Rapid zoom cleanup failed');
    }
    const stats = values => {
      values.sort((a,b) => a-b);
      return [.5,.95,1].map(q => +values[Math.ceil(values.length*q)-1].toFixed(2));
    };
    return { moveMs: stats(costs), frameMs: stats(gaps), over33ms: gaps.filter(x => x > 33.5).length };
  }, {points: pois.map(p => p.point), redraw: name === 'full redraw'});
  console.log(name, metrics);
  await page.close();
}

(async () => {
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    console.log(browser.version(), 'median / p95 / max');
    const old = execFileSync('git', ['show', baseline + ':' + file], { encoding: 'utf8' });
    const variants = [[old, baseline], [old, 'full redraw'], [read(file), 'working tree']];
    for (let i=0; i<3; i++) {
      for (const args of variants) await run(browser,...args);
      variants.push(variants.shift());
    }
  } finally { await browser.close(); }
})();
