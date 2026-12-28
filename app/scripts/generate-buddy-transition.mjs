// Run with node app/scripts/generate-buddy-transition.mjs.
// Turns the launch picture (splash-icon.png) into the first frame of welcome-animation.webp.
// Matching points of both drawings (hat, eyes, map, stick, feet) move together, so the
// picture changes its style and pose instead of fading between two bears.
import sharp from 'sharp';
import { fileURLToPath } from 'node:url';
import { frame, scenery } from './generate-buddy-welcome.mjs';

const image = name => fileURLToPath(new URL('../assets/images/' + name, import.meta.url));
const width = 960, height = 720;
const FRAMES = 25, DELAY = 28;
const FOLDED_ARM = 170, LOWERED_ARM = 44;

// The launch picture lies in this canvas so that both bears stand on the same spot.
// launch-screen.tsx uses the same numbers (TRANSITION) to start exactly on the launch picture.
const LAUNCH = { size: 703, left: 79, top: 35 };

// The loose marks beside Buddy have no counterpart and leave first.
const isExtra = (x, y) => {
  const px = (x-LAUNCH.left)*1024/LAUNCH.size, py = (y-LAUNCH.top)*1024/LAUNCH.size;
  return py > 240 && py < 700 && px > (py < 330 ? 838 : 873);
};

const around = (x, y, degrees, dx = 0, dy = 0) => {
  const a = degrees*Math.PI/180, cos = Math.cos(a), sin = Math.sin(a);
  return ([px, py]) => [x+(px-x)*cos-(py-y)*sin+dx, y+(px-x)*sin+(py-y)*cos+dy];
};
// Pose of the welcome rig at 0 s.
const head = around(157, 93, 8, -4, 8);
const map = around(82, 128, -10);
const still = point => point;

// [point in the 1024 px launch picture, point in the 320 × 240 rig, moving part]
const POINTS = [
  [[263,180],[88,60],head], [[881,177],[223,60],head], [[570,150],[155,52],head], [[573,214],[155,65],head],
  [[558,30],[153,18],head], [[404,156],[111,54],head], [[719,162],[200,54],head],
  [[340,86],[98,38],head], [[411,33],[115,21],head], [[730,31],[199,21],head], [[795,94],[216,38],head],
  [[407,260],[122,86],head], [[609,260],[170,86],head], [[500,280],[148,89],head], [[500,335],[148,102],head],
  [[438,310],[127,97],head], [[575,310],[169,97],head],
  [[340,286],[99,85],head], [[800,306],[214,85],head], [[741,413],[196,117],head],
  [[242,431],[82,121],map], [[381,491],[113,131],map], [[506,410],[148,119],map],
  [[561,643],[161,163],map], [[429,703],[124,177],map], [[307,664],[95,167],map], [[385,611],[118,152],map],
  [[122,329],[55,107],still], [[173,265],[63,100],still], [[211,346],[69,114],still],
  [[195,464],[71,130],still], [[213,594],[74.3,155],still], [[228,756],[78.7,190],still], [[241,912],[82,216],still],
  [[158,513],[64,139],still],
  [[705,600],[188,156],still], [[832,593],[218,156],still], [[821,701],[218,182],still], [[702,702],[188,182],still],
  [[381,721],[116,175],still], [[384,861],[112,208],still], [[455,929],[130,219],still],
  [[538,863],[149,206],still], [[541,783],[149,192],still], [[615,786],[173,192],still],
  [[617,854],[173,206],still], [[704,924],[191,219],still], [[784,869],[206,206],still], [[761,727],[203,176],still], [[769,467],[200,135],still],
].map(([a, b, move]) => {
  const [x, y] = move(b);
  return [[LAUNCH.left+a[0]*LAUNCH.size/1024, LAUNCH.top+a[1]*LAUNCH.size/1024], [x*3, y*3]];
});
for (const x of [0, width/2, width]) for (const y of [0, height/2, height]) {
  if (x !== width/2 || y !== height/2) POINTS.push([[x, y], [x, y]]);
}

const kernel = (dx, dy) => { const r = dx*dx+dy*dy; return r ? r*Math.log(r) : 0; };

