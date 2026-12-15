const cds = require('@sap/cds');

const { parseVersionRange } = require('./version-range');

const { INSERT, UPDATE, DELETE } = cds.ql;

const entity = 'hwb.db.AppUpdatePrompts';
const platforms = ['all', 'ios', 'android'];
const modes = ['optional', 'required'];

function isHttpsUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password && !!url.hostname;
  } catch {
    return false;
  }
}

function text(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function validate(data) {
  const prompt = {
    title: text(data.title),
    message: text(data.message),
    imageUrl: text(data.imageUrl) || null,
    actionUrl: text(data.actionUrl),
    actionLabel: text(data.actionLabel) || null,
    platform: data.platform,
    versionRange: text(data.versionRange) || null,
    mode: data.mode,
    active: data.active !== false,
  };
  if (!prompt.title || prompt.title.length > 80) return 'Der Titel muss 1–80 Zeichen lang sein.';
  if (!prompt.message || prompt.message.length > 1000) return 'Die Nachricht muss 1–1000 Zeichen lang sein.';
  if (!modes.includes(prompt.mode)) return 'Wähle „Optional“ oder „Erzwungen“.';
  if (!platforms.includes(prompt.platform)) return 'Wähle eine Plattform.';
  if (prompt.actionUrl.length > 500 || !isHttpsUrl(prompt.actionUrl)) {
    return 'Gib einen HTTPS-Link für den Update-Button ein.';
  }
  if (prompt.imageUrl && (prompt.imageUrl.length > 500 || !isHttpsUrl(prompt.imageUrl))) {
    return 'Das Bild muss per HTTPS-Link erreichbar sein.';
  }
  if (prompt.actionLabel && prompt.actionLabel.length > 40) return 'Die Button-Beschriftung darf höchstens 40 Zeichen haben.';
  if (parseVersionRange(prompt.versionRange) === null) {
    return 'Der Versionsbereich ist ungültig. Beispiele: 1.8.0, <1.10.0, 1.2.0 - 1.4.5, >=1.2 <1.5 || 2.x';
  }
  return prompt;
}

module.exports = service => {
  service.on('saveAppUpdatePrompt', async req => {
    const prompt = validate(req.data);
    if (typeof prompt === 'string') return req.reject(400, prompt);

    const { ID } = req.data;
    if (ID) {
      const updated = await UPDATE(entity).set(prompt).where({ ID });
      if (!updated) return req.reject(404, 'Die Update-Aufforderung existiert nicht mehr.');
      return ID;
    }
    const newId = cds.utils.uuid();
    await INSERT.into(entity).entries({ ID: newId, ...prompt });
    return newId;
  });

  service.on('deleteAppUpdatePrompt', async req => {
    const deleted = await DELETE.from(entity).where({ ID: req.data.ID });
    if (!deleted) req.reject(404, 'Die Update-Aufforderung existiert nicht mehr.');
  });
};
