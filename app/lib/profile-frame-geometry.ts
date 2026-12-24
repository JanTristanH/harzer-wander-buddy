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
  // Centre in the ring, clear of the crown. The mountains may overlap the bottom of the photo.
  emperor: { canvas: 420, x: 211, y: 237, radius: 104 },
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

/**
 * Space the avatar needs in the profile header: exactly the visible photo or
 * artwork. Without a frame the photo itself grows; wide frames shrink so the
 * name next to them keeps enough room.
 */
export function profileHeaderAvatarLayout(frame: string | undefined, screenWidth: number) {
  if (!isProfileFrameId(frame)) {
    const photo = Math.min(104, Math.round(screenWidth * 0.26));
    const size = photo / profileAvatarLayout(1).photoDiameter;
    const { centerX, centerY, outlineRadius } = profileAvatarLayout(size);
    // An unknown frame falls back to a plain ring around the photo.
    const radius = frame ? outlineRadius : photo / 2;
    return { size, left: centerX - radius, top: centerY - radius, width: radius * 2, height: radius * 2 };
  }
  const preferredSize = Math.min(174, Math.round(screenWidth * 0.44));
  const maxWidth = Math.min(184, screenWidth * 0.46);
  const size = preferredSize * Math.min(1, maxWidth / profileFrameLayout(frame, preferredSize).width);
  return { size, ...profileFrameLayout(frame, size) };
}
