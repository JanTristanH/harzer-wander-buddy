const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const test = require('node:test');

// The repository is public: seed files must not carry accounts or user activity.
for (const entity of [
  'Attachments_local', 'ExternalUsers', 'Friendships', 'PendingFriendshipRequests',
  'RouteCalculationRequest', 'Stampings',
]) {
  test(`seed CSV ${entity} contains only its header`, () => {
    const file = path.join(__dirname, '../db/doNotDeploy-data', `hwb.db.${entity}.csv`);
    assert.equal(readFileSync(file, 'utf8').trim().split('\n').length, 1);
  });
}
