const cds = require('@sap/cds');
const { AuthRejected, adminClient, UUID, resolveIdentity } = require('./supabase-auth');
const { SELECT } = cds.ql;
const profiles = 'hwb.db.ExternalUsers';

function registerAdminRoles(service, client = adminClient, transaction = req => cds.tx(req)) {
  service.on('searchAdminProfiles', req => {
    if (!req.user.is('admin')) return req.reject(403);
    const term = req.data.term?.trim().toLowerCase();
    if (!term || term.length < 2 || term.length > 255) return req.reject(400);
    return transaction(req).run(SELECT.from(profiles).columns('ID', 'name', 'email')
      .where`ID != ${req.user.id} and (contains(lower(name), ${term}) or contains(lower(email), ${term}))`
      .orderBy('name', 'ID').limit(25));
  });

  async function role(req, write) {
    if (!req.user.is('admin')) return req.reject(403);
    const { targetUser, enabled } = req.data;
    const actor = req.user.attr?.providerSubject;
    if (!UUID.test(actor)) return req.reject(409, 'Adminrechte benötigen eine Supabase-Anmeldung.');
    if (!targetUser || targetUser === req.user.id || (write && typeof enabled !== 'boolean')) {
      return req.reject(400, 'Bitte wähle ein anderes Profil.');
    }
    const tx = transaction(req);
    // Lock both profiles in stable order so concurrent demotions cannot remove both admins.
    const query = SELECT.from(profiles).columns('ID').where({ ID: { in: [req.user.id, targetUser] } }).orderBy('ID');
    const rows = await tx.run(write ? query.forUpdate() : query);
    if (rows.length !== 2) return req.reject(404, 'Profil nicht gefunden.');
    const links = await tx.run(SELECT.from('hwb.db.AuthIdentities').where({ internalId: targetUser, revokedAt: null }));
    const subject = links.length === 1 ? links[0].subject : targetUser.startsWith('supabase|') && targetUser.slice(9);
    if (links.length > 1 || !UUID.test(subject) || subject === actor ||
        (write && subject !== req.data.subject)) return req.reject(409, 'Keine eindeutige Supabase-Zuordnung.');
    let identity;
    try { identity = await resolveIdentity(tx, subject); }
    catch (error) {
      if (!(error instanceof AuthRejected)) throw error;
      return req.reject(409, 'Kontozuordnung nicht verfügbar.');
    }
    if (identity !== targetUser) return req.reject(409, 'Kontozuordnung geändert.');

    const admin = client().auth.admin;
    if (write) {
      const current = await admin.getUserById(actor);
      const roles = current.data?.user?.app_metadata?.roles;
      if (current.error || !Array.isArray(roles) || !roles.includes('admin')) return req.reject(403);
    }
    const { data, error } = await admin.getUserById(subject);
    const user = data?.user;
    if (error || !user || user.id !== subject) return req.reject(502, 'Konto nicht verfügbar.');
    const roles = user.app_metadata?.roles ?? [];
    if (!Array.isArray(roles)) return req.reject(409, 'Ungültiges Rollenformat.');
    const active = roles.includes('admin');
    if (write && active !== enabled) {
      const next = enabled ? [...roles, 'admin'] : roles.filter(role => role !== 'admin');
      const result = await admin.updateUserById(subject, { app_metadata: { roles: next } });
      if (result.error) return req.reject(502, 'Adminrechte konnten nicht geändert werden.');
    }
    return { subject, email: user.email, enabled: write ? enabled : active };
  }
  service.on('getAdminRole', req => role(req, false));
  service.on('setAdminRole', req => role(req, true));
}
module.exports = { registerAdminRoles };
