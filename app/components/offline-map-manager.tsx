import Feather from '@expo/vector-icons/Feather';
import React from 'react';
import { Text, View } from 'react-native';
import { PageButton, PageCard } from '@/components/page-shell';
import { MotionButton } from '@/components/ui/motion';
import { themedStyles, useTheme } from '@/hooks/use-theme';
import { boundsAround, HARZ_TARGET, OFFLINE_MAP_AREAS, OFFLINE_MAP_MAX_ZOOM, offlineMapKey, packMaxZoom,
  type OfflineMapPack, type OfflineMapProgress, type OfflineMapTarget } from '@/lib/offline-maps';

const AREA_TARGETS: OfflineMapTarget[] = OFFLINE_MAP_AREAS.map(({ name, latitude, longitude }) => ({ name, bounds: boundsAround(latitude, longitude) }));
const megabytes = (bytes: number) => (bytes / 1_000_000).toFixed(1).replace('.', ',');

export function OfflineMapManager({ children, packs, download, loading, offline, error, currentArea, onDownload, onDelete, onCancel }: {
  children?: React.ReactNode; packs: OfflineMapPack[]; download: { name: string; progress: OfflineMapProgress | null } | null;
  loading: boolean; offline: boolean; error: string | null; currentArea?: OfflineMapTarget;
  onDownload: (target: OfflineMapTarget) => void; onDelete: (pack: OfflineMapPack) => void; onCancel: () => void;
}) {
  const styles = useStyles();
  const { buddy } = useTheme();
  const blocked = !!download || loading || offline;
  const progress = download?.progress;
  const saved = new Set(packs.map(offlineMapKey));
  const hasHarz = saved.has(offlineMapKey(HARZ_TARGET));
  const areas = [...(currentArea ? [currentArea] : []), ...AREA_TARGETS].filter(area => !saved.has(offlineMapKey(area)));
  return <View style={styles.content}>
    {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
    {offline && !error ? <Text style={styles.body}>Zum Herunterladen brauchst du eine Internetverbindung.</Text> : null}
    {download ? <PageCard>
      <Text style={styles.heading}>{download.name} wird heruntergeladen …</Text>
      <Text style={styles.body}>{progress ? `${Math.floor(progress.completed / progress.total * 100)} % · ${megabytes(progress.bytes)} MB` : 'Download wird vorbereitet …'}</Text>
      <Text style={styles.note}>Lass die App geöffnet. Bricht die Verbindung ab, geht es beim nächsten Versuch dort weiter.</Text>
      <PageButton label="Abbrechen" onPress={onCancel} variant="secondary" />
    </PageCard> : null}
    {!hasHarz && !loading ? <PageCard>
      <Text accessibilityRole="header" style={styles.heading}>Gesamter Harz</Text>
      <Text style={styles.body}>Alle Stempelstellen und Parkplätze mit den Wegen dazwischen. Etwa 35 MB Download und 50 MB Speicherplatz.</Text>
      <PageButton disabled={blocked} icon="download" label="Harz herunterladen" onPress={() => onDownload(HARZ_TARGET)} />
    </PageCard> : null}
    {children}
    <Text accessibilityRole="header" style={styles.heading}>Gespeicherte Karten</Text>
    {loading ? <Text style={styles.body}>Karten werden geladen …</Text> : !packs.length ? <Text style={styles.body}>Noch keine Karte gespeichert.</Text> : null}
    {packs.map(pack => <PageCard key={pack.id}>
      <Text style={styles.heading}>{pack.name}</Text>
      <Text style={styles.body}>{megabytes(pack.bytes)} MB · Stand {new Date(pack.createdAt).toLocaleDateString('de-DE')}</Text>
      {packMaxZoom(pack) < OFFLINE_MAP_MAX_ZOOM ? <Text style={styles.note}>Mit weniger Details gespeichert, damit die Karte in die Downloadgrenze passt.</Text> : null}
      <View style={styles.row}>
        <PageButton accessibilityLabel={`${pack.name} aktualisieren`} disabled={blocked} icon="refresh-cw" label="Aktualisieren"
          onPress={() => onDownload({ name: pack.name, bounds: pack.bounds, area: pack.area })} style={styles.rowButton} variant="secondary" />
        <PageButton accessibilityLabel={`${pack.name} löschen`} disabled={!!download} icon="trash-2" label="Löschen" onPress={() => onDelete(pack)} style={styles.rowButton} variant="secondary" />
      </View>
    </PageCard>)}
    {areas.length && !hasHarz ? <Text accessibilityRole="header" style={styles.heading}>Nur einen Bereich laden</Text> : null}
    {hasHarz ? null : areas.map(area => <MotionButton key={offlineMapKey(area)} accessibilityRole="button" disabled={blocked}
      onPress={() => onDownload(area)} style={[styles.area, blocked && styles.disabled]}>
      <Feather color={buddy.icon} name="download" size={18} />
      <Text style={styles.areaLabel}>{area.name} herunterladen</Text>
    </MotionButton>)}
    <Text style={styles.note}>Ein Bereich ist etwa 10 × 10 km groß. Die Karten zeigen Wege, Wälder, Gewässer, Orte und Gipfel, aber keine Höhenlinien. Sie bleiben auf diesem Gerät.</Text>
    <Text style={styles.note}>© OpenStreetMap-Mitwirkende · OpenMapTiles · OpenFreeMap</Text>
  </View>;
}
const useStyles = themedStyles(({ buddy }) => ({
  content: { gap: 16 },
  heading: { fontSize: 17, lineHeight: 22, fontWeight: '700', color: buddy.titleText },
  body: { fontSize: 14, lineHeight: 21, color: buddy.body },
  note: { fontSize: 13, lineHeight: 20, color: buddy.hint },
  error: { color: buddy.error, fontSize: 14, lineHeight: 21 },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  rowButton: { flexGrow: 1 },
  area: { minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 18, borderRadius: 18, backgroundColor: buddy.tile, borderWidth: 2, borderColor: buddy.border },
  areaLabel: { color: buddy.icon, fontWeight: '600', fontSize: 14, flexShrink: 1 },
  disabled: { opacity: 0.48 },
}));
