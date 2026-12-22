import { fireEvent, render } from '@testing-library/react-native';
import React, { useState } from 'react';
import { Platform, ScrollView } from 'react-native';

import { AdminStampPhotosEditor } from '@/components/admin-stamp-photos-editor';
import { StampHeroPager } from '@/components/stamp-hero-pager';
import { createStampbox, fetchPublicStampDetail, fetchStampDetail, updateStampbox } from '@/lib/api';
import {
  createStampPhotoDraft,
  getOwnStampPhotos,
  parseStampPhotoDrafts,
  type StampPhotoDraft,
} from '@/lib/stamp-photos';

jest.mock('@/lib/config', () => ({ appConfig: { backendUrl: 'https://example.test', authMode: 'basic' } }));

const url = (name: string) => `https://example.org/${name}.jpg`;
const json = (body: unknown, status = 200) => ({
  ok: status < 400, status, headers: { get: () => null }, json: async () => body, text: async () => JSON.stringify(body),
}) as unknown as Response;

describe('own photos', () => {
  it('starts with the title photo, keeps the order and skips duplicates', () => {
    expect(getOwnStampPhotos({
      heroImageUrl: url('title'), imageCaption: ' Titel ',
      photos: [{ url: url('b') }, { url: url('title') }, { url: url('a'), caption: 'A' }],
    })).toEqual([{ url: url('title'), caption: 'Titel' }, { url: url('b') }, { url: url('a'), caption: 'A' }]);
  });

  it('works for older data with only a title, the legacy image field or no photo', () => {
    expect(getOwnStampPhotos({ heroImageUrl: url('title') })).toEqual([{ url: url('title') }]);
    expect(getOwnStampPhotos({ heroImageUrl: ' ', image: url('legacy') })).toEqual([{ url: url('legacy') }]);
    expect(getOwnStampPhotos({})).toEqual([]);
  });
});

describe('photo requests', () => {
  function mockBackend(photos: () => Response) {
    const fetchMock = jest.fn(async (input: RequestInfo | URL, _init?: RequestInit) => {
      const path = new URL(String(input)).pathname;
      if (path.endsWith('/StampPhotos')) return photos();
      if (path.endsWith('/Stampboxes')) return json({ value: [{ ID: 'stamp', number: '1', name: 'Eins', heroImageUrl: url('title') }] });
      return json({ value: [] });
    });
    global.fetch = fetchMock as typeof fetch;
    return fetchMock;
  }

  it('loads ordered photos for guests and signed-in users', async () => {
    const fetchMock = mockBackend(() => json({ value: [{ url: url('a'), caption: null, position: 1 }] }));
    expect((await fetchPublicStampDetail('stamp')).stamp.photos).toEqual([{ url: url('a'), caption: undefined }]);
    expect((await fetchStampDetail('token', 'stamp', 'me')).stamp.photos).toEqual([{ url: url('a'), caption: undefined }]);
    const requests = fetchMock.mock.calls.map(([input]) => new URL(String(input))).filter(({ pathname }) => pathname.endsWith('/StampPhotos'));
    expect(requests.map(({ pathname }) => pathname)).toEqual(['/odata/v4/public/StampPhotos', '/odata/v4/api/StampPhotos']);
    for (const { searchParams } of requests) {
      expect(searchParams.get('$orderby')).toBe('position asc');
      expect(searchParams.get('$filter')).toBe('stamp_ID eq stamp');
    }
  });

  it('still shows the stamp when an older backend has no photo gallery', async () => {
    mockBackend(() => json({ error: { message: 'Invalid resource path' } }, 404));
    for (const { stamp } of [await fetchPublicStampDetail('stamp'), await fetchStampDetail('token', 'stamp', 'me')]) {
      expect(stamp.photos).toBeUndefined();
      expect(getOwnStampPhotos(stamp)).toEqual([{ url: url('title') }]);
    }
  });

  it.each([403, 429, 500])('propagates gallery error %i instead of caching an incomplete stamp', async (status) => {
    mockBackend(() => json({ error: { message: 'Unavailable' } }, status));
    await expect(fetchPublicStampDetail('stamp')).rejects.toMatchObject({ status });
    await expect(fetchStampDetail('token', 'stamp', 'me')).rejects.toMatchObject({ status });
  });

  it('writes photos only when they are part of the change', async () => {
    const fetchMock = mockBackend(() => json({ value: [] }));
    await updateStampbox('token', 'stamp', { name: 'Neu' });
    await updateStampbox('token', 'stamp', { heroImageUrl: undefined, imageCaption: undefined, photos: [] });
    await createStampbox('token', { name: 'Eins', latitude: 51, longitude: 10, heroImageUrl: url('title'), photos: [{ url: url('a') }] });
    const bodies = fetchMock.mock.calls.map(([, init]) => JSON.parse(String(init?.body)));
    expect(bodies[0]).toEqual({ name: 'Neu' });
    expect(bodies[1]).toEqual({ heroImageUrl: '', imageCaption: '', photos: [] });
    expect(bodies[2].photos).toEqual([{ url: url('a') }]);
  });
});

