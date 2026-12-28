const cds = require('@sap/cds');
const { deployDatabase, describeError } = require('./deployDatabase');

async function startProduction({
  runtime = cds,
  serve = () => require('@sap/cds/bin/serve')(),
  deployOnStart = process.env.DEPLOY_ON_START !== 'false',
} = {}) {
  if (deployOnStart) console.log('Deploying to database...');
  // Also secures a schema that was deployed separately (DEPLOY_ON_START=false).
  // The server reuses this process and database pool afterwards.
  await deployDatabase({ runtime, deploy: deployOnStart });
  const { auth } = runtime.requires;
  if (auth?.impl === 'srv/auth.js' && auth.kind !== 'mocked') require('../srv/configuration-check').checkConfiguration();
  return serve();
}

if (require.main === module) {
  startProduction().catch(async error => {
    console.error('Server startup failed:', describeError(error));
    try { await cds.db?.disconnect(); } finally { process.exitCode = 1; }
  });
}
module.exports = startProduction;
