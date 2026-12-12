// Run with node app/scripts/generate-buddy-welcome.mjs. Coordinates in the 320 × 240 artboard.
import sharp from 'sharp';
import { fileURLToPath } from 'node:url';

const asset = name => fileURLToPath(new URL('../assets/images/buddy/' + name, import.meta.url));
const gif = fileURLToPath(new URL('../../docs/screenshots/guided-onboarding/welcome.gif', import.meta.url));
const width = 640, height = 480;
const cocoa = '#582e24', fur = '#bc6835', light = '#db8745', cream = '#ffdda1';

const paw = (x,y) => `<ellipse cx="${x}" cy="${y}" rx="15" ry="13" fill="${fur}"/>
  <path d="M${x-7} ${y-4}h10" stroke="${light}" stroke-width="5"/>`;
const bench = `<g fill="#97572f"><rect x="57" y="146" width="207" height="32" rx="8"/>
  <rect x="68" y="183" width="12" height="34" rx="5"/><rect x="241" y="183" width="12" height="34" rx="5"/>
  <rect x="48" y="181" width="224" height="14" rx="7" fill="#cd8143"/></g>`;
const letter = `<g transform="rotate(-8 160 174)">
  <rect x="115" y="147" width="90" height="53" rx="7" fill="#ffca55"/>
  <path d="M119 151L156 178Q160 181 164 178L201 151" fill="#fff2b6" stroke="#fff2b6" stroke-width="6"/>
  <path d="M160 186C130 167 153 160 160 170C167 160 190 167 160 186" fill="#ed6045"/>
  ${paw(117,174)}${paw(203,174)}</g>`;
const notebook = `<g transform="rotate(5 160 174)">
  <rect x="106" y="147" width="108" height="58" rx="7" fill="#22745c"/>
  <path d="M111 148Q137 139 160 149Q183 139 209 148V196Q185 188 160 198Q135 188 111 196Z" fill="#fff8d9"/>
  <path d="M160 151V194" stroke="#efcf90" stroke-width="4"/>
  <path d="M183 145V168L190 162L197 168V144Z" fill="#fa7954"/>
  ${paw(109,172)}${paw(211,172)}</g>`;
const telescope = `<path d="M199 162L233 118" stroke="${fur}" stroke-width="27"/>
  <g transform="translate(185 93) rotate(-13)">
    <rect x="-9" y="-13" width="60" height="26" rx="7" fill="#184e48"/>
    <rect x="21" y="-17" width="62" height="34" rx="6" fill="#299c81"/>
    <rect x="50" y="-21" width="41" height="42" rx="6" fill="#fec349"/>
    <ellipse cx="90" cy="0" rx="13" ry="24" fill="#174941"/>
    <ellipse cx="92" cy="0" rx="8" ry="18" fill="#8ae3de"/>
    <path d="M91 -11L90 -5" stroke="white" stroke-width="4"/>
    ${paw(42,17)}</g>${paw(116,172)}`;
const mailbox = `<rect x="236" y="146" width="13" height="72" rx="5" fill="#84462e"/>
  <path d="M202 158V123Q202 97 226 97H267Q292 97 292 122V158Z" fill="#269779"/>
  <path d="M206 154V122A20 20 0 0 1 246 122V154Z" fill="#164b44"/>
  <rect x="186" y="153" width="64" height="10" rx="5" fill="#61c596"/>
  <path d="M267 129V80H285" stroke="#f46248" stroke-width="10" fill="none"/>
  ${paw(112,172)}${paw(196,158)}`;
const mug = `<circle cx="191" cy="170" r="15" stroke="#15735a" stroke-width="10" fill="none"/>
  <rect x="129" y="147" width="62" height="49" rx="15" fill="#209579"/>
  <ellipse cx="160" cy="151" rx="29" ry="6" fill="${cocoa}" stroke="#fff4cc" stroke-width="4"/>
  <path d="M151 183L160 164L169 183Z" fill="#ffdf73"/>${paw(125,171)}${paw(200,177)}`;