describe('hero pager', () => {
  const photos = ['a', 'b', 'c', 'd'].map((name) => ({ url: url(name) }));
  function setup(count: number) {
    const onOpen = jest.fn();
    const onIndexChange = jest.fn();
    const view = render(
      <StampHeroPager index={0} onIndexChange={onIndexChange} onOpen={onOpen} onTitlePhotoLoad={jest.fn()} photos={photos.slice(0, count)} />
    );
    const pager = view.getByTestId('stamp-hero-pager');
    fireEvent(pager, 'layout', { nativeEvent: { layout: { width: 400, height: 240 } } });
    return { ...view, onIndexChange, onOpen, pager };
  }

  it('opens the tapped photo and reports the swiped page', () => {
    const { getByLabelText, onIndexChange, onOpen, pager } = setup(4);
    fireEvent.press(getByLabelText('Foto 3 von 4 ansehen'));
    expect(onOpen).toHaveBeenCalledWith(2);
    fireEvent.scroll(pager, { nativeEvent: { contentOffset: { x: 790, y: 0 } } });
    expect(onIndexChange).toHaveBeenLastCalledWith(2);
  });

  it('jumps directly on repeated web clicks and realigns after a refresh', () => {
    const platform = jest.replaceProperty(Platform, 'OS', 'web');
    const scroll = jest.spyOn(ScrollView.prototype, 'scrollTo').mockImplementation(() => {});
    function Gallery({ count }: { count: number }) {
      const [index, setIndex] = useState(0);
      return <StampHeroPager index={Math.min(index, count - 1)} onIndexChange={setIndex}
        onOpen={jest.fn()} onTitlePhotoLoad={jest.fn()} photos={photos.slice(0, count)} />;
    }
    try {
      const view = render(<Gallery count={4} />);
      fireEvent(view.getByTestId('stamp-hero-pager'), 'layout', { nativeEvent: { layout: { width: 400 } } });
      fireEvent.press(view.getByLabelText('Nächstes Foto'));
      fireEvent.press(view.getByLabelText('Nächstes Foto'));
      expect(scroll).toHaveBeenLastCalledWith({ x: 800, animated: false });
      view.rerender(<Gallery count={2} />);
      expect(scroll).toHaveBeenLastCalledWith({ x: 400, animated: false });
    } finally {
      scroll.mockRestore();
      platform.restore();
    }
  });

  it('keeps a single photo tappable without swiping', () => {
    const { getByLabelText, onOpen, pager } = setup(1);
    expect(pager.props.scrollEnabled).toBe(false);
    fireEvent.press(getByLabelText('Fotos ansehen'));
    expect(onOpen).toHaveBeenCalledWith(0);
  });
});

describe('admin photo editor', () => {
  let current: StampPhotoDraft[] = [];
  function Editor({ initial, supportsGallery }: { initial: string[]; supportsGallery?: boolean }) {
    const [drafts, setDrafts] = useState(() => initial.map((name) => createStampPhotoDraft({ url: url(name) })));
    current = drafts;
    return <AdminStampPhotosEditor drafts={drafts} onChange={setDrafts} supportsGallery={supportsGallery} />;
  }
  const names = () => parseStampPhotoDrafts(current).map((photo) => photo.url.match(/(\w+)\.jpg/)![1]);

  it('adds, edits, sorts, removes and chooses the title photo', () => {
    const view = render(<Editor initial={['a', 'b', 'c']} />);
    fireEvent.press(view.getByLabelText('Foto 3 als Titelbild festlegen'));
    expect(names()).toEqual(['c', 'a', 'b']);
    fireEvent.press(view.getByLabelText('Foto 2 nach hinten'));
    expect(names()).toEqual(['c', 'b', 'a']);
    fireEvent.press(view.getByLabelText('Foto 2 nach vorne'));
    expect(names()).toEqual(['b', 'c', 'a']);
    fireEvent.press(view.getByLabelText('Titelbild entfernen'));
    fireEvent.press(view.getByText('Foto hinzufügen'));
    fireEvent.changeText(view.getByLabelText('Bild-URL Foto 3'), ` ${url('d')} `);
    fireEvent.changeText(view.getByLabelText('Bildtext Foto 3'), ' Neu ');
    expect(parseStampPhotoDrafts(current)).toEqual([{ url: url('c') }, { url: url('a') }, { url: url('d'), caption: 'Neu' }]);
  });

  it('ignores empty rows but reports a missing or repeated URL', () => {
    const draft = (value: string, caption = '') => ({ key: `${value}${caption}`, url: value, caption });
    expect(parseStampPhotoDrafts([draft(url('a')), draft(' ')])).toEqual([{ url: url('a') }]);
    expect(() => parseStampPhotoDrafts([draft('', 'Text')])).toThrow('Bild-URL');
    expect(() => parseStampPhotoDrafts([draft(url('a')), draft(url('a'), 'x')])).toThrow('nur einmal');
  });

  it('only offers the title photo while the backend has no gallery', () => {
    const view = render(<Editor initial={['a']} supportsGallery={false} />);
    expect(view.queryByText('Foto hinzufügen')).toBeNull();
    expect(view.getByLabelText('Bild-URL Titelbild')).toBeTruthy();
  });
});
