import Feather from '@expo/vector-icons/Feather';
import { Image, type ImageSource } from 'expo-image';
import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import type { BadgeEntry } from '@/lib/badge-types';
import { useAuth } from '@/lib/auth';
import { BadgeEngraving } from './badge-engraving';
import { buildAuthenticatedImageSource } from '@/lib/images';
import { isProfileFrameId, profileAvatarLayout, profileFrameLayout, type ProfileFrameId } from '@/lib/profile-frame-geometry';

// Individual transparent assets avoid atlas coordinates and neighbouring frame bleed.
const frames: Record<ProfileFrameId, { active: number; locked: number }> = {
  bronze: {
    active: require('@/assets/images/badges/bronze.webp'),
    locked: require('@/assets/images/badges/bronze-locked.webp'),
  },
  silver: {
    active: require('@/assets/images/badges/silver.webp'),
    locked: require('@/assets/images/badges/silver-locked.webp'),
  },
  gold: {
    active: require('@/assets/images/badges/gold.webp'),
    locked: require('@/assets/images/badges/gold-locked.webp'),
  },
  king: {
    active: require('@/assets/images/badges/king-raised-crown.webp'),
    locked: require('@/assets/images/badges/king-raised-crown-locked.webp'),
  },
  backpack: {
    active: require('@/assets/images/badges/backpack.webp'),
    locked: require('@/assets/images/badges/backpack-locked.webp'),
  },
  steiger: {
    active: require('@/assets/images/badges/steiger.webp'),
    locked: require('@/assets/images/badges/steiger-locked.webp'),
  },
  shoe: {
    active: require('@/assets/images/badges/shoe.webp'),
    locked: require('@/assets/images/badges/shoe-locked.webp'),
  },
  emperor: {
    active: require('@/assets/images/badges/emperor.webp'),
    locked: require('@/assets/images/badges/emperor-locked.webp'),
  },
  prince: {
    active: require('@/assets/images/badges/prince.webp'),
    locked: require('@/assets/images/badges/prince-locked.webp'),
  },
  goethe: {
    active: require('@/assets/images/badges/goethe.webp'),
    locked: require('@/assets/images/badges/goethe-locked.webp'),
  },
  witch: {
    active: require('@/assets/images/badges/witch.webp'),
    locked: require('@/assets/images/badges/witch-locked.webp'),
  },
  border: {
    active: require('@/assets/images/badges/border.webp'),
    locked: require('@/assets/images/badges/border-locked.webp'),
  },
};

const medalColors:Record<string,{fill:string;ink:string}>={bronze:{fill:'#ecd1ba',ink:'#6d4229'},silver:{fill:'#dfe5e4',ink:'#3e5350'},gold:{fill:'#f1dfaa',ink:'#70501b'},king:{fill:'#eddbac',ink:'#6b4b20'},emperor:{fill:'#ead797',ink:'#435b33'},backpack:{fill:'#dfe5e2',ink:'#3a4e48'},steiger:{fill:'#d9dfd9',ink:'#405148'},shoe:{fill:'#e8c5a8',ink:'#68442b'},goethe:{fill:'#eee0ba',ink:'#6d5630'},witch:{fill:'#d9e1c8',ink:'#435c42'},border:{fill:'#d1e0d0',ink:'#3d6050'},prince:{fill:'#c9e2d9',ink:'#32685a'}};

const crownedRings: Record<string, { canvas: number; left: number; top: number; width: number; height: number }> = {
  king: { canvas: 628, left: 77, top: 136, width: 468, height: 464 },
  emperor: { canvas: 420, left: 20, top: 48, width: 384, height: 370 },
  prince: { canvas: 420, left: 14, top: 30, width: 402, height: 378 },
};

export function badgeCrownSpace(size: number) {
  // Reserve the crown's full overhang for every frame, so neighbouring rings
  // share a baseline and callers cannot collide with content above the badge.
  return Math.ceil(size * crownedRings.king.top / crownedRings.king.height) + 4;
}

