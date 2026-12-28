import React, { useEffect, useMemo, useState } from 'react';
import { Alert, Text } from 'react-native';
import { PageButton, PageCard } from '@/components/page-shell';
import { themedStyles } from '@/hooks/use-theme';
import { useAuth } from '@/lib/auth';
import { triggerHaptic } from '@/lib/haptics-preferences';
import { useGuestFilteredStampsOverviewQuery, useFilteredStampsOverviewQuery } from '@/lib/queries';
import { cancelImages, deleteImages, previewKey, previewUrls, saveImages, shouldOfferImages, useOfflineStampImages } from '@/lib/offline-stamp-images';

const mb = (bytes: number) => (bytes / 1e6).toFixed(2).replace('.', ',') + ' MB';

export function OfflineStampCard({ completed, offline }: { completed: boolean; offline: boolean }) {
  const { isAuthenticated } = useAuth();
  const user = useFilteredStampsOverviewQuery('validToday', { enabled: isAuthenticated });
  const guest = useGuestFilteredStampsOverviewQuery('validToday', { enabled: !isAuthenticated });
  const catalog = isAuthenticated ? user : guest;
  const stamps = catalog.data?.stamps;
  const urls = useMemo(() => previewUrls(stamps ?? []), [stamps]);
  return <StampDownload completed={completed} offline={offline} urls={urls} fetching={catalog.isFetching}
    retry={() => { void catalog.refetch(); }} />;
}

export function StampDownload({ completed, offline, urls, fetching, retry }: {
  completed: boolean; offline: boolean; urls: string[]; fetching: boolean; retry: () => void;
}) {
  const styles = useStyles();
  const { files, progress, error, auto } = useOfflineStampImages();
  const [offer, setOffer] = useState(false);
  const bytes = [...files.values()].reduce((sum, file) => sum + file.bytes, 0);
  const keys = useMemo(() => urls.map(previewKey), [urls]);
  const saved = keys.filter(key => files.has(key)).length;
  const complete = saved === urls.length && saved > 0;
  useEffect(() => {
    if (completed && urls.length) void shouldOfferImages().then(show => { if (show) setOffer(true); }).catch(() => {});
  }, [completed, urls.length]);
  function confirmDelete() {
    Alert.alert('Stempelbilder löschen?', 'Die Offline-Karten bleiben gespeichert. Die App lädt danach keine Stempelbilder mehr automatisch.', [
      { text: 'Abbrechen', style: 'cancel' },
      { text: 'Löschen', style: 'destructive', onPress: () => { void triggerHaptic('deleteConfirmed'); void deleteImages(); } },
    ]);
  }
  return <PageCard>
    <Text accessibilityRole="header" style={styles.heading}>{offer ? 'Auch Stempelbilder mitnehmen?' : 'Stempelbilder'}</Text>
    <Text style={styles.body}>Titelbilder aus dem ganzen Harz für Liste und Details. Die Vorschauen bleiben auf diesem Gerät.</Text>
    {auto === null ? null : <Text style={styles.body}>{auto
      ? 'Die Bilder der Stempelstellen 1 bis 222 lädt die App im WLAN von selbst. Über mobile Daten und für Sonderstempel startest du den Download hier.'
      : 'Automatisches Laden ist aus, weil du die Bilder gelöscht hast. Ein Download schaltet es wieder ein.'}</Text>}
    {urls.length ? <Text style={styles.body}>{saved} von {urls.length} gespeichert · {mb(bytes)} belegt</Text>
      : <Text style={styles.body}>{mb(bytes)} belegt · {fetching ? 'Stempelstellen werden geladen …' : 'Kein Katalog verfügbar.'}</Text>}
    {progress ? <>
      <Text accessibilityLiveRegion="polite" style={styles.body}>{progress.done} von {progress.total} bearbeitet · App geöffnet lassen</Text>
      <PageButton variant="secondary" label="Abbrechen" onPress={cancelImages} />
    </> : <>
      {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
      {urls.length ? <>
        <Text style={styles.note}>{complete ? 'Bei Änderungen bis zu ca. ' : 'Noch ca. '}{mb((complete ? urls.length : urls.length - saved) * 12300)} Download</Text>
        <PageButton variant="secondary" icon="download" disabled={offline || fetching}
          label={error ? 'Erneut versuchen' : complete ? 'Bilder aktualisieren' : saved ? 'Fehlende Bilder laden' : 'Bilder herunterladen'}
          onPress={() => { setOffer(false); void saveImages(urls, complete); }} />
        {saved && !complete ? <>
          <Text style={styles.note}>Alle Bilder prüfen · bei Änderungen ca. {mb(urls.length * 12300)} Download</Text>
          <PageButton variant="secondary" disabled={offline || fetching}
            label="Alle Bilder aktualisieren" onPress={() => { void saveImages(urls, true); }} />
        </> : null}
      </> : <PageButton variant="secondary" disabled={offline || fetching} label="Katalog erneut laden" onPress={retry} />}
      {offer ? <PageButton variant="secondary" label="Nein, danke" onPress={() => setOffer(false)} /> : null}
      {files.size ? <PageButton variant="secondary" icon="trash-2" label="Bilder löschen" onPress={confirmDelete} /> : null}
    </>}
  </PageCard>;
}
const useStyles = themedStyles(({ buddy }) => ({
  heading: { fontSize: 17, lineHeight: 22, fontWeight: '700', color: buddy.titleText },
  body: { fontSize: 14, lineHeight: 21, color: buddy.body },
  note: { fontSize: 13, lineHeight: 20, color: buddy.hint },
  error: { fontSize: 14, color: buddy.error },
}));
