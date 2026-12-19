import Feather from '@expo/vector-icons/Feather';
import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { PageButton, PageCard } from '@/components/page-shell';
import { MotionButton } from '@/components/ui/motion';
import { BuddyColors } from '@/constants/theme';
import { OFFLINE_MAP_AREAS, type OfflineMapPack, type OfflineMapProgress } from '@/lib/offline-maps';

export function OfflineMapManager({ packs, progress, busy, loading, error, currentAreaName, onDownload,
  onOpen, onDelete, onCancel }: {
  packs: OfflineMapPack[]; progress: OfflineMapProgress | null; busy: boolean; loading: boolean; error: string | null;
  currentAreaName?: string; onDownload: (area?: typeof OFFLINE_MAP_AREAS[number]) => void;
  onOpen: (pack: OfflineMapPack) => void; onDelete: (pack: OfflineMapPack) => void; onCancel: () => void;
}) {
  return <View style={styles.content}>
    <Text style={styles.note}>Kartendetails bis Zoom 14, vergrößerbar bis Zoom 18. Ohne Höhenlinien oder automatische Navigation. Pro Download höchstens 50 MB.</Text>
    {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
    {busy ? <PageCard>
      <Text style={styles.heading}>Karte wird heruntergeladen …</Text>
      <Text style={styles.body}>{progress ? `${Math.floor(progress.completed / progress.total * 100)} % · ${(progress.bytes / 1_000_000).toFixed(1)} MB` : 'Download wird vorbereitet …'}</Text>
      <PageButton label="Abbrechen" onPress={onCancel} variant="secondary" />
    </PageCard> : null}
    <Text accessibilityRole="header" style={styles.heading}>Gespeicherte Karten</Text>
    {loading ? <Text style={styles.body}>Karten werden geladen …</Text> : !packs.length ? <Text style={styles.body}>Noch keine Karte gespeichert.</Text> : null}
    {packs.map((pack, index) => <PageCard key={pack.id}>
      <Text style={styles.heading}>{pack.name}</Text>
      <Text style={styles.body}>{(pack.bytes / 1_000_000).toFixed(1)} MB · Ohne Netz verfügbar</Text>
      <Text style={styles.note}>Stand: {new Date(pack.createdAt).toLocaleDateString('de-DE')}</Text>
      <View style={styles.row}>
        <PageButton accessibilityLabel={`${pack.name} öffnen`} disabled={busy} icon="map" label="Karte öffnen" onPress={() => onOpen(pack)} style={styles.rowButton} variant={index === 0 && !currentAreaName ? 'primary' : 'secondary'} />
        <PageButton accessibilityLabel={`${pack.name} löschen`} disabled={busy} icon="trash-2" label="Löschen" onPress={() => onDelete(pack)} style={styles.rowButton} variant="secondary" />
      </View>
    </PageCard>)}
    <Text accessibilityRole="header" style={styles.heading}>Neuen Ausschnitt laden</Text>
    {currentAreaName ? <PageButton disabled={busy || loading} icon="download" label={currentAreaName} onPress={() => onDownload()} /> : null}
    {OFFLINE_MAP_AREAS.map(area => <MotionButton key={area.name} accessibilityRole="button" disabled={busy || loading}
      onPress={() => onDownload(area)} style={[styles.area, (busy || loading) && styles.disabled]}>
      <Feather color={BuddyColors.icon} name="download" size={18} />
      <Text style={styles.areaLabel}>{area.name} herunterladen</Text>
    </MotionButton>)}
    <Text style={styles.note}>© OpenStreetMap-Mitwirkende · OpenMapTiles · OpenFreeMap. Stempel werden aus den in der App verfügbaren Daten eingeblendet. Kartenpakete bleiben auf diesem Gerät; zum Aktualisieren erneut herunterladen.</Text>
  </View>;
}
const styles = StyleSheet.create({
  content: { gap: 16 },
  heading: { fontSize: 17, lineHeight: 22, fontWeight: '700', color: BuddyColors.titleText },
  body: { fontSize: 14, lineHeight: 21, color: BuddyColors.body },
  note: { fontSize: 13, lineHeight: 20, color: BuddyColors.hint },
  error: { color: BuddyColors.error, fontSize: 14, lineHeight: 21 },
  row: { flexDirection: 'row', gap: 12 },
  rowButton: { flex: 1 },
  area: { minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 18, borderRadius: 18, backgroundColor: BuddyColors.tile, borderWidth: 2, borderColor: BuddyColors.border },
  areaLabel: { color: BuddyColors.icon, fontWeight: '600', fontSize: 14, flexShrink: 1 },
  disabled: { opacity: 0.48 },
});
