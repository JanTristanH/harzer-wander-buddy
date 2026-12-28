// Cloud Run Job entrypoint: no HTTP listener and no dependence on service traffic.
// Works off everything the web process does in the background, in case nobody uses the app.
require('dotenv').config({ quiet: true });
const cds = require('@sap/cds');
const { deletionConfigured, processAccountDeletions, deleteExpiredReports } = require('../srv/account-privacy');
const { processDeliveries } = require('../srv/moderation-decisions');
const { surviveLostConnections } = require('../srv/db-round-trips');
const { failureKind, runTask } = require('../srv/background-tasks');

async function run() {
  cds.model = cds.linked(await cds.load('*'));
  const db = await cds.connect.to('db');
  surviveLostConnections(db);
  try {
    if (!deletionConfigured()) {
      // Mails look up their recipient at the same provider and would use up their attempts.
      await runTask('report-retention', () => deleteExpiredReports(db));
      throw Object.assign(new Error('Account deletion provider configuration missing'), { code: 'NOT_CONFIGURED' });
    }
    const result = await runTask('account-deletion', () => processAccountDeletions());
    // Counts only; never log identifiers, query content or provider credentials.
    if (result) console.info('[account-deletion-job]', JSON.stringify(result));
    // Undelivered mails keep their own retry schedule and are shown to admins; only a failed run counts here.
    const mails = await runTask('moderation-mail', () => processDeliveries());
    const reports = await runTask('report-retention', () => deleteExpiredReports(db));
    if (!result || result.failed || result.remaining || !mails || reports === undefined) process.exitCode = 1;
  } finally {
    await db.disconnect();
  }
}
run().catch(error => {
  // This message names missing variables only, never configured values.
  if (error.code === 'DB_CONFIG_MISSING') console.error('[account-deletion-job]', error.message);
  console.error(`[account-deletion-job] Execution failed (${failureKind(error)}); check configuration and queue monitoring.`);
  process.exitCode = 1;
});
