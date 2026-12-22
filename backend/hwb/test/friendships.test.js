const assert = require('node:assert/strict');
const { test } = require('node:test');

const cds = require('@sap/cds/lib');

cds.env.requires.auth = {
  kind: 'mocked',
  users: {
    alice: { password: 'pass', roles: ['authenticated-user'] },
    bob: { password: 'pass', roles: ['authenticated-user'] },
    carol: { password: 'pass', roles: ['authenticated-user'] },
  },
};

const server = cds.test('serve', 'all', '--in-memory');

function authHeader(user) {
  return {
    authorization: `Basic ${Buffer.from(`${user}:pass`).toString('base64')}`,
    'content-type': 'application/json',
  };
}

test('friendship lifecycle enforces spoofing/duplicate guards, recipient-only acceptance, and delete cleanup', async () => {
  const db = await cds.connect.to('db');
  const { ExternalUsers, Friendships, PendingFriendshipRequests } = cds.entities('hwb.db');

  await INSERT.into(ExternalUsers).entries([
    { ID: 'alice', name: 'Alice' },
    { ID: 'bob', name: 'Bob' },
    { ID: 'carol', name: 'Carol' },
  ]);

  // Self-friendship is rejected.
  const selfRes = await fetch(`${server.url}/odata/v4/api/Friendships`, {
    method: 'POST',
    headers: authHeader('alice'),
    body: JSON.stringify({ toUser_ID: 'alice' }),
  });
  assert.equal(selfRes.status, 400);

  // Spoofed fromUser_ID, accepted status, and stamp permission are overwritten server-side.
  const createRes = await fetch(`${server.url}/odata/v4/api/Friendships`, {
    method: 'POST',
    headers: authHeader('alice'),
    body: JSON.stringify({
      fromUser_ID: 'carol',
      toUser_ID: 'bob',
      status: 'accepted',
      isAllowedToStampForFriend: true,
    }),
  });
  assert.equal(createRes.status, 201, await createRes.clone().text());
  const created = await createRes.json();
  assert.equal(created.fromUser_ID, 'alice');
  assert.equal(created.toUser_ID, 'bob');
  assert.equal(created.status, 'pending');
  assert.equal(created.isAllowedToStampForFriend, false);

  // Duplicate same-direction request returns 400; reverse pending request returns 409.
  const dupRes = await fetch(`${server.url}/odata/v4/api/Friendships`, {
    method: 'POST',
    headers: authHeader('alice'),
    body: JSON.stringify({ toUser_ID: 'bob' }),
  });
  assert.equal(dupRes.status, 400);

  const reverseRes = await fetch(`${server.url}/odata/v4/api/Friendships`, {
    method: 'POST',
    headers: authHeader('bob'),
    body: JSON.stringify({ toUser_ID: 'alice' }),
  });
  assert.equal(reverseRes.status, 409);

  // Pending request was created for recipient (bob).
  const pending = await SELECT.one.from(PendingFriendshipRequests).where({
    outgoingFriendship_ID: created.ID,
  });
  assert.ok(pending);
  assert.equal(pending.fromUser_ID, 'bob');
  assert.equal(pending.toUser_ID, 'alice');

  // Sender (alice) and unrelated user (carol) cannot accept bob's pending request.
  for (const unauthorizedUser of ['alice', 'carol']) {
    const res = await fetch(`${server.url}/odata/v4/api/acceptPendingFriendshipRequest`, {
      method: 'POST',
      headers: authHeader(unauthorizedUser),
      body: JSON.stringify({ FriendshipID: pending.ID }),
    });
    assert.equal(res.status, 404, `${unauthorizedUser} should not accept bob's pending request`);
  }

  // Recipient (bob) accepts: both directions become accepted and pending request is removed.
  const acceptRes = await fetch(`${server.url}/odata/v4/api/acceptPendingFriendshipRequest`, {
    method: 'POST',
    headers: authHeader('bob'),
    body: JSON.stringify({ FriendshipID: pending.ID }),
  });
  assert.equal(acceptRes.status, 200, await acceptRes.clone().text());

  const [aliceToBob, bobToAlice, remainingPending] = await Promise.all([
    SELECT.one.from(Friendships).where({ fromUser_ID: 'alice', toUser_ID: 'bob' }),
    SELECT.one.from(Friendships).where({ fromUser_ID: 'bob', toUser_ID: 'alice' }),
    SELECT.from(PendingFriendshipRequests).where({ ID: pending.ID }),
  ]);
  assert.equal(aliceToBob?.status, 'accepted');
  assert.equal(bobToAlice?.status, 'accepted');
  assert.equal(remainingPending.length, 0);

  // Deleting an outgoing pending friendship cleans up its pending request.
  const carolReqRes = await fetch(`${server.url}/odata/v4/api/Friendships`, {
    method: 'POST',
    headers: authHeader('alice'),
    body: JSON.stringify({ toUser_ID: 'carol' }),
  });
  assert.equal(carolReqRes.status, 201);
  const carolReq = await carolReqRes.json();
  assert.equal(
    (await SELECT.from(PendingFriendshipRequests).where({ outgoingFriendship_ID: carolReq.ID })).length,
    1
  );

  const deleteRes = await fetch(`${server.url}/odata/v4/api/Friendships(${carolReq.ID})`, {
    method: 'DELETE',
    headers: authHeader('alice'),
  });
  assert.equal(deleteRes.status, 204);
  assert.equal(
    (await SELECT.from(PendingFriendshipRequests).where({ outgoingFriendship_ID: carolReq.ID })).length,
    0
  );
});
