import type { StyleSpecification } from 'maplibre-gl';

export const WEB_MAP_STYLES = {
  raster: { label: 'Schnell (Raster)', description: 'Lädt auch auf älteren Geräten zügig', url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png' },
  standard: { label: 'Standard', description: 'Straßen, Orte und Wege in Farbe', url: 'https://tiles.openfreemap.org/styles/liberty' },
  light: { label: 'Hell', description: 'Zurückhaltende Farben, Kartenpunkte fallen stärker auf', url: 'https://tiles.openfreemap.org/styles/positron' },
  walking: { label: 'Wandern reduziert', description: 'Wege und Orte ohne Gebäude und Geschäfte', url: 'https://tiles.openfreemap.org/styles/liberty' },
} as const;

export type WebMapStyleId = keyof typeof WEB_MAP_STYLES;

export function defaultWebMapStyle(): WebMapStyleId {
  if (typeof window !== 'undefined' && (
    window.matchMedia?.('(pointer: coarse)')?.matches ||
    (window.innerWidth > 0 && window.innerWidth <= 768)
  )) return 'raster';
  return 'standard';
}

export function reduceWalkingStyle(style: StyleSpecification): StyleSpecification {
  return {
    ...style,
    layers: style.layers.filter((layer) => {
      const sourceLayer = 'source-layer' in layer ? layer['source-layer'] : undefined;
      // Retain paths, tracks, terrain, water and place/road labels for orientation.
      if (['building', 'poi', 'aeroway', 'aerodrome_label'].includes(sourceLayer ?? '')) return false;
      if (layer.id.endsWith('_hatching') || layer.id.startsWith('road_one_way_arrow')) return false;
      return !layer.id.endsWith('_casing') || layer.id.includes('path_pedestrian');
    }),
  };
}
