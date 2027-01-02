import { askAssistant, buildAssistantMessages, type AssistantTurn } from '@/lib/assistant-client';

const mockFetch = jest.fn();
jest.mock('expo/fetch', () => ({ fetch: (...args: unknown[]) => mockFetch(...args) }));

const turn = (id: number, state: AssistantTurn['state'] = 'done', answer = `Antwort ${id}`): AssistantTurn =>
  ({ id, question: `Frage ${id}`, answer, status: '', state });

/** A body that delivers exactly the given byte chunks. */
function body(...chunks: Uint8Array[]) {
  const cancel = jest.fn(async () => undefined);
  const read = async () => chunks.length ? { done: false, value: chunks.shift() } : { done: true, value: undefined };
  return { cancel, stream: { getReader: () => ({ read, cancel }) } };
}
const bytes = (text: string) => new Uint8Array(Buffer.from(text, 'utf8'));
async function collect(signal = new AbortController().signal) {
  const events = [];
  for await (const event of askAssistant('https://assistant.test', [{ role: 'user', content: 'Hallo' }], signal, 46)) events.push(event);
  return events;
}

beforeEach(() => mockFetch.mockReset());

describe('buildAssistantMessages', () => {
  it('sends only complete turns, oldest first, and at most six', () => {
    const turns = [...Array.from({ length: 8 }, (_, index) => turn(index + 1)), turn(9, 'stopped'), turn(10, 'failed')];
    const messages = buildAssistantMessages(turns, 'Neu');
    expect(messages).toHaveLength(13);
    expect(messages[0]).toEqual({ role: 'user', content: 'Frage 3' });
    expect(messages[messages.length - 1]).toEqual({ role: 'user', content: 'Neu' });
    expect(JSON.stringify(messages)).not.toMatch(/Frage (9|10)"/);
  });

  it('drops older turns when the conversation gets too long', () => {
    const long = 'x'.repeat(11000);
    expect(buildAssistantMessages([turn(1, 'done', long), turn(2, 'done', long), turn(3, 'done', long)], 'Neu')).toHaveLength(5);
  });
});

describe('askAssistant', () => {
  it('joins events and umlauts that are split between chunks', async () => {
    const all = bytes('{"type":"text","text":"Schöne Höhle"}\n{"type":"done"}\n');
    const cut = all.indexOf(0xc3) + 1;
    mockFetch.mockResolvedValue({ ok: true, body: body(all.slice(0, cut), all.slice(cut, cut + 9), all.slice(cut + 9)).stream });
    expect(await collect()).toEqual([{ type: 'text', text: 'Schöne Höhle' }, { type: 'done' }]);
    expect(mockFetch.mock.calls[0][0]).toBe('https://assistant.test/chat');
    expect(JSON.parse(mockFetch.mock.calls[0][1].body)).toEqual({ messages: [{ role: 'user', content: 'Hallo' }], stamp: 46 });
  });

  it('reports an answer that ends early and closes the connection', async () => {
    const reply = body(bytes('{"type":"text","text":"Halb"}\n'));
    mockFetch.mockResolvedValue({ ok: true, body: reply.stream });
    expect((await collect())[1]).toEqual({ type: 'error', text: 'Die Antwort wurde unterbrochen. Versuch es noch einmal.' });
    expect(reply.cancel).toHaveBeenCalled();
  });

  it('shows the reason of the service, or a general text without one', async () => {
    mockFetch.mockResolvedValueOnce({ ok: false, body: null, json: async () => ({ error: 'Zu viele Fragen.' }) });
    expect(await collect()).toEqual([{ type: 'error', text: 'Zu viele Fragen.' }]);
    mockFetch.mockRejectedValueOnce(new Error('offline'));
    expect((await collect())[0]).toMatchObject({ type: 'error', text: expect.stringContaining('nicht erreichbar') });
  });

  it('throws when the user stops the answer', async () => {
    const controller = new AbortController();
    controller.abort();
    mockFetch.mockRejectedValue(new Error('aborted'));
    await expect(collect(controller.signal)).rejects.toThrow('aborted');
  });
});
