// Shared by the native PNG generator and the web DivIcon renderer.
const geometry = require('./map-marker-style.json');

function resolveMapMarkerLabelStyle(label) {
  // Keep the same size for one to four digits. Only wide letter codes need shrinking.
  const units = Array.from(label).reduce((sum, c) =>
    sum + (/[MW@%]/.test(c) ? 1 : /[A-Z]/.test(c) ? 0.75 : 0.56), 0);
  const fontSize = Math.min(geometry.fontSize, (geometry.badgeWidth - 6) / (units || 1));
  const badgeWidth = Math.max(geometry.badgeHeight, Math.min(geometry.badgeWidth, Math.ceil(units * fontSize + 9)));
  return { fontSize, badgeWidth };
}

function markerHeight(width) {
  return Math.round(width * geometry.outputHeight / geometry.outputWidth);
}

module.exports = { geometry, markerHeight, resolveMapMarkerLabelStyle };