const props = {
  telescope, emptyNotebook: notebook, onBenchWithLetter: letter, checkingEmptyMail: mailbox,
  waitingOnBench: paw(124,175)+paw(196,175), coffee: mug,
};

function planningMap(raised) {
  return `<g transform="translate(0 ${-23*raised})">
    <path d="M103 145L141 155L180 145L217 155V204L180 194L141 204L103 194Z" fill="#acdc67" stroke="#fff9dc" stroke-width="6"/>
    <path d="M141 155L180 145V194L141 204Z" fill="#75ba62"/>
    <path d="M106 181Q134 158 156 179T214 172" stroke="white" stroke-width="6" fill="none"/>
    <circle cx="180" cy="163" r="8" fill="#fa593a"/><circle cx="180" cy="163" r="3" fill="white"/>
    ${paw(103,173)}${paw(217,180)}</g>`;
}


function frame(time, pose = 'welcome') {
  const planning = pose === 'planning';
  const compact = pose === 'stamp-success-badge' || pose === 'portrait';
  const seated = pose === 'onBenchWithLetter' || pose === 'waitingOnBench';
  const t = planning ? 3.6 : time;
  function tween(a, b, at = t) {
    const x = Math.max(0, Math.min(1, (at-a)/(b-a)));
    return x*x*(3-2*x);
  }
  const beat = (a,b,c,at = t) => tween(a,b,at)-tween(b,c,at);
  const look = planning ? 1-beat(.12,1,3.88,time) : tween(.48,.91);
  const glance = planning ? 4*(beat(.4,1,1.9,time)-beat(1.9,2.6,3.55,time)) : 0;
  const gaze = planning ? glance : -3*(1-look);
  const lift = tween(1.02,1.39);
  const smile = tween(.76,1.03);
  const wave = lift*(1-tween(2.5,2.95))*Math.sin((t-1.39)*Math.PI*4);
  const bob = 5*beat(.28,.49,.68)-9*beat(.5,.8,1.12)+3*beat(.87,1.11,1.34)-3*beat(1.25,1.54,1.82);
  const tilt = pose === "checkingEmptyMail" ? 9 : pose === "telescope" ? 0 : 8*(1-look)-7*beat(.58,.93,1.34)-4*lift+2*wave;
  const blink = 1-.97*(beat(.46,.54,.63)+beat(2.19,2.27,2.37));
  const arm = -28+74*lift+14*wave+5*beat(1.2,1.39,1.56);
  const map = 1-look;
  const front = planning ? planningMap(map) : props[pose];
  const tree = (x,y,k) => `<g transform="translate(${x} ${y}) scale(${k})">
    <rect x="-4" y="-25" width="8" height="27" rx="4" fill="#50886a"/>
    <path d="M-21 -15 Q-27 -15 -23 -22 L-11 -41 H-16 Q-21 -41 -17 -47 L-4 -72 Q0 -78 4 -72 L17 -47 Q21 -41 16 -41 H11 L23 -22 Q27 -15 21 -15Z" fill="#86c494"/>
    <path d="M0 -71 L17 -46 Q20 -41 15 -41 H10 L23 -22 Q27 -15 21 -15 H0Z" fill="#64a883"/>
  </g>`;
  const star = (x,y,r,start) => {
    const scale = r*(tween(start,start+.2)+.25*beat(start+.1,start+.2,start+.38)-.5*tween(start+.55,start+1));
    return `<path transform="translate(${x} ${y}) scale(${scale})" fill="#ffb629" d="M0 -1 Q.1 -.13 1 0 Q.13 .1 0 1 Q-.1 .13 -1 0 Q-.13 -.1 0 -1"/>`;
  };
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${compact ? 320 : width}" height="${compact ? 320 : height}" viewBox="${compact ? '60 -13 200 200' : '0 0 320 240'}" stroke-linecap="round" stroke-linejoin="round">
    ${compact ? `<circle cx="160" cy="87" r="97" fill="#2d8868"/><circle cx="160" cy="87" r="86" fill="#e1f3ce"/>` : `
    <ellipse cx="157" cy="134" rx="131" ry="86" fill="#e2f2dc"/>
    <circle cx="64" cy="86" r="23" fill="#ffda76"/>
    <path d="M27 163L82 107Q89 100 96 107L159 166L224 109Q229 105 236 112L292 171Z" fill="#c0e1c0"/>
    ${tree(47,199,.78)}${tree(74,204,1.14)}${tree(271,201,1.12)}${tree(294,205,.57)}
    <ellipse cx="160" cy="211" rx="132" ry="13" fill="#a5d294"/>
    <ellipse cx="159" cy="216" rx="78" ry="9" fill="#78af78"/>
    ${seated ? bench : ''}
    <rect x="101" y="126" width="117" height="76" rx="23" fill="#32634e"/>
    ${seated ? '' : `<g fill="#914726">
      <rect x="115" y="176" width="37" height="44" rx="16"/><rect x="167" y="176" width="37" height="44" rx="16"/>
    </g>`}
    <g transform="translate(0 ${bob*.35})">
      <rect x="111" y="120" width="97" height="84" rx="41" fill="${fur}"/>
      <ellipse cx="160" cy="172" rx="31" ry="28" fill="${cream}"/>
      <path d="M118 131L200 127Q202 154 164 165Q157 168 150 163Z" fill="#14755c"/>
      <path d="M179 148Q206 148 207 174Q185 173 179 148" fill="#199974"/>
      <path d="M120 139Q153 159 195 139" stroke="#38b78d" stroke-width="8" fill="none"/>
    </g>
    ${seated ? [127,193].map(x => `<ellipse cx="${x}" cy="199" rx="19" ry="17" fill="#914726"/>
      <ellipse cx="${x}" cy="199" rx="12" ry="10" fill="#c77843"/>`).join('') : ''}
    `}
    <g transform="translate(${-5*map} ${bob+8*map}) rotate(${tilt} 160 132)">
      ${[103,217].map(x=>`<circle cx="${x}" cy="60" r="24" fill="${fur}"/><circle cx="${x}" cy="60" r="14" fill="#8a4228"/>`).join('')}
      <rect x="89" y="38" width="142" height="106" rx="52" fill="${fur}"/>
      <rect x="93" y="48" width="134" height="90" rx="44" fill="${light}"/>
      <g transform="translate(${-6*map} ${7*map})">
        ${[132,188].map(x=>`<g transform="translate(${x} 94) scale(1 ${blink})">
          <rect x="-14" y="-18" width="28" height="35" rx="14" fill="white"/>
          <rect x="${-8+gaze}" y="${-11+5*map}" width="17" height="24" rx="8.5" fill="${cocoa}"/>
          <circle cx="${4+gaze}" cy="${-6+5*map}" r="3.6" fill="white"/>
        </g>`).join('')}
        <ellipse cx="116" cy="113" rx="9" ry="5" fill="#f8a065"/><ellipse cx="204" cy="113" rx="9" ry="5" fill="#f8a065"/>
        <rect x="133" y="101" width="54" height="36" rx="18" fill="${cream}"/>
        <path d="M147 119Q160 124 173 119Q160 ${130+17*smile} 147 119" fill="${cocoa}"/>
        <path d="M154 129Q160 124 166 129Q160 135 154 129" fill="#ff8170" opacity="${smile}"/>
        <path d="M150 107Q160 103 170 107C175 112 163 118 160 118S145 112 150 107" fill="${cocoa}"/>
      </g>
      <g transform="translate(0 ${-6*beat(.72,.93,1.15)+2*wave})">
        <path d="M108 60L119 29Q122 19 135 19H185Q198 19 201 29L212 60Z" fill="#ffc039"/>
        <path d="M132 28H167" stroke="#ffe597" stroke-width="7"/>
        <path d="M114 44H206L211 58H109Z" fill="#8a4826"/>
        <rect x="78" y="54" width="164" height="15" rx="7.5" fill="#d88423"/>
        <rect x="78" y="52" width="164" height="11" rx="6" fill="#ffce53"/>
        <circle cx="160" cy="47" r="13" fill="#fff2b7"/>
        <path d="M160 36L169 52H151Z" fill="#27835d"/>
      </g>
    </g>
    ${compact ? '' : front ?? `
      <g transform="translate(202 158) rotate(${-arm})">
        <rect x="-14" y="-15" width="68" height="32" rx="16" fill="${fur}"/>
        <g transform="translate(53 0) rotate(${-wave*13})">
          <circle r="20" fill="${light}"/>
          <circle cx="2" cy="-16" r="8" fill="${light}"/>
          <ellipse rx="9" ry="11" fill="#8f4429"/>
          ${[-9,0,9].map(y=>`<circle cx="${y ? 10 : 14}" cy="${y}" r="3.3" fill="#8f4429"/>`).join('')}
        </g>
      </g>
    <g transform="translate(${13*map} ${-24*map+2*wave}) rotate(${-8+12*map} 119 177)">
      <path d="M78 151L106 160L135 151L161 159V204L135 196L106 204L78 195Z" fill="#a3d859" stroke="#fff9dc" stroke-width="6"/>
      <path d="M106 161L135 152V195L106 203Z" fill="#72b75d"/>
      <path d="M82 183Q105 167 119 182T157 179" stroke="#ecfff5" stroke-width="5" fill="none"/>
      <circle cx="136" cy="170" r="7" fill="#fa593a"/><circle cx="136" cy="170" r="2.8" fill="white"/>
      <rect x="77" y="164" width="30" height="26" rx="13" fill="${fur}"/>
      <path d="M83 171H95" stroke="${light}" stroke-width="6"/>
    </g>
    `}
    ${pose === 'stamp-success-badge' ? `<circle cx="222" cy="147" r="35" fill="#ffbe30" stroke="#fff7db" stroke-width="6"/>
      <path d="M205 146L217 158L239 135" fill="none" stroke="#68401c" stroke-width="10"/>` : ''}
    ${pose === 'welcome' ? `    ${star(54,48,13,.74)}${star(267,46,16,1.23)}${star(288,72,9,1.48)}` : ''}
  </svg>`;
}

for (const pose of [...Object.keys(props), 'stamp-success-badge', 'portrait']) {
  const svg = frame(3.6,pose);
  await sharp(Buffer.from(svg)).png().toFile(asset(pose+'.png'));
}

const frames = [];
for (let i=0; i<90; i++) {
  frames.push(await sharp(Buffer.from(frame(i/25))).ensureAlpha().raw().toBuffer());
}
const sequence = () => sharp(Buffer.concat(frames), {raw:{width,height:height*frames.length,channels:4,pageHeight:height}});
const delay = frames.map((_,i)=> i === frames.length-1 ? 900 : 40);
await sequence().webp({quality:90,loop:1,delay}).toFile(asset('welcome.webp'));
await sharp(Buffer.from(frame(3.6))).png().toFile(asset('welcome.png'));
await sequence().flatten({background:'#f7f5ef'}).gif({loop:0,delay,dither:0}).toFile(gif);

// Four-second seamless loop at 20 fps.
const planningFrames = [];
for (let i=0; i<80; i++) {
  planningFrames.push(await sharp(Buffer.from(frame(i/20,'planning'))).resize(400,300).ensureAlpha().raw().toBuffer());
}
await sharp(Buffer.concat(planningFrames), {raw:{width:400,height:300*planningFrames.length,channels:4,pageHeight:300}})
  .webp({quality:86,loop:0,delay:planningFrames.map(() => 50)}).toFile(asset('map-loop.webp'));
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
