import { fireEvent, render, screen } from '@testing-library/react-native';
import React from 'react';

import { StampListItem } from '@/components/stamp-list-item';
import { UncollectedStampArtwork } from '@/components/uncollected-stamp-artwork';
import type { Stampbox } from '@/lib/api';

const mockUseAuth = jest.fn();
jest.mock('@/lib/auth', () => ({ useAuth: () => mockUseAuth() }));
jest.mock('@/lib/config', () => ({ appConfig: { backendUrl: 'http://localhost:4004' } }));

function makeStamp(overrides: Partial<Stampbox> = {}): Stampbox {
  return {
    ID: 'stamp-1',
    number: '12',
    name: 'Brocken',
    description: 'Höchster Berg im Harz',
    hasVisited: false,
    ...overrides,
  };
}

describe('StampListItem user interaction', () => {
  beforeEach(() => {
    mockUseAuth.mockReturnValue({ accessToken: null, isAuthenticated: false });
  });

  it('uses the personal visit status even when every friend has collected the stamp', () => {
    mockUseAuth.mockReturnValue({ accessToken: 'test-token', isAuthenticated: true });
    render(
      <StampListItem
        groupActive
        groupMembers={[{ id: 'friend-1', name: 'Anna' }]}
        index={0}
        item={makeStamp({ image: '/legacy.jpg', stampedUserIds: ['friend-1'], totalGroupStampings: 1 })}
        onPress={jest.fn()}
      />
    );

    expect(screen.UNSAFE_getByType(UncollectedStampArtwork).props.source.uri).toContain('/legacy.jpg');
    expect(screen.getByText('1 von 2 in der Gruppe')).toBeTruthy();
  });

  it('names the straight line visibly and for screen readers', () => {
    render(<StampListItem index={0} item={makeStamp()} metaLabel="3,9 km" metaCaption="Luftlinie" onPress={jest.fn()} />);
    expect(screen.getByText('3,9 km')).toBeTruthy();
    expect(screen.getByText('Luftlinie')).toBeTruthy();
    expect(screen.getByLabelText('Stempel 12: Brocken. Entdecken. 3,9 km Luftlinie')).toBeTruthy();
  });

  it('does not mention a straight line without a known distance', () => {
    render(<StampListItem index={0} item={makeStamp()} metaLabel="" metaCaption="Luftlinie" onPress={jest.fn()} />);
    expect(screen.queryByText('Luftlinie')).toBeNull();
    expect(screen.getByLabelText('Stempel 12: Brocken. Entdecken')).toBeTruthy();
  });

  it('does not claim a personal visit state for guests', () => {
    mockUseAuth.mockReturnValue({ accessToken: null, isAuthenticated: false });
    render(<StampListItem index={0} item={makeStamp()} onPress={jest.fn()} />);
    expect(screen.getByText('Entdecken')).toBeTruthy();
    expect(screen.queryByText('Unbesucht')).toBeNull();
  });

  it('shows group progress with the current user included in the total', () => {
    render(
      <StampListItem
        currentUser={{ name: 'Ich Selbst', picture: 'https://example.test/self.jpg' }}
        groupActive
        groupMembers={[
          {
            id: 'friend-1',
            name: 'Anna Adler',
            picture: 'https://example.test/anna.jpg',
          },
          { id: 'friend-2', name: 'Ben Berg' },
        ]}
        groupSize={3}
        index={0}
        item={makeStamp({
          hasVisited: true,
          stampedUserIds: ['friend-1'],
          totalGroupStampings: 2,
        })}
        onPress={jest.fn()}
      />
    );

    expect(screen.getByText('2 von 3 in der Gruppe')).toBeTruthy();
    expect(
      screen.getByLabelText(/Du besucht, Anna Adler besucht, Ben Berg unbesucht/)
    ).toBeTruthy();
    expect(screen.getByTestId('group-member-avatar-self-image').props.source).toMatchObject({
      uri: 'https://example.test/self.jpg',
    });
    expect(screen.getByTestId('group-member-avatar-friend-1-image').props.source).toMatchObject({
      uri: 'https://example.test/anna.jpg',
    });
    expect(screen.getByTestId('group-member-avatar-friend-2-image')).toBeTruthy();
  });

  it('supports JSON encoded stamped user ids returned by OData', () => {
    render(
      <StampListItem
        groupActive
        groupMembers={[{ id: 'friend-1', name: 'Anna Adler' }]}
        groupSize={2}
        index={0}
        item={makeStamp({
          stampedUserIds: '["friend-1"]',
          totalGroupStampings: 1,
        })}
        onPress={jest.fn()}
      />
    );

    expect(screen.getByLabelText(/Anna Adler besucht/)).toBeTruthy();
  });
});

it('consumes long-press release across selection rerenders but accepts a new tap', () => {
  const press = jest.fn();
  const hold = jest.fn();
  const item = { ID: 'hold', name: 'Brocken', number: '1' };
  const { rerender } = render(<StampListItem index={0} item={item} onPress={press} onLongPress={hold} />);
  fireEvent(screen.getByTestId('stamp-list-item-hold'), 'pressIn');
  fireEvent(screen.getByTestId('stamp-list-item-hold'), 'longPress');
  rerender(<StampListItem index={0} item={item} onPress={press} onLongPress={hold} selectionMode selected />);
  fireEvent.press(screen.getByTestId('stamp-list-item-hold'));
  expect(hold).toHaveBeenCalledTimes(1);
  expect(press).not.toHaveBeenCalled();
  fireEvent(screen.getByTestId('stamp-list-item-hold'), 'pressIn');
  fireEvent.press(screen.getByTestId('stamp-list-item-hold'));
  expect(press).toHaveBeenCalledTimes(1);
});
