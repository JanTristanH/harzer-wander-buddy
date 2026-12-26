import Feather from '@expo/vector-icons/Feather';
import React from 'react';
import { Platform, Text, View } from 'react-native';

import MapView, { Marker, type Region } from '@/components/maps/map-primitives';
import { themedStyles, useTheme } from '@/hooks/use-theme';
import type { Stampbox } from '@/lib/api';
import { specialMarkerVisualKind } from '@/lib/group-marker';
import { getPreGeneratedMapMarkerFallbackImageSource, getPreGeneratedMapMarkerImageSource } from '@/lib/map-marker-images';
import { geometry } from '@/lib/map-marker-style';
import { isPreviewMapBlocked } from '@/lib/preview-diagnostics';
import { isSpecialStamp } from '@/lib/stamp-catalog';

const HARZ_REGION: Region = { latitude: 51.7544, longitude: 10.6182, latitudeDelta: 0.42, longitudeDelta: 0.42 };
const MARKER_ANCHOR = { x: 0.5, y: 1 };

/** The stamps collected in one booklet. Open locations stay on the main map. */
export function StampBookletMap({ stamps, isOffline, onStampPress }: {
  stamps: Stampbox[]; isOffline: boolean; onStampPress: (stampId: string) => void;
}) {
  const colors = useTheme();
  const styles = useStyles();
  if (isOffline || isPreviewMapBlocked) {
    return (
      <View style={styles.unavailable}>
        <Feather color={colors.buddy.icon} name={isOffline ? 'wifi-off' : 'map'} size={22} />
        <Text style={styles.hint}>
          {isOffline ? 'Die Karte dieses Hefts ist offline nicht verfügbar. Die Liste zeigt alle Stempel.'
            : 'Die Karte ist in dieser App-Version nicht verfügbar.'}
        </Text>
      </View>
    );
  }
  return (
    <MapView initialRegion={HARZ_REGION} style={styles.map} toolbarEnabled={false} userInterfaceStyle="light">
      {stamps.map((stamp) => {
        const { latitude, longitude } = stamp;
        if (typeof latitude !== 'number' || typeof longitude !== 'number') return null;
        const special = isSpecialStamp(stamp);
        const visualKind = special ? specialMarkerVisualKind('visited-stamp') : 'visited-stamp';
        const label = stamp.number?.trim() || '--';
        return (
          <Marker
            accessibilityLabel={`${label} ${stamp.name}`}
            anchor={MARKER_ANCHOR}
            coordinate={{ latitude, longitude }}
            image={getPreGeneratedMapMarkerImageSource({ kind: visualKind, label }) ?? getPreGeneratedMapMarkerFallbackImageSource(visualKind)}
            key={stamp.ID}
            onPress={() => onStampPress(stamp.ID)}
            pinColor={Platform.OS === 'web' ? geometry.colors['visited-stamp'] : undefined}
            pinType={special ? 'special' : 'regular'}
            tracksViewChanges={false}>
            {/* Native pin images already contain the number; on the web it is drawn from the text. */}
            {Platform.OS === 'web' ? <Text>{label}</Text> : null}
          </Marker>
        );
      })}
    </MapView>
  );
}

const useStyles = themedStyles((colors) => ({
  map: { width: '100%', height: '100%' },
  unavailable: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, padding: 24, backgroundColor: colors.buddy.input },
  hint: { color: colors.buddy.hint, fontSize: 14, lineHeight: 20, textAlign: 'center' },
}));
