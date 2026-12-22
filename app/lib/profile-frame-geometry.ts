// Average opposite inner edges across the central 20% of each WebP, allowing
// up to 3 source pixels for irregular ornaments. The largest clear circle
// alone would shift the photo away from details like the compass.
// The radius leaves room for antialiasing between the photo and the illustration.
export const profileFrameOpenings = {
  // Leave ~2.5 layout pixels for downsampling the metal rings at size 118.
  bronze: { canvas: 420, x: 211, y: 211, radius: 118 },
  silver: { canvas: 420, x: 211, y: 211, radius: 118 },
  gold: { canvas: 420, x: 211, y: 211, radius: 118 },
  king: { canvas: 628, x: 309, y: 358, radius: 135 },
  backpack: { canvas: 420, x: 211, y: 184, radius: 100 },
  steiger: { canvas: 420, x: 211, y: 186, radius: 98 },
  shoe: { canvas: 420, x: 211, y: 183, radius: 80 },
  emperor: { canvas: 420, x: 211, y: 215, radius: 77 },
  prince: { canvas: 420, x: 214, y: 208, radius: 103 },
  goethe: { canvas: 420, x: 210, y: 206, radius: 109 },
  witch: { canvas: 420, x: 208, y: 197, radius: 100 },
  // Centre on the outer ring. The compass may overlap the bottom of the photo.
  border: { canvas: 420, x: 210, y: 205, radius: 112 },
} as const;

export type ProfileFrameId = keyof typeof profileFrameOpenings;

export function isProfileFrameId(frame?: string): frame is ProfileFrameId {
  return frame !== undefined && Object.prototype.hasOwnProperty.call(profileFrameOpenings, frame);
}

export function profileAvatarLayout(size: number) {
  return {
    width: size * 1.3,
    height: size * 1.34,
    centerX: size * 0.65,
    centerY: size * 0.65,
    photoDiameter: size * 0.46,
    outlineRadius: size * 0.29,
  };
}

export function profileFrameLayout(frame: ProfileFrameId, size: number) {
  const { centerX, centerY, photoDiameter } = profileAvatarLayout(size);
  const opening = profileFrameOpenings[frame];
  const scale = photoDiameter / (2 * opening.radius);
  const artworkSize = opening.canvas * scale;
  return {
    left: centerX - opening.x * scale,
    top: centerY - opening.y * scale,
    width: artworkSize,
    height: artworkSize,
  };
}
