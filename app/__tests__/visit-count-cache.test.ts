import { QueryClient } from '@tanstack/react-query';

import type { Stampbox } from '@/lib/api';
import { queryKeys } from '@/lib/queries';
import {
  getVisitSkeletonCount,
  MAX_DETAIL_VISITS,
  shiftCachedVisitCount,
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

function createClient() {
  const client = new QueryClient();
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

test('a successful stamping raises the count in every cached list, including filtered and group lists', () => {
  const client = createClient();
  shiftCachedVisitCount(client, USER, STAMP.ID, 1);

  expect(countsFor(client)).toEqual([3, 3, 3, 3, 3]);
  expect(countsFor(client, OTHER.ID)).toEqual([0, 0, 0, 0, 0]);
  expect(
    client.getQueryData<{ stamps: Stampbox[] }>(queryKeys.mapData('someone-else'))?.stamps[0].myVisitCount
  ).toBe(2);
});

test('a failed stamping restores only the previous counts', () => {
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

test('removing a visit decrements the known total, not the number of loaded visits', () => {
  const client = new QueryClient();
  client.setQueryData(queryKeys.stampsOverview(USER), { stamps: [{ ...STAMP, myVisitCount: 250 }] });

  shiftCachedVisitCount(client, USER, STAMP.ID, -1);

  expect(
    client.getQueryData<{ stamps: Stampbox[] }>(queryKeys.stampsOverview(USER))?.stamps[0].myVisitCount
  ).toBe(249);
});
