import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import React from 'react';

import { GroupSelector } from '@/components/group-selector';
import { CompanionBookletCard } from '@/components/more-booklets-entry';
import type { HikingGroupMember } from '@/lib/hiking-group';

const mockBackground = jest.fn(() => null);
jest.mock('@/components/control-glass', () => ({
  useControlGlass: () => ({ enabled: true, style: { backgroundColor: 'transparent' }, background: mockBackground }),
}));

const mockPush = jest.fn();
const mockCreate = jest.fn();
const mockAddFriend = jest.fn();
let mockCanWrite = true;
let mockBooklets: { ID: string }[] = [];
let mockMembers: HikingGroupMember[] = [];

jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush }) }));
jest.mock('expo-crypto', () => ({ randomUUID: () => 'dog' }));
jest.mock('@tanstack/react-query', () => ({ useQueryClient: () => ({ invalidateQueries: jest.fn() }) }));
jest.mock('@/lib/api', () => ({ createStampBooklet: (...args: unknown[]) => mockCreate(...args) }));
jest.mock('@/lib/auth', () => ({ useAuth: () => ({ canPerformWrites: mockCanWrite, isAuthenticated: true }) }));
jest.mock('@/lib/queries', () => ({
  useAuthorizedRequest: () => (run: (token: string) => unknown) => run('token'),
  useStampBookletsQuery: () => ({ data: mockBooklets }),
}));
jest.mock('@/components/friends-list', () => ({ FriendAvatar: () => null }));
jest.mock('@/lib/hiking-group', () => ({
  useHikingGroup: () => ({
    addFriend: mockAddFriend, clearGroup: jest.fn(), isLoading: false, isLoadingBooklets: false,
    loadBooklets: jest.fn(), members: mockMembers, selectedFriendIds: [],
  }),
}));

const member = (id: string, booklet?: 'own'): HikingGroupMember =>
  ({ id, name: id, visitedCount: 0, completionPercent: 0, isAllowedToStampForFriend: true, booklet });

async function createBooklet() {
  expect(screen.queryByText('Als Primärheft verwenden')).toBeNull();
  await fireEvent.changeText(screen.getByLabelText('Name des Hefts'), 'Bruno');
  await fireEvent.press(screen.getByText('Anlegen'));
  await waitFor(() => expect(screen.queryByLabelText('Name des Hefts')).toBeNull());
  expect(mockCreate).toHaveBeenCalledWith('token', { ID: 'dog', name: 'Bruno', isPrimary: false });
}

beforeEach(() => {
  jest.clearAllMocks();
  mockCreate.mockResolvedValue(undefined);
  mockCanWrite = true;
  mockBooklets = [{ ID: 'first' }];
  mockMembers = [member('lena')];
});

describe('group selection', () => {
  it('only replaces the group button fill when the map opts in', async () => {
    const view = await render(<GroupSelector />);
    expect(mockBackground).not.toHaveBeenCalled();
    await view.rerender(<GroupSelector glassBackground />);
    expect(mockBackground).toHaveBeenCalledWith(999);
    expect(screen.getByTestId('group-selector-button')).toHaveStyle({ backgroundColor: 'transparent' });
  });

  it('selects a new booklet and keeps the members chosen before', async () => {
    await render(<GroupSelector />);
    await fireEvent.press(screen.getByTestId('group-selector-button'));
    await fireEvent.press(screen.getByTestId('group-selector-friend-lena'));
    await fireEvent.press(screen.getByTestId('group-add-booklet'));
    await createBooklet();
    await fireEvent.press(screen.getByTestId('group-selector-done'));
    expect(mockAddFriend.mock.calls).toEqual([['lena'], ['booklet:dog']]);
  });

  it('keeps the dialog open when creating fails', async () => {
    mockCreate.mockRejectedValue(new Error('Kein Empfang'));
    await render(<GroupSelector />);
    await fireEvent.press(screen.getByTestId('group-selector-button'));
    await fireEvent.press(screen.getByTestId('group-add-booklet'));
    await fireEvent.changeText(screen.getByLabelText('Name des Hefts'), 'Bruno');
    await fireEvent.press(screen.getByText('Anlegen'));
    expect(await screen.findByText('Kein Empfang')).toBeTruthy();
    expect(screen.getByLabelText('Name des Hefts').props.value).toBe('Bruno');
  });

  it('is disabled offline and hidden once ten booklets exist', async () => {
    mockCanWrite = false;
    const view = await render(<GroupSelector />);
    await fireEvent.press(screen.getByTestId('group-selector-button'));
    expect(screen.getByTestId('group-add-booklet').props.accessibilityState).toMatchObject({ disabled: true });
    expect(screen.getByText('Nur mit Internetverbindung')).toBeTruthy();
    mockMembers = Array.from({ length: 9 }, (_, index) => member(`booklet:${index}`, 'own'));
    await view.rerender(<GroupSelector />);
    expect(screen.queryByTestId('group-add-booklet')).toBeNull();
  });
});

describe('card below the friends', () => {
  it('creates a booklet and opens it', async () => {
    await render(<CompanionBookletCard />);
    await fireEvent.press(screen.getByTestId('companion-booklet-card'));
    await createBooklet();
    expect(mockPush).toHaveBeenCalledWith('/booklets/dog');
  });

  it('is hidden with several booklets and offline', async () => {
    mockBooklets = [{ ID: 'first' }, { ID: 'second' }];
    const view = await render(<CompanionBookletCard />);
    expect(screen.queryByTestId('companion-booklet-card')).toBeNull();
    mockBooklets = [{ ID: 'first' }];
    mockCanWrite = false;
    await view.rerender(<CompanionBookletCard />);
    expect(screen.queryByTestId('companion-booklet-card')).toBeNull();
  });
});
