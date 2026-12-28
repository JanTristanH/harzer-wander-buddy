// Run with node app/scripts/generate-buddy-welcome.mjs. Coordinates in the 320 × 240 artboard.
import sharp from 'sharp';
import { fileURLToPath } from 'node:url';

const asset = name => fileURLToPath(new URL('../assets/images/buddy/' + name, import.meta.url));
const gif = fileURLToPath(new URL('../../docs/screenshots/guided-onboarding/welcome.gif', import.meta.url));
const width = 640, height = 480;
const cocoa = '#582e24', fur = '#b86a3b', light = '#ca8049', ink = '#45251b';

const paw = (x,y) => `<ellipse cx="${x}" cy="${y}" rx="15" ry="13" fill="${fur}" stroke="${ink}" stroke-width="4"/>
  <path d="M${x-7} ${y-4}h10" stroke="${light}" stroke-width="5"/>`;
const bench = `<g fill="#97572f"><rect x="57" y="146" width="207" height="32" rx="8"/>
  <rect x="68" y="183" width="12" height="34" rx="5"/><rect x="241" y="183" width="12" height="34" rx="5"/>
  <rect x="48" y="181" width="224" height="14" rx="7" fill="#cd8143"/></g>`;
const letter = `<g transform="rotate(-8 160 174)">
  <rect x="115" y="147" width="90" height="53" rx="7" fill="#ffca55"/>
  <path d="M119 151L156 178Q160 181 164 178L201 151" fill="#fff2b6" stroke="#fff2b6" stroke-width="6"/>
  <path d="M160 186C130 167 153 160 160 170C167 160 190 167 160 186" fill="#ed6045"/>
  ${paw(117,174)}${paw(203,174)}</g>`;
const notebook = turn => `<g transform="rotate(5 160 174)">
  <rect x="106" y="147" width="108" height="58" rx="7" fill="#22745c"/>
  <path d="M111 148Q137 139 160 149Q183 139 209 148V196Q185 188 160 198Q135 188 111 196Z" fill="#fff8d9"/>
  <path d="M160 151V194" stroke="#efcf90" stroke-width="4"/>

  <path d="M160 149 Q${185-50*turn} ${139-21*Math.sin(Math.PI*turn)} ${209-98*turn} ${148-8*Math.sin(Math.PI*turn)}
    v48 Q${185-50*turn} ${188-14*Math.sin(Math.PI*turn)} 160 198Z" fill="#fffbed" stroke="#efd89c" stroke-width="1.5"/>
  <path d="M183 145V168L190 162L197 168V144Z" fill="#fa7954"/>
  ${paw(109,172)}${paw(211,172)}</g>`;
function telescope(angle) {
  // The lens pivots at the eye while the shoulder stays on the torso.
  const radians = (angle-13)*Math.PI/180;
  const gripX = 173+42*Math.cos(radians)-17*Math.sin(radians);
  const gripY = 82+42*Math.sin(radians)+17*Math.cos(radians);
  const arm = `M194 150L${gripX} ${gripY}`;
  return `<path d="${arm}" stroke="${ink}" stroke-width="33"/><path d="${arm}" stroke="${fur}" stroke-width="27"/>
  <g transform="rotate(${angle} 173 82)">
  <g transform="translate(173 82) rotate(-13)">
    <rect x="-9" y="-13" width="60" height="26" rx="7" fill="#184e48"/>
    <rect x="21" y="-17" width="62" height="34" rx="6" fill="#299c81"/>
    <rect x="50" y="-21" width="41" height="42" rx="6" fill="#fec349"/>
    <ellipse cx="90" cy="0" rx="13" ry="24" fill="#174941"/>
    <ellipse cx="92" cy="0" rx="8" ry="18" fill="#8ae3de"/>
    <path d="M91 -11L90 -5" stroke="white" stroke-width="4"/>
    ${paw(42,17)}</g></g>${paw(116,172)}`;
}
const mailbox = reach => `<rect x="236" y="146" width="13" height="72" rx="5" fill="#84462e"/>
  <path d="M202 158V123Q202 97 226 97H267Q292 97 292 122V158Z" fill="#269779"/>
  <path d="M206 154V122A20 20 0 0 1 246 122V154Z" fill="#164b44"/>
  <rect x="186" y="153" width="64" height="10" rx="5" fill="#61c596"/>
  <path d="M267 129V80H285" stroke="#f46248" stroke-width="10" fill="none"/>
  <path d="M183 150Q196 169 ${196+20*reach} ${158-24*reach}" fill="none" stroke="${ink}" stroke-width="26"/>
  <path d="M183 150Q196 169 ${196+20*reach} ${158-24*reach}" fill="none" stroke="${fur}" stroke-width="18"/>
  ${paw(112,172)}${paw(196+20*reach,158-24*reach)}`;
