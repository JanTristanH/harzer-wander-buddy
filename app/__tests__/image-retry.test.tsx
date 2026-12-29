import { onlineManager } from '@tanstack/react-query';
import { act, fireEvent, render } from '@testing-library/react-native';
import React from 'react';

import { FriendAvatar } from '@/components/friends-list';
import { StampImage } from '@/components/stamp-image';
import { TourThumbnail } from '@/components/tour-planner-ui';
import { resetFailedImages } from '@/lib/image-retry';

let mockAccessToken = 'token-a';
jest.mock('@/lib/auth', () => ({ useAuth: () => ({ accessToken: mockAccessToken }) }));
jest.mock('@/lib/config', () => ({ appConfig: { backendUrl: 'http://localhost:4004', authMode: 'sso' } }));
jest.mock('@/components/maps/map-primitives', () => ({ __esModule: true, default: () => null, Marker: () => null, Polyline: () => null }));

const MAP_LABEL = 'Kartenvorschau des tatsächlichen Routenverlaufs';
const ROUTE_LABEL = 'Vorschau des tatsächlichen Routenverlaufs';
const IMAGE = 'http://localhost:4004/tour-preview/tour-a.webp?v=1';
const MINUTE = 60_000;

beforeEach(() => {
  jest.useFakeTimers({ doNotFake: ['setImmediate', 'clearImmediate'] });
  mockAccessToken = 'token-a';
  onlineManager.setOnline(true);
  resetFailedImages();
});
afterEach(() => {
  onlineManager.setOnline(true);
  jest.useRealTimers();
});

const advance = (ms: number) => act(async () => { jest.advanceTimersByTime(ms); });

test('a missing map preview shows the route graphic and is retried after growing pauses', async () => {
  const view = await render(<TourThumbnail image={IMAGE} svg="<svg/>" />);
  let requests = 0;
  // Each time the image is mounted it is requested once and fails.
  const failIfShown = async () => {
    const image = view.queryByLabelText(MAP_LABEL);
    if (!image) return;
    requests += 1;
    await fireEvent(image, 'error', { error: '404' });
  };
  await failIfShown();
  expect(view.getByLabelText(ROUTE_LABEL)).toBeTruthy();
  for (let minute = 0; minute < 60; minute += 0.5) {
    await advance(MINUTE / 2);
    await failIfShown();
  }
  // At once, after 5 and after 35 minutes. Every 30 seconds would have been 120 requests.
  expect(requests).toBe(3);
});

test('mounting again does not repeat the request, a changed route or a manual refresh does', async () => {
  const first = await render(<TourThumbnail image={IMAGE} svg="<svg/>" />);
  await fireEvent(first.getByLabelText(MAP_LABEL), 'error', { error: '404' });
  await first.unmount();

  const second = await render(<TourThumbnail image={IMAGE} svg="<svg/>" />);
  expect(second.queryByLabelText(MAP_LABEL)).toBeNull();
  await second.rerender(<TourThumbnail image={IMAGE.replace('v=1', 'v=2')} svg="<svg/>" />);
  expect(second.getByLabelText(MAP_LABEL)).toBeTruthy();
  await second.rerender(<TourThumbnail image={IMAGE} svg="<svg/>" />);
  expect(second.queryByLabelText(MAP_LABEL)).toBeNull();
  await act(async () => resetFailedImages());
  expect(second.getByLabelText(MAP_LABEL)).toBeTruthy();
});

test('an image that failed offline loads as soon as the connection is back', async () => {
  onlineManager.setOnline(false);
  const view = await render(<TourThumbnail image={IMAGE} svg="<svg/>" />);
  await fireEvent(view.getByLabelText(MAP_LABEL), 'error', { error: 'offline' });
  await advance(60 * MINUTE);
  expect(view.queryByLabelText(MAP_LABEL)).toBeNull();
  await act(async () => onlineManager.setOnline(true));
  expect(view.getByLabelText(MAP_LABEL)).toBeTruthy();
});

test('an unreadable picture shows the initials everywhere until another account asks', async () => {
  const avatar = <FriendAvatar image="/odata/v2/api/Attachments/picture-a/content" index={0} name="Mia Muster" testID="avatar" />;
  const first = await render(avatar);
  await fireEvent(first.getByTestId('avatar'), 'error', { error: '404' });
  expect(first.getByText('MM')).toBeTruthy();
  await first.unmount();

  const second = await render(avatar);
  expect(second.getByText('MM')).toBeTruthy();
  await second.unmount();

  mockAccessToken = 'token-b';
  const third = await render(avatar);
  expect(third.queryByText('MM')).toBeNull();
  expect(third.getByTestId('avatar').props.source.headers.Authorization).toBe('Bearer token-b');
});

test('a stamp image without a file is replaced by a placeholder and not requested again', async () => {
  const source = { uri: 'http://localhost:4004/odata/v2/api/Attachments/picture-b/content?w=128' };
  const view = await render(<StampImage source={source} testID="stamp" />);
  await fireEvent(view.getByTestId('stamp'), 'error', { error: '404' });
  expect(view.getByTestId('stamp').props.source).toBeUndefined();
  await view.rerender(<StampImage source={{ ...source }} testID="stamp" />);
  expect(view.getByTestId('stamp').props.source).toBeUndefined();
});
