const cds = require('@sap/cds');
const { deployDatabase, describeError } = require('./deployDatabase');

// Use the installed runtime API; no global CLI or development dependencies needed.
deployDatabase()
  .finally(() => cds.db?.disconnect())
  .catch(error => {
    console.error('Database deployment failed:', describeError(error));
    process.exitCode = 1;
  });