const mug = `<circle cx="191" cy="170" r="15" stroke="#15735a" stroke-width="10" fill="none"/>
  <rect x="129" y="147" width="62" height="49" rx="15" fill="#209579"/>
  <ellipse cx="160" cy="151" rx="29" ry="6" fill="${cocoa}" stroke="#fff4cc" stroke-width="4"/>
  <path d="M151 183L160 164L169 183Z" fill="#ffdf73"/>${paw(125,171)}${paw(200,177)}`;


function planningMap(raised) {
  return `<g transform="translate(0 ${-23*raised})">
    <path d="M103 145L141 155L180 145L217 155V204L180 194L141 204L103 194Z" fill="#acdc67" stroke="${ink}" stroke-width="6"/>
    <path d="M141 155L180 145V194L141 204Z" fill="#75ba62"/>
    <path d="M106 181Q134 158 156 179T214 172" stroke="#ecfff5" stroke-width="6" fill="none"/>
    <circle cx="180" cy="163" r="8" fill="#fa593a"/><circle cx="180" cy="163" r="3" fill="white"/>
    ${paw(103,173)}${paw(217,180)}</g>`;
}


// Local gestures share the welcome rig. Keep the scenery and the feet anchored.
const scenes = ['telescope', 'waitingOnBench', 'emptyNotebook', 'checkingEmptyMail', 'onBenchWithLetter'];
function gesture(pose, time, beat, tween) {
  const pulse = (a,b,c) => beat(a,b,c,time);
  const attention = pulse(.12,.75,1.45);
  const settle = pulse(1.35,1.94,2.78);
  const hold = pulse(.22,1.25,2.68);
  const blink = 1-.86*(pulse(.29,.37,.46)+pulse(2.16,2.24,2.34));
  const motion = { blink, bob: 3*attention-4*settle, hat: -2*settle, gaze: 0, down: 0 };
  if (pose === 'telescope') {
    const sweep = 17*attention-9*settle;
    return { ...motion, tilt: sweep*.5, bob: 0, pivot: '173 82', front: telescope(sweep), gaze: 3*hold };
  }
  if (pose === 'waitingOnBench') {
    const raised = tween(.35,.91,time)-tween(2.05,2.61,time);
    const wave = Math.sin((time-.9)*Math.PI*4)*pulse(.65,1.45,2.25);
    return { ...motion, tilt: -4-9*hold+2*wave, gaze: 4*attention,
      arm: 84*(1-raised)+16*wave, front: paw(124,175) };
  }
  if (pose === 'checkingEmptyMail') {
    return { ...motion, tilt: 9+12*attention-10*settle, gaze: 5*hold, down: 4*attention,
      front: mailbox(pulse(.19,.89,1.72)) };
  }
  const reading = pose === 'emptyNotebook';
  const angle = reading ? -9*attention+3*settle : 10*hold;
  const lift = reading ? 17*attention+9*settle : 24*hold;
  const prop = reading ? notebook(tween(.78,1.49,time)) : letter;
  const heart = reading ? '' : `<g transform="translate(${234+12*settle} ${113-55*tween(1,2.38,time)}) scale(${pulse(1,1.47,2.36)})">
    <path d="M0 13C-32 -5 -11 -21 0 -9C11 -21 32 -5 0 13" fill="#ed6045"/>
  </g>`;
  return { ...motion, tilt: -4+12*attention-5*settle, down: 6*attention,
    gaze: reading ? 5*(pulse(.6,1.23,1.72)-attention) : 0,
    front: `<g transform="translate(0 ${-lift}) rotate(${angle} 160 174)">${prop}</g>${heart}` };
}

const tree = (x,y,k) => `<g transform="translate(${x} ${y}) scale(${k})">
    <rect x="-4" y="-25" width="8" height="27" rx="4" fill="#50886a"/>
  <path d="M-21 -15 Q-27 -15 -23 -22 L-11 -41 H-16 Q-21 -41 -17 -47 L-4 -72 Q0 -78 4 -72 L17 -47 Q21 -41 16 -41 H11 L23 -22 Q27 -15 21 -15Z" fill="#86c494"/>
  <path d="M0 -71 L17 -46 Q20 -41 15 -41 H10 L23 -22 Q27 -15 21 -15 H0Z" fill="#64a883"/>
</g>`;

