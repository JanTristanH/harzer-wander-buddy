import React, { useEffect, useRef, useState } from 'react';
import { Alert, Platform, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { OfflineMapManager } from '@/components/offline-map-manager';
import { PageCard, PageShell } from '@/components/page-shell';
import { BuddyColors } from '@/constants/theme';
import { OfflineMapView } from '@/components/maps/offline-map-view';
import { listOfflineMaps, removeOfflineMap, saveOfflineMap } from '@/lib/offline-map-storage';
import { boundsAround, type OfflineMapPack, type OfflineMapProgress, type OFFLINE_MAP_AREAS } from '@/lib/offline-maps';
import { useGuestMapDataQuery, useMapDataQuery } from '@/lib/queries';
import { useAuth } from '@/lib/auth';

export default function OfflineMapsScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ latitude?: string; longitude?: string }>();
  const { isAuthenticated } = useAuth();
  const authenticated = useMapDataQuery({ enabled: isAuthenticated });
  const guest = useGuestMapDataQuery({ enabled: !isAuthenticated });
  const stamps = (isAuthenticated ? authenticated : guest).data?.stamps ?? [];
  const [packs, setPacks] = useState<OfflineMapPack[]>([]);
  const [activePack, setActivePack] = useState<OfflineMapPack | null>(null);
  const [progress, setProgress] = useState<OfflineMapProgress | null>(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const controller = useRef<AbortController | null>(null);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    void listOfflineMaps().then(value => { if (mounted.current) setPacks(value); })
      .catch(() => { if (mounted.current) setError('Gespeicherte Karten konnten nicht gelesen werden.'); })
      .finally(() => { if (mounted.current) setLoading(false); });
    return () => { mounted.current = false; controller.current?.abort(); };
  }, []);
  async function download(area?: typeof OFFLINE_MAP_AREAS[number]) {
    if (controller.current) return;
    const nextController = new AbortController();
    controller.current = nextController;
    setBusy(true); setError(null); setProgress(null);
    try {
      const latitude = area?.latitude ?? Number(params.latitude);
      const longitude = area?.longitude ?? Number(params.longitude);
      const pack = await saveOfflineMap(area?.name ?? 'Mein Kartenausschnitt', boundsAround(latitude, longitude),
        nextController.signal, value => { if (mounted.current) setProgress(value); });
      if (mounted.current) setPacks(current => [pack, ...current]);
    } catch (cause) {
      if (mounted.current) setError(cause instanceof Error ? cause.message : 'Der Download ist fehlgeschlagen. Bitte erneut versuchen.');
    } finally {
      controller.current = null;
      if (mounted.current) { setBusy(false); setProgress(null); }
    }
  }
  function confirmDelete(pack: OfflineMapPack) {
    Alert.alert('Offline-Karte löschen?', `${pack.name} wird von diesem Gerät entfernt.`, [
      { text: 'Abbrechen', style: 'cancel' },
      { text: 'Löschen', style: 'destructive', onPress: () => { void removeOfflineMap(pack).then(() => {
        setPacks(current => current.filter(item => item.id !== pack.id));
      }).catch(() => setError('Die Karte konnte nicht gelöscht werden.')); } },
    ]);
  }
  const title = activePack?.name ?? 'Offline-Wanderkarten';
  if (Platform.OS === 'web') return <PageShell eyebrow="Profil" title={title}>
    <PageCard><Text style={{ fontSize: 15, lineHeight: 23, color: BuddyColors.body }}>Offline-Wanderkarten sind in den Android- und iOS-Apps verfügbar.</Text></PageCard>
  </PageShell>;
  if (activePack) return <PageShell eyebrow="Offline-Karte" onBack={() => setActivePack(null)} scroll={false} title={title}>
    <View style={{ flex: 1 }}>
      <OfflineMapView pack={activePack} stamps={stamps} onStampPress={id => router.push(`/stamps/${id}` as never)} />
    </View>
  </PageShell>;
  return <PageShell eyebrow="Profil" title={title}
    subtitle="Lade vor deiner Wanderung einen Ausschnitt von etwa 10 × 10 km herunter. Wege, Wälder und Ortsnamen bleiben dann ohne Netz verfügbar.">
    <OfflineMapManager packs={packs} progress={progress} busy={busy} loading={loading} error={error}
      currentAreaName={params.latitude && params.longitude ? 'Ausschnitt aus meiner Karte herunterladen' : undefined}
      onDownload={area => void download(area)} onOpen={setActivePack} onDelete={confirmDelete}
      onCancel={() => controller.current?.abort()} />
  </PageShell>;
}
