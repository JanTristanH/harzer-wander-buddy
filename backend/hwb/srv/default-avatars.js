// The bundled default avatars (bear, fox, lynx) are published without a review.
//
// Each one is a single shared attachment with a fixed ID. Its bytes always come from the
// server's own files, so a client can only choose one of these images, never supply one.
const fs = require('node:fs');
const path = require('node:path');
const cds = require('@sap/cds');
const sharp = require('sharp');
const { PROFILE } = require('./image-processing');

const FILES = 'hwb.db.Attachments_local';
// Not a user: nobody can change the shared images, and deleting an account keeps them.
const OWNER = 'hwb-default-avatars';
const CREATED_AT = '2026-12-21T00:00:00.000Z';
// The app uses the same IDs (app/lib/default-avatars.ts).
const AVATARS = {
  bear: 'b0a7a5e0-5b1d-4c1e-9d3a-000000000001',
  fox: 'b0a7a5e0-5b1d-4c1e-9d3a-000000000002',
  lynx: 'b0a7a5e0-5b1d-4c1e-9d3a-000000000003',
};
const IDS = new Set(Object.values(AVATARS));
const isDefaultAvatar = id => IDS.has(id);
const original = name => fs.readFileSync(path.join(__dirname, '../catalogue/avatars', `${name}.webp`));

/** Creates the shared attachment on first use; replaces a row somebody else put at its ID. */
async function ensureDefaultAvatar(tx, id) {
  const { SELECT, UPSERT } = cds.ql;
  const row = await tx.run(SELECT.one.from(FILES).columns('createdBy').where({ ID: id }));
  if (row?.createdBy === OWNER) return;
  const name = Object.keys(AVATARS).find(key => AVATARS[key] === id);
  await tx.run(UPSERT.into(FILES).entries({ ID: id, createdBy: OWNER, modifiedBy: OWNER, createdAt: CREATED_AT,
    modifiedAt: CREATED_AT, submittedAt: CREATED_AT, filename: `${name}.webp`, mimeType: 'image/webp',
    compressionProfile: PROFILE, content: original(name) }));
}

const thumbnail = bytes => sharp(bytes, { limitInputPixels: 40_000_000 }).flatten({ background: '#fff' })
  .toColourspace('srgb').resize(32, 32, { fit: 'fill' }).raw().toBuffer();
// Mean difference per channel (0-255). Re-encoded originals stay below 4, two different
// avatars are above 30.
const MAX_DIFFERENCE = 8;

/**
 * Older apps re-encode the bundled avatar on the device and upload it as `avatar-<name>`, so
 * its hash differs. Returns the ID of the shared original the upload shows, or null. The
 * uploaded bytes are never published: name and similarity only select the server's image.
 */
async function matchDefaultAvatar(filename, bytes) {
  const name = /^avatar-(bear|fox|lynx)\.\w+$/.exec(filename ?? '')?.[1];
  if (!name) return null;
  try {
    const [expected, actual] = await Promise.all([thumbnail(original(name)), thumbnail(bytes)]);
    if (expected.length !== actual.length) return null;
    const difference = expected.reduce((sum, value, i) => sum + Math.abs(value - actual[i]), 0) / expected.length;
    return difference <= MAX_DIFFERENCE ? AVATARS[name] : null;
  } catch {
    return null; // Unreadable image: it waits for the review like any other upload.
  }
}

module.exports = { AVATARS, isDefaultAvatar, ensureDefaultAvatar, matchDefaultAvatar };
