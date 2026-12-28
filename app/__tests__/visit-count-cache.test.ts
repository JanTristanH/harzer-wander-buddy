import { QueryClient } from '@tanstack/react-query';

import type { Stampbox } from '@/lib/api';
import { queryKeys } from '@/lib/queries';
import {
  getVisitSkeletonCount,
  MAX_DETAIL_VISITS,
  shiftCachedVisitCount,
  showConfirmedVisit,
} from '@/lib/visit-count-cache';

const USER = 'user-1';
const STAMP: Stampbox = { ID: 'stamp-1', number: '1', name: 'Eins', hasVisited: true, myVisitCount: 2 };
const OTHER: Stampbox = { ID: 'stamp-2', number: '2', name: 'Zwei', hasVisited: false, myVisitCount: 0 };

const listKeys = [
  queryKeys.mapData(USER),
  queryKeys.stampsOverview(USER),
  queryKeys.stampsOverviewByFilter(USER, 'validToday'),
  queryKeys.stampsOverviewByFilter(USER, 'visited', ['friend-1']),
  queryKeys.profileOverview(USER),
];

// No garbage-collection timers, so Jest can exit right after the run.
function newClient() {
  return new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } });
}

function createClient() {
  const client = newClient();
  for (const key of listKeys) {
    client.setQueryData(key, { stamps: [STAMP, OTHER] });
  }
  client.setQueryData(queryKeys.mapData('someone-else'), { stamps: [STAMP] });
  return client;
}

function countsFor(client: QueryClient, stampId = STAMP.ID) {
  return listKeys.map(
    (key) => client.getQueryData<{ stamps: Stampbox[] }>(key)?.stamps.find((s) => s.ID === stampId)?.myVisitCount
  );
}

test('caps skeleton rows at the number of visits the detail loads', () => {
  expect(getVisitSkeletonCount(undefined)).toBe(1);
  expect(getVisitSkeletonCount(0)).toBe(1);
  expect(getVisitSkeletonCount(3)).toBe(3);
  expect(getVisitSkeletonCount(201)).toBe(MAX_DETAIL_VISITS);
});

test('a confirmed visit shows in lists, on the map and in the open detail before any reload', () => {
  const client = createClient();
  const detailKey = queryKeys.stampDetail(USER, OTHER.ID, ['friend-1']);
  client.setQueryData(detailKey, { stamp: OTHER, myVisits: [] });
  showConfirmedVisit(client, USER, OTHER.ID);

  expect(countsFor(client, OTHER.ID)).toEqual([1, 1, 1, 1, 1]);
  const map = client.getQueryData<{ stamps: Stampbox[] }>(queryKeys.mapData(USER));
  expect(map?.stamps[1]).toMatchObject({ hasVisited: true, kind: 'visited-stamp' });
  expect(map?.stamps[0]).toBe(STAMP);
  expect(client.getQueryData(detailKey)).toMatchObject({ stamp: { hasVisited: true } });
  expect(client.getQueryData(queryKeys.stampDetail(USER, STAMP.ID))).toBeUndefined();
});

test('a successful stamping raises the count in every cached list, including filtered and group lists', () => {
  const client = createClient();
  shiftCachedVisitCount(client, USER, STAMP.ID, 1);

  expect(countsFor(client)).toEqual([3, 3, 3, 3, 3]);
  expect(countsFor(client, OTHER.ID)).toEqual([0, 0, 0, 0, 0]);
  expect(
    client.getQueryData<{ stamps: Stampbox[] }>(queryKeys.mapData('someone-else'))?.stamps[0].myVisitCount
  ).toBe(2);
});

test('a failed stamping shifts the counts back without touching other fields', () => {
  const client = createClient();
  const rollback = shiftCachedVisitCount(client, USER, STAMP.ID, 1);
  // A parallel optimistic update to another field must survive the rollback.
  client.setQueryData<{ stamps: Stampbox[] }>(queryKeys.mapData(USER), (data) => ({
    stamps: data!.stamps.map((s) => ({ ...s, name: `${s.name}!` })),
  }));

  rollback();

  expect(countsFor(client)).toEqual([2, 2, 2, 2, 2]);
  expect(client.getQueryData<{ stamps: Stampbox[] }>(queryKeys.mapData(USER))?.stamps[0].name).toBe('Eins!');
});

test('a failed stamping keeps a visit removal that succeeded in the meantime', () => {
  const client = createClient();
  const rollbackStamping = shiftCachedVisitCount(client, USER, STAMP.ID, 1); // 2 -> 3
  shiftCachedVisitCount(client, USER, STAMP.ID, -1); // parallel delete succeeds: 3 -> 2

  rollbackStamping(); // stamping fails

  expect(countsFor(client)).toEqual([1, 1, 1, 1, 1]);
  expect(
    client.getQueryData<{ stamps: Stampbox[] }>(queryKeys.mapData(USER))?.stamps[0].hasVisited
  ).toBe(true);
});

