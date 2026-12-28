import type { MapStyleElement } from 'react-native-maps';

/** The forest color, which covers most of the Harz. */
export const GOOGLE_NIGHT_MAP_BACKGROUND = '#263a3b';

/**
 * The night style that Google publishes for the Maps SDK (© Google, Apache-2.0, see
 * docs/licenses/Apache-2.0.txt):
 * https://developers.google.com/maps/documentation/android-sdk/styling
 *
 * The legacy Android renderer has no dark map of its own, but it applies such a style. It needs
 * neither a Map ID nor a cloud project and works on the standard map only.
 *
 * The last block is ours: Google's version is made for cities and hides paths, streams and
 * summits in the forest.
 */
export const GOOGLE_NIGHT_MAP_STYLE: MapStyleElement[] = [
  { featureType: 'all', elementType: 'geometry', stylers: [{ color: '#242f3e' }] },
  { featureType: 'all', elementType: 'labels.text.stroke', stylers: [{ lightness: -80 }] },
  { featureType: 'administrative', elementType: 'labels.text.fill', stylers: [{ color: '#746855' }] },
  { featureType: 'administrative.locality', elementType: 'labels.text.fill', stylers: [{ color: '#d59563' }] },
  { featureType: 'poi', elementType: 'labels.text.fill', stylers: [{ color: '#d59563' }] },
  { featureType: 'poi.park', elementType: 'geometry', stylers: [{ color: '#263c3f' }] },
  { featureType: 'poi.park', elementType: 'labels.text.fill', stylers: [{ color: '#6b9a76' }] },
  { featureType: 'road', elementType: 'geometry.fill', stylers: [{ color: '#2b3544' }] },
  { featureType: 'road', elementType: 'labels.text.fill', stylers: [{ color: '#9ca5b3' }] },
  { featureType: 'road.arterial', elementType: 'geometry.fill', stylers: [{ color: '#38414e' }] },
  { featureType: 'road.arterial', elementType: 'geometry.stroke', stylers: [{ color: '#212a37' }] },
  { featureType: 'road.highway', elementType: 'geometry.fill', stylers: [{ color: '#746855' }] },
  { featureType: 'road.highway', elementType: 'geometry.stroke', stylers: [{ color: '#1f2835' }] },
  { featureType: 'road.highway', elementType: 'labels.text.fill', stylers: [{ color: '#f3d19c' }] },
  { featureType: 'road.local', elementType: 'geometry.fill', stylers: [{ color: '#38414e' }] },
  { featureType: 'road.local', elementType: 'geometry.stroke', stylers: [{ color: '#212a37' }] },
  { featureType: 'transit', elementType: 'geometry', stylers: [{ color: '#2f3948' }] },
  { featureType: 'transit.station', elementType: 'labels.text.fill', stylers: [{ color: '#d59563' }] },
  { featureType: 'water', elementType: 'geometry', stylers: [{ color: '#17263c' }] },
  { featureType: 'water', elementType: 'labels.text.fill', stylers: [{ color: '#515c6d' }] },
  { featureType: 'water', elementType: 'labels.text.stroke', stylers: [{ lightness: -20 }] },

  { featureType: 'administrative', elementType: 'labels.text.fill', stylers: [{ color: '#b3a68f' }] },
  { featureType: 'administrative.locality', elementType: 'labels.text.fill', stylers: [{ color: '#e0ac80' }] },
  { featureType: 'landscape.natural', elementType: 'geometry', stylers: [{ color: GOOGLE_NIGHT_MAP_BACKGROUND }] },
  { featureType: 'landscape.natural', elementType: 'labels.text.fill', stylers: [{ color: '#9ccbaa' }] },
  { featureType: 'poi.park', elementType: 'labels.text.fill', stylers: [{ color: '#9ccbaa' }] },
  { featureType: 'road.arterial', elementType: 'geometry.fill', stylers: [{ color: '#6b7688' }] },
  { featureType: 'road.local', elementType: 'geometry.fill', stylers: [{ color: '#9aa3b2' }] },
  { featureType: 'transit.line', elementType: 'geometry', stylers: [{ color: '#5b6577' }] },
  { featureType: 'water', elementType: 'geometry', stylers: [{ color: '#2f5a80' }] },
  { featureType: 'water', elementType: 'labels.text.fill', stylers: [{ color: '#9dc0e2' }] },
];

/** react-native-maps ignores a removed style; only an empty one brings the light map back. */
export const GOOGLE_DEFAULT_MAP_STYLE: MapStyleElement[] = [];
