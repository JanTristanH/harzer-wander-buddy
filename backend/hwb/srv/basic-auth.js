const cds = require('@sap/cds');
const { timingSafeEqual } = require('node:crypto');
const { syncExternalUserIfNeeded } = require('./auth-utils');

// Explicit development profile only; production uses Supabase Auth.
module.exports = function createBasicAuth(options) {
  if (cds.env.profiles.includes('production')) {
    throw new Error('Local Basic authentication cannot be used in production');
  }
  return async function basicAuth(req, res, next) {
    const header = req.headers.authorization || '';
    if (!/^Basic /i.test(header)) return next();
    const decoded = Buffer.from(header.slice(6), 'base64').toString('utf8');
    const separator = decoded.indexOf(':');
    const id = decoded.slice(0, separator);
    const password = Buffer.from(decoded.slice(separator + 1));
    const account = separator > 0 && Object.hasOwn(options.users || {}, id) && options.users[id];
    const expected = Buffer.from(account?.password || '');
    if (!account || !expected.length || password.length !== expected.length || !timingSafeEqual(password, expected)) {
      // JSON response avoids a browser-native Basic challenge over the app form.
      return res.status(401).json({ error: { code: '401', message: 'Unauthorized' } });
    }
    // Mirrors Supabase identity mapping so legacy account takeover can be tested locally.
    const db = await cds.connect.to('db');
    const link = await db.run(cds.ql.SELECT.one.from('hwb.db.AuthIdentities').where({ subject: id }));
    const internalId = link && !link.revokedAt ? link.internalId : id;
    if (link?.revokedAt || await require('./account-privacy').isAccountDeleted(internalId)) {
      return res.status(401).json({ error: { code: '401', message: 'Dieses Konto wurde gelöscht.' } });
    }
    const roles = ['authenticated-user', ...(account.roles || [])];
    req.user = new cds.User({ id: internalId, roles, _roles: roles });
    req.user.attr = { providerSubject: id, email: id, emailVerified: id.includes('@'), linked: !!link };
    if (cds.context) cds.context.user = req.user;
    await syncExternalUserIfNeeded({ sub: internalId, email: id, name: id, providerSubject: id });
    next();
  };
};
