import { act, renderHook } from '@testing-library/react-native';
import { addHingeListener, getHinge } from 'expo-hinge';

import { useHasIosHinge } from '@/hooks/use-duo-tabs';

jest.mock('expo-hinge', () => ({
  isAvailable: () => true,
  getHinge: jest.fn(() => null),
  addHingeListener: jest.fn(() => ({ remove: jest.fn() })),
}));

it('keeps native tabs when the hinge first appears late and then temporarily disappears', async () => {
  const { result, rerender } = await renderHook(useHasIosHinge);
  expect(result.current).toBe(false);
  const update = jest.mocked(addHingeListener).mock.calls[0][0];
  await act(() => update({ hinge: { angle: 0, status: 'closed' } }));
  expect(result.current).toBe(true);
  expect(jest.mocked(addHingeListener).mock.results[0].value.remove).toHaveBeenCalled();
  await rerender(undefined);
  expect(getHinge()).toBeNull();
  expect(result.current).toBe(true);
});
