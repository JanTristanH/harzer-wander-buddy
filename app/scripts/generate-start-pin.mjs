import { writeFile } from 'node:fs/promises';
import { Buffer } from 'node:buffer';
import sharp from 'sharp';
import markerStyle from '../lib/map-marker-style.js';

// Same contour, edge and shadow as the stamp and parking pins, with the Feather flag in place of a number.
const { geometry } = markerStyle;
const RED = '#c2412d';
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${geometry.width}" height="${geometry.height}" viewBox="0 0 ${geometry.width} ${geometry.height}">
  <defs><filter id="shadow" x="-60%" y="-60%" width="220%" height="220%">
    <feDropShadow dx="0" dy="4" stdDeviation="2.2" flood-color="#141e14" flood-opacity="0.24"/>
  </filter></defs>
  <g filter="url(#shadow)">
    <path d="${geometry.pinPath}" fill="${RED}" stroke="#ffffff" stroke-width="2"/>
    <circle cx="${geometry.width / 2}" cy="${geometry.badgeY}" r="14" fill="#ffffff"/>
    <g transform="translate(19.6 16.2) scale(0.72)" stroke="${RED}" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round">
      <path fill="${RED}" d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z"/>
      <path d="M4 22V15"/>
    </g>
  </g>
</svg>`;
for (const scale of [1, 2, 3]) {
  const suffix = scale === 1 ? '' : `@${scale}x`;
  const image = await sharp(Buffer.from(svg), { density: 288 })
    .resize(geometry.outputWidth * scale, geometry.outputHeight * scale, { fit: 'fill' }).png().toBuffer();
  await writeFile(new URL(`../assets/images/map/start-pin${suffix}.png`, import.meta.url), image);
}
