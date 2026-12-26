const PostgresService = require('@cap-js/postgres');

const ENV_PREFIX = 'CDS_REQUIRES_DB_CREDENTIALS_';

// pg silently falls back to localhost, PG* variables and the OS user when values are
// missing. Production must name its database explicitly, so stop before connecting.
function assertCredentials(credentials = {}) {
  const required = {
    HOST: credentials.hostname || credentials.host,
    USER: credentials.username || credentials.user,
    PASSWORD: credentials.password,
    DATABASE: credentials.dbname || credentials.database,
  };
  // CAP turns empty and purely numeric environment values into numbers.
  const missing = Object.keys(required)
    .filter(key => typeof required[key] !== 'string' || !required[key].trim())
    .map(key => ENV_PREFIX + key);
  if (!missing.length) return;
  // Name the variables only; never include configured values.
  throw Object.assign(new Error(
    `Database configuration missing or not a text value: ${missing.join(', ')}. `
    + 'Set these environment variables before starting or deploying (see backend/hwb/README.md, "Database").',
  ), { code: 'DB_CONFIG_MISSING' });
}

module.exports = class ProductionDatabaseService extends PostgresService {
  init() {
    assertCredentials(this.options.credentials);
    return super.init(...arguments);
  }
};
