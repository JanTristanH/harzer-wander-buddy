/**
 * Connects app.harzer-wander-buddy.de with the released apps, so a finished sign-in returns to the
 * app through an https address that no other app can register.
 *
 * A module instead of static files: the Docker images copy srv/*.js only.
 * Keep the path in sync with app/lib/auth-redirect.ts and app/app.json.
 */
const APP_CALLBACK_PATH = '/auth/callback';
const APP_SCHEME_CALLBACK = 'harzerwanderbuddyapp://auth/callback';
const APPLE_APP_ID = 'XP32Z8J2C3.de.nordpfadsolutions.harzerwanderbuddy';

const appleAppSiteAssociation = {
  applinks: { details: [{ appIDs: [APPLE_APP_ID], components: [{ '/': APP_CALLBACK_PATH }] }] },
  // iOS only accepts an https callback for a browser sign-in if the domain also shares web credentials.
  webcredentials: { apps: [APPLE_APP_ID] },
};

const assetLinks = [{
  relation: ['delegate_permission/common.handle_all_urls'],
  target: {
    namespace: 'android_app',
    package_name: 'de.nordpfadsolutions.harzerwanderbuddy',
    sha256_cert_fingerprints: [
      // Google Play, Android 16 and older
      '77:03:6D:E2:BC:D0:2B:F4:BA:B3:14:6A:E0:50:50:BB:9B:F3:EF:85:DB:41:CA:FD:9A:5F:CD:04:87:60:33:45',
      // Google Play, Android 17 and newer: classical and post-quantum part of the hybrid signature
      '3B:88:B5:76:70:A2:10:11:72:55:E6:E3:6E:28:6F:C3:D6:9C:27:15:C1:1C:4A:15:76:97:A9:E3:C5:31:39:4A',
      '7A:F1:1D:98:60:AE:EF:EC:3B:35:42:F3:DA:7F:A4:F2:10:DC:5E:09:D4:BF:90:54:96:73:64:56:A9:94:68:C6',
      // Upload key: builds installed directly from EAS
      '68:70:3C:B9:F0:6A:E3:D2:1E:41:A6:99:7D:F5:AB:72:77:0B:3A:C2:4C:2D:AA:2F:9C:F0:76:6B:AB:B9:DF:1A',
    ],
  },
}];

/** Only shown when the phone did not hand the address to the app, or on another device. */
function callbackPage(query) {
  const params = new URLSearchParams();
  for (const name of ['code', 'error', 'error_code', 'error_description']) {
    if (typeof query[name] === 'string') params.set(name, query[name]);
  }
  const search = params.toString();
  // URLSearchParams leaves no quotes or angle brackets unescaped.
  const target = `${APP_SCHEME_CALLBACK}${search ? `?${search.replaceAll('&', '&amp;')}` : ''}`;
  const failed = params.has('error');
  return `<!doctype html><html lang="de"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>Zurück zur App | Harzer Wanderbuddy</title><style>body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#f3efe6;color:#526351;font:17px/1.5 system-ui,sans-serif}main{max-width:26rem;padding:2rem 1.25rem;text-align:center}h1{margin:0 0 .75rem;color:#21382b;font:700 2rem/1.2 Georgia,serif}p{margin:0 0 1.5rem}a{display:block;padding:1rem;border-radius:1rem;background:#397b52;color:#f5f3ee;font-weight:700;text-decoration:none}small{display:block;margin-top:1.5rem;font-size:.9rem}</style><main><h1>${failed ? 'Das hat nicht geklappt' : 'Zurück zur App'}</h1><p>${failed ? 'Die Anmeldung wurde abgebrochen oder der Link ist abgelaufen. Versuche es in der App noch einmal.' : 'Tippe auf den Knopf, um in der App weiterzumachen.'}</p><a href="${target}">App öffnen</a><small>Es passiert nichts? Dann ist die App auf diesem Gerät nicht installiert. Öffne sie auf deinem Handy und melde dich dort an. Für ein neues Passwort fordere den Link dort noch einmal an.</small></main></html>`;
}

function registerAppLinkRoutes(app) {
  const file = (content) => (_req, res) => res.set('Cache-Control', 'public, max-age=3600').json(content);
  app.get('/.well-known/apple-app-site-association', file(appleAppSiteAssociation));
  app.get('/.well-known/assetlinks.json', file(assetLinks));
  app.get(APP_CALLBACK_PATH, (req, res) => res
    .set({ 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' })
    .type('html').send(callbackPage(req.query)));
}

module.exports = { registerAppLinkRoutes };