/** Thin plate spline through `from` → `to`, sampled on a coarse grid. */
const CELL = 8;
function warpGrid(from, to) {
  const n = from.length, m = n+3;
  const rows = Array.from({ length: m }, (_, i) => {
    const row = new Float64Array(m+2);
    for (let j = 0; j < n; j++) row[j] = i < n ? kernel(from[i][0]-from[j][0], from[i][1]-from[j][1])
      : [1, from[j][0], from[j][1]][i-n];
    if (i < n) row.set([1, from[i][0], from[i][1], to[i][0], to[i][1]], n);
    return row;
  });
  for (let c = 0; c < m; c++) {
    let pivot = c;
    for (let r = c+1; r < m; r++) if (Math.abs(rows[r][c]) > Math.abs(rows[pivot][c])) pivot = r;
    [rows[c], rows[pivot]] = [rows[pivot], rows[c]];
    for (let r = 0; r < m; r++) {
      if (r === c) continue;
      const k = rows[r][c]/rows[c][c];
      if (k) for (let j = c; j < m+2; j++) rows[r][j] -= k*rows[c][j];
    }
  }
  const weight = (i, axis) => rows[i][m+axis]/rows[i][i];
  const columns = width/CELL+1, lines = height/CELL+1;
  const grid = new Float64Array(columns*lines*2);
  for (let gy = 0; gy < lines; gy++) for (let gx = 0; gx < columns; gx++) for (let axis = 0; axis < 2; axis++) {
    const x = gx*CELL, y = gy*CELL;
    let value = weight(n, axis)+weight(n+1, axis)*x+weight(n+2, axis)*y;
    for (let i = 0; i < n; i++) value += weight(i, axis)*kernel(x-from[i][0], y-from[i][1]);
    grid[(gy*columns+gx)*2+axis] = value;
  }
  return (x, y, axis) => {
    const gx = Math.min(columns-2, x/CELL|0), gy = Math.min(lines-2, y/CELL|0), u = x/CELL-gx, v = y/CELL-gy;
    const at = (i, j) => grid[((gy+j)*columns+gx+i)*2+axis];
    return (at(0,0)*(1-u)+at(1,0)*u)*(1-v)+(at(0,1)*(1-u)+at(1,1)*u)*v;
  };
}

/** Premultiplied pixels, so transparent areas never bleed into the outline. */
async function pixels(input) {
  const data = await input.ensureAlpha().raw().toBuffer();
  const out = new Float32Array(data.length);
  for (let i = 0; i < data.length; i += 4) {
    const alpha = data[i+3]/255;
    for (let c = 0; c < 3; c++) out[i+c] = data[i+c]*alpha;
    out[i+3] = data[i+3];
  }
  return out;
}

function sample(source, x, y, channel) {
  if (x < 0 || y < 0 || x >= width-1 || y >= height-1) return 0;
  const left = x|0, top = y|0, u = x-left, v = y-top, i = (top*width+left)*4+channel;
  return (source[i]*(1-u)+source[i+4]*u)*(1-v)+(source[i+width*4]*(1-u)+source[i+width*4+4]*u)*v;
}

const svg = markup => sharp(Buffer.from(markup), { density: 108 }).resize(width, height);
const ease = (a, b, t) => { const x = Math.max(0, Math.min(1, (t-a)/(b-a))); return x*x*(3-2*x); };
const pop = (a, b, t) => { const x = Math.max(0, Math.min(1, (t-a)/(b-a)))-1; return 1+x*x*(2.4*x+1.4); };
const GROWTH = { ground: [.3,.65], sky: [.35,.78], hills: [.42,.82], sun: [.45,.85], leftTree: [.45,.85], rightTree: [.52,.92], smallTree: [.6,1] };

const launch = await pixels(sharp({ create: { width, height, channels: 4, background: '#0000' } }).composite([{
  input: await sharp(image('splash-icon.png')).resize(LAUNCH.size, LAUNCH.size).png().toBuffer(), left: LAUNCH.left, top: LAUNCH.top,
}]).png());

const frames = [];
for (let i = 0; i < FRAMES; i++) {
  const t = i/(FRAMES-1);
  const shape = ease(0, .52, t), style = ease(.25, .375, t), extras = ease(0, .2, t);
  const arm = FOLDED_ARM+(LOWERED_ARM-FOLDED_ARM)*ease(.36, 1, t);
  const buddy = await pixels(svg(frame(0, 'welcome', { scenery: '', arm })));
  const back = await pixels(svg(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 240">${scenery(part => pop(...GROWTH[part], t))}</svg>`));
  const between = POINTS.map(([a, b]) => [a[0]+(b[0]-a[0])*shape, a[1]+(b[1]-a[1])*shape]);
  const toLaunch = warpGrid(between, POINTS.map(([a]) => a));
  const toBuddy = warpGrid(between, POINTS.map(([, b]) => b));
  const out = Buffer.alloc(width*height*4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const o = (y*width+x)*4;
    const ax = toLaunch(x, y, 0), ay = toLaunch(x, y, 1), bx = toBuddy(x, y, 0), by = toBuddy(x, y, 1);
    const launchShare = (1-style)*(isExtra(ax, ay) ? 1-extras : 1);
    const mixed = [0,1,2,3].map(c => sample(launch, ax, ay, c)*launchShare+sample(buddy, bx, by, c)*style);
    const rest = 1-mixed[3]/255, alpha = mixed[3]+back[o+3]*rest;
    for (let c = 0; c < 3; c++) out[o+c] = alpha > 0 ? Math.min(255, Math.round((mixed[c]+back[o+c]*rest)*255/alpha)) : 0;
    out[o+3] = Math.round(alpha);
  }
  frames.push(out);
}
await sharp(Buffer.concat(frames), { raw: { width, height: height*FRAMES, channels: 4, pageHeight: height } })
  .webp({ quality: 78, alphaQuality: 90, effort: 6, loop: 1, delay: frames.map(() => DELAY) })
  .toFile(image('buddy/launch-transition.webp'));
