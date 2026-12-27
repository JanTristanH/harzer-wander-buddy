import { OfflineStampCard } from '@/components/offline-stamp-card';
import React, { useMemo } from 'react';
import { Alert, Platform, Text } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { OfflineMapManager } from '@/components/offline-map-manager';
import { PageCard, PageShell } from '@/components/page-shell';
import { useTheme } from '@/hooks/use-theme';
import { useSteadyConnectivity } from '@/lib/connectivity';
import { triggerHaptic } from '@/lib/haptics-preferences';
import { cancelOfflineMapDownload, deleteOfflineMap, startOfflineMapDownload, useOfflineMaps } from '@/lib/offline-map-store';
import { boundsAround, type OfflineMapPack, type OfflineMapTarget } from '@/lib/offline-maps';

const title = 'Offline-Karten';

export default function OfflineMapsScreen() {
  const { buddy } = useTheme();
  const { latitude, longitude } = useLocalSearchParams<{ latitude?: string; longitude?: string }>();
  const { packs, loaded, download, error, completedDownload } = useOfflineMaps();
  const { confirmedOffline: offline } = useSteadyConnectivity();
  const currentArea = useMemo<OfflineMapTarget | undefined>(() => {
    if (!latitude || !longitude) return undefined;
    try {
      return { name: 'Mein Kartenausschnitt', bounds: boundsAround(Number(latitude), Number(longitude)) };
    } catch { return undefined; } // The map was opened outside the Harz.
  }, [latitude, longitude]);
  function confirmDelete(pack: OfflineMapPack) {
    Alert.alert('Offline-Karte löschen?', `${pack.name} wird von diesem Gerät entfernt.`, [
      { text: 'Abbrechen', style: 'cancel' },
      { text: 'Löschen', style: 'destructive', onPress: () => { void triggerHaptic('deleteConfirmed'); void deleteOfflineMap(pack); } },
    ]);
  }
  if (Platform.OS === 'web') return <PageShell eyebrow="Profil" title={title}>
    <PageCard><Text style={{ fontSize: 15, lineHeight: 23, color: buddy.body }}>Offline-Karten gibt es in den Apps für Android und iOS.</Text></PageCard>
  </PageShell>;
  return <PageShell eyebrow="Profil" title={title}
    subtitle="Lade die Karte vor deiner Wanderung. Ohne Internet erscheint sie automatisch in der Karte und bei deinen Touren. Mit Internet wählst du sie auf der Karte über das Ebenen-Symbol neben „Filter“.">
    <OfflineMapManager packs={packs} download={download} loading={!loaded} offline={offline} error={error} currentArea={currentArea}
      onDownload={target => { void startOfflineMapDownload(target); }} onDelete={confirmDelete} onCancel={cancelOfflineMapDownload}>
      <OfflineStampCard completed={completedDownload} offline={offline} />
    </OfflineMapManager>
  </PageShell>;
}
