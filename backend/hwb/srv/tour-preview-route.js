const cds = require('@sap/cds');

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Tours are public, so their preview images are too. Clients request
// /tour-preview/<ID>.webp?v=<previewImageVersion>; a matching version is immutable
// and can be cached for a year, every other request revalidates quickly.
function registerTourPreviewRoute(app, { loadPreview = loadPreviewFromDb } = {}) {
  app.get('/tour-preview/:file', async (req, res, next) => {
    try {
      const match = /^(.+)\.webp$/.exec(req.params.file);
      if (!match || !UUID.test(match[1])) return res.sendStatus(404);
      const preview = await loadPreview(match[1].toLowerCase());
      if (!preview?.previewImage || !preview.previewImageVersion) return res.sendStatus(404);

      const etag = `"${preview.previewImageVersion}"`;
      res.setHeader('ETag', etag);
      res.setHeader('Cache-Control', req.query.v === preview.previewImageVersion
        ? 'public, max-age=31536000, immutable'
        : 'public, max-age=60, stale-while-revalidate=300');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      if (req.headers['if-none-match'] === etag) return res.sendStatus(304);
      res.type('image/webp').send(Buffer.from(preview.previewImage, 'base64'));
    } catch (error) {
      next(error);
    }
  });
}

function loadPreviewFromDb(id) {
  return cds.ql.SELECT.one.from('hwb.db.Tours')
    .columns('previewImage', 'previewImageVersion')
    .where({ ID: id });
}

module.exports = { registerTourPreviewRoute };