test('a first visit marks the stamp visited in filtered lists so the detail placeholder reserves space', () => {
  const client = newClient();
  const unvisited: Stampbox = { ...OTHER, myVisitCount: undefined };
  client.setQueryData(queryKeys.stampsOverviewByFilter(USER, 'validToday'), { stamps: [unvisited] });

  const rollback = shiftCachedVisitCount(client, USER, OTHER.ID, 1);
  const visited = client.getQueryData<{ stamps: Stampbox[] }>(
    queryKeys.stampsOverviewByFilter(USER, 'validToday')
  )?.stamps[0];
  expect(visited).toMatchObject({ hasVisited: true, myVisitCount: 1 });

  rollback();
  expect(
    client.getQueryData<{ stamps: Stampbox[] }>(queryKeys.stampsOverviewByFilter(USER, 'validToday'))?.stamps[0]
  ).toMatchObject({ hasVisited: false, myVisitCount: 0 });
});

test('an unknown count of a visited stamp stays unknown', () => {
  const client = newClient();
  client.setQueryData(queryKeys.mapData(USER), { stamps: [{ ...STAMP, myVisitCount: undefined }] });

  shiftCachedVisitCount(client, USER, STAMP.ID, -1);

  expect(client.getQueryData<{ stamps: Stampbox[] }>(queryKeys.mapData(USER))?.stamps[0]).toMatchObject({
    hasVisited: true,
    myVisitCount: undefined,
  });
});

test('removing a visit decrements the known total, not the number of loaded visits', () => {
  const client = newClient();
  client.setQueryData(queryKeys.stampsOverview(USER), { stamps: [{ ...STAMP, myVisitCount: 250 }] });

  shiftCachedVisitCount(client, USER, STAMP.ID, -1);

  expect(
    client.getQueryData<{ stamps: Stampbox[] }>(queryKeys.stampsOverview(USER))?.stamps[0].myVisitCount
  ).toBe(249);
});

describe('profile progress follows the visited flag', () => {
  function profileClient(stamp: Stampbox, visitedCount: number) {
    const client = newClient();
    client.setQueryData(queryKeys.profileOverview(USER), {
      stamps: [stamp, OTHER],
      visitedCount,
      totalCount: 4,
      openCount: 4 - visitedCount,
      completionPercent: (visitedCount / 4) * 100,
    });
    return client;
  }

  const profile = (client: QueryClient) =>
    client.getQueryData<{ visitedCount: number; openCount: number; completionPercent: number }>(
      queryKeys.profileOverview(USER)
    );

  test('a special stamp updates its visits without advancing regular progress', () => {
    const client = profileClient({ ...OTHER, ID: 'special', stampType: 'special' }, 1);
    const rollback = shiftCachedVisitCount(client, USER, 'special', 1);
    expect(countsFor(client, 'special').at(-1)).toBe(1);
    expect(profile(client)).toMatchObject({ visitedCount: 1, openCount: 3, completionPercent: 25 });
    rollback();
    expect(countsFor(client, 'special').at(-1)).toBe(0);
    expect(profile(client)?.visitedCount).toBe(1);
  });

  test('a first visit counts the stamp as visited', () => {
    const client = profileClient({ ...OTHER, ID: 'stamp-3', hasVisited: false, myVisitCount: 0 }, 1);

    const rollback = shiftCachedVisitCount(client, USER, 'stamp-3', 1);
    expect(profile(client)).toMatchObject({ visitedCount: 2, openCount: 2, completionPercent: 50 });

    rollback();
    expect(profile(client)).toMatchObject({ visitedCount: 1, openCount: 3, completionPercent: 25 });
  });

  test('removing the last visit counts the stamp as open again', () => {
    const client = profileClient({ ...STAMP, myVisitCount: 1 }, 2);

    shiftCachedVisitCount(client, USER, STAMP.ID, -1);

    expect(profile(client)).toMatchObject({ visitedCount: 1, openCount: 3, completionPercent: 25 });
  });

  test('further visits leave the progress unchanged', () => {
    const client = profileClient(STAMP, 2);

    shiftCachedVisitCount(client, USER, STAMP.ID, 1);
    shiftCachedVisitCount(client, USER, STAMP.ID, -1);

    expect(profile(client)).toMatchObject({ visitedCount: 2, openCount: 2, completionPercent: 50 });
  });
});

test('visiting a relocated duplicate and rolling back do not change regular progress', () => {
  const client = newClient();
  const key = queryKeys.profileOverview(USER);
  client.setQueryData(key, {
    stamps: [STAMP, { ...OTHER, number: '01' }],
    totalCount: 2, visitedCount: 1, openCount: 1, completionPercent: 50,
  });
  const rollback = shiftCachedVisitCount(client, USER, OTHER.ID, 1);
  expect(client.getQueryData(key)).toMatchObject({ visitedCount: 1, completionPercent: 50 });
  rollback();
  expect(client.getQueryData(key)).toMatchObject({ visitedCount: 1, completionPercent: 50 });
});
