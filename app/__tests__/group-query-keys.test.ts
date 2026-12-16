import { QueryClient } from '@tanstack/react-query';

import {
  getReusableQueryData,
  queryKeys,
} from '@/lib/queries';

describe('group-aware query keys', () => {
  it('does not reuse invalidated list data for a subsequent map refresh', async () => {
    const queryClient = new QueryClient();
    const preferredKey = queryKeys.stampsOverviewByFilter(
      'self-id',
      'validToday',
      ['friend-id']
    );
    const fallbackKey = queryKeys.stampsOverview('self-id', ['friend-id']);
    const preferredData = { source: 'preferred' };
    const fallbackData = { source: 'fallback' };

    queryClient.setQueryData(preferredKey, preferredData);
    queryClient.setQueryData(fallbackKey, fallbackData);

    expect(
      getReusableQueryData(queryClient, [preferredKey, fallbackKey])
    ).toBe(preferredData);

    await queryClient.invalidateQueries({
      queryKey: preferredKey,
      refetchType: 'none',
    });

    expect(
      getReusableQueryData(queryClient, [preferredKey, fallbackKey])
    ).toBeUndefined();

    queryClient.clear();
  });
});
