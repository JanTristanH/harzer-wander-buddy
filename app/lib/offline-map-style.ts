import type { LayerSpecification, StyleSpecification } from '@maplibre/maplibre-react-native';
import type { ColorScheme } from '@/constants/theme';
import { packArea, packMaxZoom, packMinZoom, type OfflineMapPack } from './offline-maps';

export const OFFLINE_MAP_ATTRIBUTION = '© OpenStreetMap · OpenMapTiles · OpenFreeMap';
export const OFFLINE_MAP_COLORS = {
  light: {
    /** Shown where no map is saved. */
    empty: '#dcdcd4', area: '#f4f1e8', landcover: '#d9e6ca', park: '#cce0bc', water: '#9dcbdc', stream: '#7fb5d1',
    building: '#d0c9bf', road: '#c5b79b', path: '#9b5636', peak: '#665044', place: '#293c29', halo: '#faf9f4',
  },
  dark: {
    empty: '#0f1310', area: '#1f2621', landcover: '#26352a', park: '#294030', water: '#1f4254', stream: '#3f7590',
    building: '#3a423b', road: '#77705c', path: '#d29a6e', peak: '#dcc3ae', place: '#e3e9de', halo: '#141914',
  },
} as const;

/** All resources are local; the offline renderer has no HTTP source or fallback. */
export function offlineMapStyle(packs: OfflineMapPack[], directoryUri: (pack: OfflineMapPack) => string, scheme: ColorScheme = 'light'): StyleSpecification {
  const colors = OFFLINE_MAP_COLORS[scheme];
  const base = (pack: OfflineMapPack) => directoryUri(pack).replace(/\/$/, '');
  // Later packs cover earlier ones: newest above older, the whole Harz above single areas.
  const ordered = [...packs].sort((a, b) =>
    Number(a.area === 'harz') - Number(b.area === 'harz') || a.createdAt.localeCompare(b.createdAt));
  const sources: StyleSpecification['sources'] = {};
  const areas: LayerSpecification[] = [];
  const labels: LayerSpecification[] = [];
  for (const pack of ordered) {
    const source = pack.id;
    const id = (name: string) => `${pack.id}:${name}`;
    const minzoom = packMinZoom(pack), maxzoom = packMaxZoom(pack);
    sources[source] = { type: 'vector', tiles: [`${base(pack)}/{z}/{x}/{y}.pbf`], minzoom, maxzoom,
      bounds: pack.bounds, attribution: OFFLINE_MAP_ATTRIBUTION };
    // The saved area grows with every coarser zoom level, so each level has its own outline.
    for (let z = minzoom; z <= maxzoom; z++) {
      sources[id(`area-${z}`)] = { type: 'geojson', data: { type: 'Feature', properties: {}, geometry: packArea(pack, z) } };
      areas.push({ id: id(`area-${z}`), type: 'fill', source: id(`area-${z}`),
        ...(z > minzoom && { minzoom: z }), ...(z < maxzoom && { maxzoom: z + 1 }),
        paint: { 'fill-color': colors.area, 'fill-antialias': false } });
    }
    areas.push(
      { id: id('landcover'), type: 'fill', source, 'source-layer': 'landcover',
        paint: { 'fill-color': colors.landcover, 'fill-opacity': 0.8 } },
      { id: id('parks'), type: 'fill', source, 'source-layer': 'park',
        paint: { 'fill-color': colors.park, 'fill-opacity': 0.5 } },
      { id: id('water'), type: 'fill', source, 'source-layer': 'water', paint: { 'fill-color': colors.water } },
      { id: id('streams'), type: 'line', source, 'source-layer': 'waterway', paint: { 'line-color': colors.stream, 'line-width': 1.5 } },
      { id: id('buildings'), type: 'fill', source, 'source-layer': 'building', minzoom: 13,
        paint: { 'fill-color': colors.building } },
      { id: id('roads'), type: 'line', source, 'source-layer': 'transportation',
        filter: ['!in', 'class', 'path', 'track', 'rail'],
        paint: { 'line-color': colors.road, 'line-width': ['interpolate', ['linear'], ['zoom'], 10, 0.7, 16, 5] } },
      { id: id('walking-paths'), type: 'line', source, 'source-layer': 'transportation',
        filter: ['in', 'class', 'path', 'track'],
        paint: { 'line-color': colors.path, 'line-width': ['interpolate', ['linear'], ['zoom'], 10, 0.6, 16, 2.5], 'line-dasharray': [2, 1] } },
    );
    labels.push(
      { id: id('peaks'), type: 'symbol', source, 'source-layer': 'mountain_peak', minzoom: 11,
        layout: { 'text-field': ['case', ['has', 'ele'],
          ['concat', ['get', 'name'], ' ', ['to-string', ['get', 'ele']], ' m'], ['get', 'name']],
          'text-font': ['Noto Sans Regular'], 'text-size': 11 },
        paint: { 'text-color': colors.peak, 'text-halo-color': colors.halo, 'text-halo-width': 1 } },
      { id: id('place-names'), type: 'symbol', source, 'source-layer': 'place',
        layout: { 'text-field': ['coalesce', ['get', 'name:latin'], ['get', 'name']],
          'text-font': ['Noto Sans Regular'], 'text-size': 13 },
        paint: { 'text-color': colors.place, 'text-halo-color': colors.halo, 'text-halo-width': 1.5 } },
    );
  }
  return {
    version: 8,
    glyphs: `${base(ordered[ordered.length - 1])}/fonts/{fontstack}/{range}.pbf`,
    sources,
    layers: [{ id: 'background', type: 'background', paint: { 'background-color': colors.empty } }, ...areas, ...labels],
  };
}

