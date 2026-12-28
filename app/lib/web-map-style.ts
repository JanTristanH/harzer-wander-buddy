import type { StyleSpecification } from 'maplibre-gl';

import type { ColorScheme } from '@/constants/theme';

export const WEB_MAP_STYLES = {
  raster: { label: 'Schnell (Raster)', description: 'Lädt auch auf älteren Geräten zügig', url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png' },
  standard: { label: 'Standard', description: 'Straßen, Orte und Wege in Farbe', url: 'https://tiles.openfreemap.org/styles/liberty' },
  light: { label: 'Hell', description: 'Zurückhaltende Farben, Kartenpunkte fallen stärker auf', url: 'https://tiles.openfreemap.org/styles/positron' },
  walking: { label: 'Wandern reduziert', description: 'Wege und Orte ohne Gebäude und Geschäfte', url: 'https://tiles.openfreemap.org/styles/liberty' },
} as const;

export type WebMapStyleId = keyof typeof WEB_MAP_STYLES;

/** OpenFreeMap also offers „dark“, but that one is nearly black. */
const DARK_STYLE_URL = 'https://tiles.openfreemap.org/styles/fiord';

/** „Hell“ stays light by name; the raster map has no dark tiles and is recolored with CSS. */
export function vectorStyleUrl(style: Exclude<WebMapStyleId, 'raster'>, scheme: ColorScheme) {
  return scheme === 'dark' && style !== 'light' ? DARK_STYLE_URL : WEB_MAP_STYLES[style].url;
}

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

/** Ground color of „Fiord“, shown until the first tiles arrive. */
export const DARK_WEB_MAP_BACKGROUND = '#45516e';
const PATH_COLOR = '#e0ac80';
const LABEL_COLOR = '#e6ebf5';

/**
 * „Fiord“ draws forest paths and small places almost in the color of the ground. Hikers need both.
 * Layers that a later version renames simply keep the provider's color.
 */
export function readableDarkStyle(style: StyleSpecification): StyleSpecification {
  return {
    ...style,
    layers: style.layers.map((layer) => {
      if (layer.type === 'line' && layer.id === 'highway_path') {
        return { ...layer, paint: { ...layer.paint, 'line-color': PATH_COLOR,
          'line-width': ['interpolate', ['exponential', 1.2], ['zoom'], 12, 1, 20, 6] } };
      }
      if (layer.type === 'symbol' && ['place', 'transportation_name', 'water_name'].includes(layer['source-layer'] ?? '')) {
        // The style names a town icon that OpenFreeMap does not serve.
        return { ...layer, layout: { ...layer.layout, 'icon-image': '' }, paint: { ...layer.paint, 'text-color': LABEL_COLOR, 'text-opacity': 1 } };
      }
      return layer;
    }),
  };
}
