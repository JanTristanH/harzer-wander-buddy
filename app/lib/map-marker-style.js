// Shared by the native PNG generator and the web DivIcon renderer.
const geometry = require('./map-marker-style.json');

function resolveMapMarkerLabelStyle(label) {
  // Keep the same size for one to four digits. Only wide letter codes need shrinking.
  const units = Array.from(label).reduce((sum, c) =>
    sum + (/[MW@%]/.test(c) ? 1 : /[A-Z]/.test(c) ? 0.75 : 0.56), 0);
  return { fontSize: Math.min(geometry.fontSize, (geometry.badgeWidth - 5) / (units || 1)) };
}

module.exports = { geometry, resolveMapMarkerLabelStyle };
