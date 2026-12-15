const cds = require('@sap/cds');
const { randomUUID } = require('node:crypto');

const entity = 'hwb.db.AppAnnouncements';
const slot = 'active';
const versionPattern = /^(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})$/;

function isStoreUrl(value, platform) {
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password || url.port) return false;
    return platform === 'android'
      ? url.hostname === 'play.google.com' && url.pathname === '/store/apps/details'
        && url.searchParams.get('id') === 'de.nordpfadsolutions.harzerwanderbuddy'
      : url.hostname === 'apps.apple.com'
        && /^\/(?:[a-z]{2}\/)?app\/(?:[^/]+\/)?id\d+\/?$/.test(url.pathname);
  } catch {
    return false;
  }
}

module.exports = service => {
  service.on('publishAppAnnouncement', async req => {
    const { mode, platform, targetVersion } = req.data;
    const title = req.data.title?.trim();
    const message = req.data.message?.trim();
    const storeUrl = req.data.storeUrl?.trim();
    if (!title || title.length > 80 || !message || message.length > 500) {
      return req.reject(400, 'Titel (1–80 Zeichen) und Nachricht (1–500 Zeichen) sind erforderlich.');
    }

    if (!['info', 'recommended', 'required'].includes(mode)) {
      return req.reject(400, 'Ungültige Meldungsart.');
    }

    const announcement = { slot, revision: randomUUID(), title, message, mode,
      platform: null, targetVersion: null, storeUrl: null };
    if (mode !== 'info') {
      if (!['ios', 'android', 'both'].includes(platform) || !versionPattern.test(targetVersion || '')) {
        return req.reject(400, 'Wähle eine Plattform und gib eine Version im Format 1.2.3 ein.');
      }
      if (!storeUrl || storeUrl.length > 300 || !isStoreUrl(storeUrl, platform)) {
        return req.reject(400, 'Gib den HTTPS-Link zur App im passenden Store ein.');
      }
      Object.assign(announcement, { platform, targetVersion, storeUrl });
    }

    await cds.db.run(cds.ql.UPSERT.into(entity).entries(announcement));
    return announcement.revision;
  });

  service.on('withdrawAppAnnouncement', async req => {
    const deleted = await cds.db.run(cds.ql.DELETE.from(entity).where({ slot, revision: req.data.revision }));
    if (!deleted) req.reject(409, 'Die aktive Meldung hat sich geändert. Lade die Ansicht erneut.');
  });
};
