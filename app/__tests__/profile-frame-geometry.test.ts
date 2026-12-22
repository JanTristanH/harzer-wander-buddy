import { join } from 'node:path';
import sharp from 'sharp';
import { profileAvatarLayout, profileFrameLayout, profileFrameOpenings, profileHeaderAvatarLayout } from '@/lib/profile-frame-geometry';

type Frame = keyof typeof profileFrameOpenings;

test.each(Object.keys(profileFrameOpenings) as Frame[])(
  '%s fits around the fixed photo circle without clipping the artwork',
  async (frame) => {
    const asset = frame === 'king' ? 'king-raised-crown' : frame;
    const { data, info } = await sharp(join(__dirname, '../assets/images/badges', `${asset}.webp`))
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    const opening = profileFrameOpenings[frame];
    expect([info.width, info.height]).toEqual([opening.canvas, opening.canvas]);

    // Measure the opening independently. A smaller clear circle can still
    // be off-centre, especially above the compass on the border frame.
    const band = Math.floor(info.width / 10);
    // The emperor's crown and mountains hide the ring above and below the photo.
    for (const horizontal of frame === 'emperor' ? [true] : [true, false]) {
      let imbalance = 0;
      for (let offset = -band; offset <= band; offset++) {
        const distance = (direction: number) => {
          const outer = frame === 'border';
          for (let step = 0; step < info.width / 2; step++) {
            const i = outer ? info.width / 2 - 1 - step : step;
            const delta = direction > 0 ? i : -i - 1;
            const x = opening.x + (horizontal ? delta : offset);
            const y = opening.y + (horizontal ? offset : delta);
            if (x < 0 || y < 0 || x >= info.width || y >= info.height) continue;
            if (data[(y * info.width + x) * info.channels + 3] >= 128) return i;
          }
          throw new Error('Missing frame edge');
        };
        imbalance += distance(1) - distance(-1);
      }
      expect(Math.abs(imbalance) / (2 * band + 1) / 2).toBeLessThanOrEqual(3.5);
    }

    // The alpha left by the asset export inside the hole is at most 5/255.
    // Only the compass and the mountains may enter the lower third of the photo.
    let maximumAlpha = 0;
    for (let y = opening.y - opening.radius; y < opening.y + opening.radius; y++) {
      for (let x = opening.x - opening.radius; x < opening.x + opening.radius; x++) {
        if (Math.hypot(x + 0.5 - opening.x, y + 0.5 - opening.y) <= opening.radius) {
          if ((frame === 'border' || frame === 'emperor') && y >= opening.y + opening.radius / 3) continue;
          maximumAlpha = Math.max(maximumAlpha, data[(y * info.width + x) * info.channels + 3]);
        }
      }
    }
    expect(maximumAlpha).toBeLessThanOrEqual(5);

    const size = 118;
    const avatar = profileAvatarLayout(size);
    const artwork = profileFrameLayout(frame, size);
    const scale = artwork.width / opening.canvas;
    expect(artwork.left + opening.x * scale).toBeCloseTo(avatar.centerX);
    expect(artwork.top + opening.y * scale).toBeCloseTo(avatar.centerY);
    expect(2 * opening.radius * scale).toBeCloseTo(avatar.photoDiameter);
    expect(artwork.left).toBeGreaterThanOrEqual(0);
    expect(artwork.top).toBeGreaterThanOrEqual(0);
    expect(artwork.left + artwork.width).toBeLessThanOrEqual(avatar.width);
    expect(artwork.top + artwork.height).toBeLessThanOrEqual(avatar.height);
  },
);

test.each([320, 390, 430, 1280])('profile header uses only the visible avatar space at width %i', (screenWidth) => {
  const plain = profileHeaderAvatarLayout(undefined, screenWidth);
  const { photoDiameter } = profileAvatarLayout(plain.size);
  expect(plain.width).toBeCloseTo(photoDiameter);
  expect(plain.height).toBeCloseTo(photoDiameter);

  for (const frame of Object.keys(profileFrameOpenings) as Frame[]) {
    const framed = profileHeaderAvatarLayout(frame, screenWidth);
    expect(framed).toMatchObject(profileFrameLayout(frame, framed.size));
    // Name, title and edit button keep at least a third of the screen.
    expect(Math.min(screenWidth, 640) - 40 - 16 - framed.width).toBeGreaterThanOrEqual(Math.min(screenWidth, 640) / 3);
  }
});