/** `grown(part)` goes from 0 (hidden) to 1; every part grows from its own base. */
export function scenery(grown = () => 1) {
  const part = (name, x, y, svg) => {
    const k = grown(name);
    return k === 1 ? svg : k <= 0 ? '' : `<g transform="translate(${x} ${y}) scale(${k}) translate(${-x} ${-y})">${svg}</g>`;
  };
  return `
    ${part('sky', 157, 190, `<ellipse cx="157" cy="134" rx="131" ry="86" fill="#e2f2dc"/>`)}
    ${part('sun', 64, 86, `<circle cx="64" cy="86" r="23" fill="#ffda76"/>`)}
    ${part('hills', 160, 171, `<path d="M27 163L82 107Q89 100 96 107L159 166L224 109Q229 105 236 112L292 171Z" fill="#c0e1c0"/>`)}
    ${part('leftTree', 47, 199, tree(47,199,.78))}${part('rightTree', 271, 201, tree(271,201,1.12))}${part('smallTree', 294, 205, tree(294,205,.57))}
    ${part('ground', 160, 213, `<ellipse cx="160" cy="211" rx="132" ry="13" fill="#a5d294"/>
    <ellipse cx="159" cy="216" rx="78" ry="9" fill="#78af78"/>`)}`;
}

/** `transition` replaces the scenery and the angle of the free arm, see generate-buddy-transition.mjs. */
export function frame(time, pose = 'welcome', transition = {}) {
  const planning = pose === 'planning';
  const compact = pose === 'stamp-success-badge' || pose === 'portrait';
  const seated = pose === 'onBenchWithLetter' || pose === 'waitingOnBench';
  const scene = scenes.includes(pose);
  const t = planning || scene ? 3.6 : time;
  function tween(a, b, at = t) {
    const x = Math.max(0, Math.min(1, (at-a)/(b-a)));
    return x*x*(3-2*x);
  }
  const beat = (a,b,c,at = t) => tween(a,b,at)-tween(b,c,at);
  const action = scene ? gesture(pose, time, beat, tween) : null;
  const look = planning ? 1-beat(.12,1,3.88,time) : tween(.48,.91);
  const glance = planning ? 4*(beat(.4,1,1.9,time)-beat(1.9,2.6,3.55,time)) : 0;
  const gaze = planning ? glance : -3*(1-look);
  const lift = tween(1.02,1.39);
  const smile = tween(.76,1.03);
  const wave = lift*(1-tween(2.5,2.95))*Math.sin((t-1.39)*Math.PI*4);
  const bob = 5*beat(.28,.49,.68)-9*beat(.5,.8,1.12)+3*beat(.87,1.11,1.34)-3*beat(1.25,1.54,1.82);
  const tilt = action?.tilt ?? (8*(1-look)-7*beat(.58,.93,1.34)-4*lift+2*wave);
  const blink = 1-.97*(beat(.46,.54,.63)+beat(2.19,2.27,2.37));
  const arm = transition.arm ?? 44*(1-lift)+9*wave-4*beat(1.2,1.39,1.56);
  const map = 1-look;
  const front = planning ? planningMap(map) : action?.front ?? (pose === 'coffee' ? mug : '');
  const welcome = pose === 'welcome';
  const star = (x,y,r,start) => {
    const scale = r*(tween(start,start+.2)+.25*beat(start+.1,start+.2,start+.38)-.5*tween(start+.55,start+1));
    return `<path transform="translate(${x} ${y}) scale(${scale})" fill="#ffb629" d="M0 -1 Q.1 -.13 1 0 Q.13 .1 0 1 Q-.1 .13 -1 0 Q-.13 -.1 0 -1"/>`;
  };
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${compact ? 320 : width}" height="${compact ? 320 : height}" viewBox="${compact ? '60 -13 200 200' : '0 0 320 240'}" stroke-linecap="round" stroke-linejoin="round">
    ${compact ? `<circle cx="160" cy="87" r="97" fill="#2d8868"/><circle cx="160" cy="87" r="86" fill="#e1f3ce"/>` : transition.scenery ?? scenery()}
    ${compact ? '' : `
    ${seated ? bench : ''}
    <g stroke="${ink}" stroke-width="4.3" fill="${fur}">
      ${seated ? `<rect x="115" y="106" width="89" height="90" rx="33"/>` : `<path d="M132 106Q108 126 116 171L112 204Q111 219 127 219H137Q149 219 149 206V192Q160 195 173 192V206Q173 219 186 219H196Q209 219 206 204L202 169Q207 126 186 104Z"/>`}
      <ellipse cx="151" cy="154" rx="31" ry="34" fill="#e6a668" stroke="none"/>
      <path d="M173 116Q176 158 213 161L210 179Q165 172 160 119" fill="#ffcc58"/>
      <rect x="188" y="156" width="30" height="26" rx="7" fill="#b16a3e"/><path d="M189 164Q203 175 217 164" fill="none"/>
      ${seated ? [129,191].map(x => `<ellipse cx="${x}" cy="199" rx="19" ry="17"/>
        <ellipse cx="${x}" cy="199" rx="11" ry="9" stroke="none" fill="#84462e"/>`).join('') : ''}
      ${welcome || action?.arm != null ? `<g transform="rotate(${action?.arm ?? arm} 188 125)">
        <path d="M178 111 Q213 109 227 91 C242 72 266 90 253 110 Q237 135 196 144"/>
        <g transform="translate(239 101) rotate(41) scale(0.8)" stroke="none" fill="#edac71">
          <ellipse cy="4" rx="8" ry="7"/>
          <circle cx="-8" cy="-5" r="2.8"/><circle cy="-9" r="2.8"/><circle cx="8" cy="-5" r="2.8"/>
        </g>
      </g>` : ''}
    </g>
    `}
    <g stroke="${ink}" stroke-width="4.3" fill="${fur}" transform="${compact ? 'translate(-26 0) scale(1.2)' : ''} translate(${-4*map} ${action?.bob ?? bob+8*map}) rotate(${tilt} ${action?.pivot ?? "157 93"})">
      <rect x="99" y="34" width="115" height="92" rx="45"/>
      <ellipse cx="150" cy="85" rx="48" ry="38" fill="#ca8049" stroke="none"/>
      <circle cx="115" cy="38" r="17"/><circle cx="199" cy="38" r="17"/>
      <circle cx="115" cy="38" r="9" fill="#663621" stroke="none"/><circle cx="199" cy="38" r="9" fill="#663621" stroke="none"/>
      <g transform="translate(0 ${action?.hat ?? -5*beat(.72,.93,1.15)+wave})">
      <path d="M110 56Q116 18 153 18Q192 18 201 56" fill="#ffcd52"/>
      <path d="M120 45H194L200 57H113Z" fill="#a45b2a" stroke-width="3"/>
      <path d="M89 60Q91 52 111 52H200Q218 52 222 60Q224 65 216 65H96Q86 65 89 60Z" fill="#ffc650"/>
      <path d="M130 36Q135 29 147 27" stroke="#fff1b1" stroke-width="4"/>
      <path d="M166 35h1m9 1h1"/>
      </g>
      <g stroke="none" fill="#392016">
        <g transform="translate(${action?.gaze ?? gaze} ${82+(action?.down ?? 4*map)}) scale(1 ${action?.blink ?? blink}) translate(0 -82)">
          <ellipse cx="125" cy="82" rx="6.7" ry="8.2"/><ellipse cx="173" cy="82" rx="6.7" ry="8.2"/>
      <circle cx="127" cy="79" r="2" fill="white"/><circle cx="175" cy="79" r="2" fill="white"/>
        </g>
        <ellipse cx="148" cy="97" rx="21" ry="20" fill="#fff1d2"/>
      <path d="M139 89C139 83 157 83 157 89Q157 95 148 97Q139 95 139 89"/>
      </g>
      <path d="M148 96V102M140 102Q148 ${103+8*smile} 157 101" fill="none" stroke="${ink}" stroke-width="3"/>
    </g>
    ${welcome ? `<g stroke="${ink}" stroke-width="4.3" fill="${fur}">
      <path d="M82 216L69 114Q66 97 55 107" stroke-width="9" fill="none"/><path d="M82 216L69 114Q66 97 55 107" stroke="#b87741" stroke-width="3.5" fill="none"/>
      <path d="M120 127Q102 137 82 128C64 122 59 147 80 151L116 157"/>
      <g transform="rotate(${-10*map+wave*2} 82 128)">
        <path d="M82 121L113 131L148 119L161 163L124 177L95 167Z" fill="#b3d563"/>
      <path d="M113 132L124 175L159 162L147 121Z" fill="#86b853" stroke="none"/>
      <path d="M92 150Q100 140 114 151T152 141" fill="none" stroke="#f8ffe2" stroke-width="6"/><path d="M92 150Q100 140 114 151T152 141" fill="none" stroke="#78bfcf" stroke-width="3"/>
      <circle cx="133" cy="137" r="4" fill="#513621" stroke="none"/>
      </g>
    </g>` : front ?? ''}
    ${pose === 'stamp-success-badge' ? `<circle cx="222" cy="147" r="35" fill="#ffbe30" stroke="#fff7db" stroke-width="6"/>
      <path d="M205 146L217 158L239 135" fill="none" stroke="#68401c" stroke-width="10"/>` : ''}
    ${pose === 'welcome' ? `    ${star(54,48,13,.74)}${star(267,46,16,1.23)}${star(288,72,9,1.48)}` : ''}
  </svg>`;
}

async function generate() {
  for (const pose of scenes) {
    const frames = [];
    for (let i=0; i<=70; i++) {
      frames.push(await sharp(Buffer.from(frame(i/25,pose))).resize(360,270).raw().toBuffer());
    }
    await sharp(Buffer.concat(frames), {raw:{width:360,height:270*frames.length,channels:4,pageHeight:270}})
      .webp({quality:75,alphaQuality:85,effort:6,loop:1,delay:frames.map(() => 40)}).toFile(asset(pose+'.webp'));
  }

  for (const pose of [...scenes, 'coffee', 'stamp-success-badge', 'portrait']) {
    const svg = frame(3.6,pose);
    await sharp(Buffer.from(svg)).png().toFile(asset(pose+'.png'));
  }

  const frames = [];
  for (let i=0; i<90; i++) {
    frames.push(await sharp(Buffer.from(frame(i/25))).ensureAlpha().raw().toBuffer());
  }
  const sequence = () => sharp(Buffer.concat(frames), {raw:{width,height:height*frames.length,channels:4,pageHeight:height}});
  const delay = frames.map((_,i)=> i === frames.length-1 ? 900 : 40);
  await sequence().webp({quality:75,alphaQuality:85,effort:6,loop:1,delay}).toFile(asset('welcome-animation.webp'));
  await sharp(Buffer.from(frame(3.6))).png().toFile(asset('welcome.png'));
  await sequence().flatten({background:'#f7f5ef'}).gif({loop:0,delay,dither:0}).toFile(gif);

  // Four-second seamless loop at 20 fps.
  const planningFrames = [];
  for (let i=0; i<80; i++) {
    planningFrames.push(await sharp(Buffer.from(frame(i/20,'planning'))).resize(400,300).ensureAlpha().raw().toBuffer());
  }
  await sharp(Buffer.concat(planningFrames), {raw:{width:400,height:300*planningFrames.length,channels:4,pageHeight:300}})
    .webp({quality:75,alphaQuality:85,effort:6,loop:0,delay:planningFrames.map(() => 50)}).toFile(asset('map-loop.webp'));
  await sharp(Buffer.from(frame(1,'planning'))).png().toFile(asset('map-poster.png'));
  const preview = sharp(asset('map-loop.webp'), {animated:true});
  const metadata = await preview.metadata();
  await preview.flatten({background:'#f5f3ee'}).gif({loop:0,delay:metadata.delay,dither:0})
    .toFile(fileURLToPath(new URL('../../docs/screenshots/guided-onboarding/planning.gif', import.meta.url)));

  // Keep the PR overview in sync with the artwork.
  const gallery = [
    'welcome', 'telescope', 'coffee', 'emptyNotebook', 'map-poster',
    'onBenchWithLetter', 'waitingOnBench', 'checkingEmptyMail', 'stamp-success-badge', 'portrait',
  ];
  const background = '#f7f5ef';
  const tiles = await Promise.all(gallery.map(async (name, index) => ({
    input: await sharp(asset(name + '.png')).resize(240, 180, { fit: 'contain', background }).png().toBuffer(),
    left: (index % 5) * 240,
    top: Math.floor(index / 5) * 180,
  })));
  await sharp({ create: { width: 1200, height: 360, channels: 3, background } })
    .composite(tiles).png()
    .toFile(fileURLToPath(new URL('../../docs/screenshots/guided-onboarding/buddy-family.png', import.meta.url)));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await generate();
