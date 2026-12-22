import '@maplibre/maplibre-gl-leaflet';
import { setWorkerUrl } from 'maplibre-gl';

declare const require: { unstable_resolveWorker(path: string): string };

// maplibre-gl 6 looks for its worker next to its own module, which does not
// exist in a Metro bundle. Metro emits classic scripts; MapLibre recognises
// those by the `.cjs` suffix, which as a fragment is never sent to the server.
setWorkerUrl(`${require.unstable_resolveWorker('./web-maplibre-worker')}#.cjs`);