function BadgeFrame({
  frameId,
  size,
  locked = false,
  children,
}: {
  frameId: string;
  size: number;
  locked?: boolean;
  children: React.ReactNode;
}) {
  const artwork = isProfileFrameId(frameId) ? frames[frameId] : undefined;
  const ring = crownedRings[frameId];
  const artworkStyle = ring
    ? {
        position: 'absolute' as const,
        width: size * ring.canvas / ring.width,
        height: size * ring.canvas / ring.height,
        left: -size * ring.left / ring.width,
        top: -size * ring.top / ring.height,
      }
    : StyleSheet.absoluteFill;
  return (
    <View style={{ width: size, paddingTop: badgeCrownSpace(size) }}>
      <View
        accessible={false}
        style={{
          width: size,
          height: size,
          alignItems: 'center',
          justifyContent: 'center',
          overflow: 'visible',
        }}
      >
        {children}
        {artwork ? (
          <Image
            pointerEvents="none"
            source={locked ? artwork.locked : artwork.active}
            contentFit={ring ? 'fill' : 'contain'}
            style={[artworkStyle, { opacity: locked ? 0.65 : 1 }]}
          />
        ) : (
          <View
            style={[
              StyleSheet.absoluteFill,
              { borderWidth: 2, borderColor: '#d9dfd7', borderRadius: size / 2 },
            ]}
          />
        )}
        {locked ? (
          <View style={[styles.lock, { width: size * 0.28, height: size * 0.28 }]}>
            <Feather name="lock" size={size * 0.15} color="#fff" />
          </View>
        ) : null}
      </View>
    </View>
  );
}

export function ProfileAvatar({
  frame,
  size,
  image,
  initials,
  color = '#f5f3ee',
  showEmptyFrame,
}: {
  frame?: string;
  size: number;
  /** Stored picture of a profile, or a bundled image. */
  image?: string | ImageSource | number;
  initials?: string;
  color?: string;
  showEmptyFrame?: boolean;
}) {
  const { accessToken } = useAuth();
  const { width, height, centerX, centerY, photoDiameter, outlineRadius } = profileAvatarLayout(size);
  const radius = photoDiameter / 2;
  return (
    <View style={{ width, height }}>
      <View style={[styles.center, {
        position: 'absolute',
        left: centerX - radius,
        top: centerY - radius,
        width: photoDiameter,
        height: photoDiameter,
        borderRadius: radius,
        backgroundColor: color,
      }]}>
        {image ? (
          <Image
            cachePolicy="disk"
            contentFit="cover"
            source={typeof image === 'string' ? buildAuthenticatedImageSource(image, accessToken, { width: 256 }) : image}
            style={StyleSheet.absoluteFill}
          />
        ) : initials ? (
          <Text style={{ fontSize: photoDiameter * 0.4, color: '#203829', fontWeight: '700' }}>
            {initials}
          </Text>
        ) : (
          <Feather name="user" size={photoDiameter * 0.56} color="#2e6b4b" />
        )}
      </View>
      {isProfileFrameId(frame) ? (
        <Image
          pointerEvents="none"
          source={frames[frame].active}
          contentFit="contain"
          style={[styles.frame, profileFrameLayout(frame, size)]}
        />
      ) : showEmptyFrame || frame ? (
        <View pointerEvents="none" style={[styles.frame, styles.emptyFrame, {
          left: centerX - outlineRadius,
          top: centerY - outlineRadius,
          width: outlineRadius * 2,
          height: outlineRadius * 2,
          borderRadius: outlineRadius,
        }]} />
      ) : null}
    </View>
  );
}

export function BadgeArtwork({
  entry,
  frame,
  size = 100,
  locked = false,
}: {
  entry?: BadgeEntry;
  frame?: string;
  size?: number;
  locked?: boolean;
}) {
  const frameId = entry?.frame || frame || '';
  const diameter = size * 0.76;
  const palette = medalColors[frameId];
  return (
    <BadgeFrame frameId={frameId} size={size} locked={locked}>
      <View style={[styles.center, {
        width: diameter,
        height: diameter,
        borderRadius: diameter / 2,
        backgroundColor: locked ? '#e4e3df' : entry ? palette?.fill || '#eee8d6' : '#f5f3ee',
      }]}>
        <BadgeEngraving
          frame={frameId}
          icon={entry?.icon}
          size={size * 0.34}
          ink={locked ? '#646662' : palette?.ink ?? '#2e6b4b'}
          fill={locked ? '#e4e3df' : palette?.fill ?? '#eee8d6'}
        />
      </View>
    </BadgeFrame>
  );
}
const styles = StyleSheet.create({
  frame: {
    position: 'absolute',
  },
  emptyFrame: {
    borderWidth: 2,
    borderColor: '#d9dfd7',
  },
  lock: {
    position: 'absolute',
    bottom: 0,
    right: 0,
    borderRadius: 100,
    borderWidth: 1,
    borderColor: '#fff',
    backgroundColor: '#49534b',
    alignItems: 'center',
    justifyContent: 'center',
  },
  center: {
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
