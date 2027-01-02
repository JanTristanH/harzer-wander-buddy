import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import AssistantScreen from '@/app/assistant';
import { AssistantEntry } from '@/components/assistant/assistant-entry';
import { assistantLibrary } from '@/components/assistant/library';
import serviceSpec from '@/components/assistant/service-library.spec.json';
import { appConfig } from '@/lib/config';

const mockPush = jest.fn();
const mockParams: { stamp?: string } = {};
const mockConnectivity = { offline: false, confirmedOffline: false };
const mockAuth = { isAuthenticated: true, accessToken: 'token' };
const mockAsk = jest.fn();

jest.mock('expo-router', () => {
  const React = jest.requireActual('react');
  const { Text } = jest.requireActual('react-native');
  return {
    useRouter: () => ({ push: mockPush, canGoBack: () => true, back: jest.fn(), replace: jest.fn() }),
    useLocalSearchParams: () => mockParams,
    Redirect: ({ href }: { href: string }) => React.createElement(Text, null, `redirect ${href}`),
    Link: (props: object) => React.createElement(Text, props),
  };
});
jest.mock('@/lib/config', () => ({ appConfig: { assistantUrl: 'https://assistant.test', backendUrl: '' } }));
jest.mock('@/lib/auth', () => ({ useAuth: () => mockAuth }));
jest.mock('@/lib/connectivity', () => ({ useSteadyConnectivity: () => mockConnectivity }));
jest.mock('@/lib/assistant-client', () => ({
  ...jest.requireActual('@/lib/assistant-client'),
  askAssistant: (...args: unknown[]) => mockAsk(...args),
}));
jest.mock('@/lib/queries', () => {
  const stamps = [
    { ID: 'id-46', number: '46', name: 'Gelobtbachfall', heroImageUrl: 'https://img.test/46.jpg', latitude: 51.7, longitude: 10.6, hasVisited: true },
    { ID: 'id-1', number: '001', name: 'Eckertalsperre', latitude: 51.84, longitude: 10.58 },
    { ID: '58178d03-809d', number: '9900', name: 'Grenzturm Rhoden', stampType: 'special' },
  ];
  return {
    useFilteredStampsOverviewQuery: () => ({ data: { stamps } }),
    useGuestFilteredStampsOverviewQuery: () => ({ data: undefined }),
  };
});

const config = appConfig as { assistantUrl: string };
type Event = { type: string; text?: string };
const reply = (...events: Event[]) => mockAsk.mockImplementationOnce(async function* () { yield* events; });
const answer = (...lines: string[]) => reply({ type: 'text', text: lines.join('\n') }, { type: 'done' });
async function ask(question: string) {
  await fireEvent.changeText(screen.getByLabelText('Deine Frage'), question);
  await fireEvent.press(screen.getByLabelText('Frage senden'));
}

beforeEach(() => {
  jest.clearAllMocks();
  mockAsk.mockReset();
  delete mockParams.stamp;
  mockConnectivity.confirmedOffline = false;
  config.assistantUrl = 'https://assistant.test';
});

it('offers exactly the components and properties the service uses', () => {
  const signatures = (spec: { components: Record<string, { signature: string }> }) =>
    Object.fromEntries(Object.entries(spec.components).map(([name, { signature }]) => [name, signature]));
  expect(signatures(assistantLibrary.toSpec() as never)).toEqual(signatures(serviceSpec));
});

it('stays hidden while no service is configured', async () => {
  config.assistantUrl = '';
  await render(<><AssistantEntry /><AssistantScreen /></>);
  expect(screen.queryByTestId('assistant-entry')).toBeNull();
  expect(screen.getByText('redirect /')).toBeTruthy();
});

it('says that it is an AI before the first question', async () => {
  await render(<AssistantScreen />);
  expect(screen.getByText(/Ich bin ein KI-Assistent/)).toBeTruthy();
  expect(screen.getByText(/Schreib keine persönlichen Daten hinein/)).toBeTruthy();
  expect(mockAsk).not.toHaveBeenCalled();
});

it('fills in name, visit and link of the stamps from the app data', async () => {
  answer('root = Answer([text, list, special])', 'text = Text("Zwei Ideen.")', 'list = StampList([a, b])',
    'a = StampCard(46, "Mit Wasserfall.")', 'b = StampCard(200, "Gibt es hier nicht.")', 'special = SpecialStamps(["58178d03"])');
  await render(<AssistantScreen />);
  await ask('Wasserfall');
  await waitFor(() => expect(screen.getByText('Gelobtbachfall')).toBeTruthy());
  expect(screen.getByText('Zwei Ideen.')).toBeTruthy();
  expect(screen.getByText('Besucht')).toBeTruthy();
  expect(screen.queryByText('Gibt es hier nicht.')).toBeNull();
  await fireEvent.press(screen.getByText('Gelobtbachfall'));
  expect(mockPush).toHaveBeenCalledWith('/stamps/id-46');
  await fireEvent.press(screen.getByText('Grenzturm Rhoden'));
  expect(mockPush).toHaveBeenCalledWith('/stamps/58178d03-809d');
});

it('leaves out parts that only a newer service knows', async () => {
  answer('root = Answer([text, later])', 'text = Text("Bekannt.")', 'later = WeatherCard("Morgen", 12)');
  await render(<AssistantScreen />);
  await ask('Wetter');
  await waitFor(() => expect(screen.getByText('Bekannt.')).toBeTruthy());
  expect(screen.getByLabelText('Frage senden')).toBeTruthy();
});

it('draws the sketch with straight-line distances and never sends visits', async () => {
  answer('root = Answer([map])', 'map = StampMap([46, 1], "Lage")');
  await render(<AssistantScreen />);
  await ask('Wie weit?');
  await waitFor(() => expect(screen.getByText('HWN 46 bis HWN 1: 15,6 km')).toBeTruthy());
  expect(JSON.stringify(mockAsk.mock.calls[0])).not.toContain('hasVisited');
});

it('sends a suggested question with the earlier answer and the stamp', async () => {
  mockParams.stamp = '46';
  const first = 'root = Answer([c])\nc = Choices("Weiter?", ["Und mit Hund?"])';
  reply({ type: 'text', text: first }, { type: 'done' });
  answer('root = Answer([t])', 't = Text("Ja, an der Leine.")');
  await render(<AssistantScreen />);
  expect(screen.getByText('Was möchtest du über HWN 46 Gelobtbachfall wissen?')).toBeTruthy();
  await ask('Parken?');
  await waitFor(() => expect(screen.getByText('Und mit Hund?')).toBeTruthy());
  await fireEvent.press(screen.getByText('Und mit Hund?'));
  await waitFor(() => expect(screen.getByText('Ja, an der Leine.')).toBeTruthy());
  const [, messages, , stamp] = mockAsk.mock.calls[1];
  expect(messages).toEqual([{ role: 'user', content: 'Parken?' }, { role: 'assistant', content: first }, { role: 'user', content: 'Und mit Hund?' }]);
  expect(stamp).toBe(46);
});

it('shows plain prose, and offers a retry after an error', async () => {
  reply({ type: 'text', text: 'Einfach nur Text.' }, { type: 'done' });
  await render(<AssistantScreen />);
  await ask('Eins');
  await waitFor(() => expect(screen.getByText('Einfach nur Text.')).toBeTruthy());
  reply({ type: 'error', text: 'Zu viele Fragen.' });
  await ask('Zwei');
  await waitFor(() => expect(screen.getByText('Noch einmal versuchen')).toBeTruthy());
  answer('root = Answer([t])', 't = Text("Jetzt klappt es.")');
  await fireEvent.press(screen.getByText('Noch einmal versuchen'));
  await waitFor(() => expect(screen.getByText('Jetzt klappt es.')).toBeTruthy());
  expect(screen.queryByText('Noch einmal versuchen')).toBeNull();
});

it('keeps an unsent question and locks earlier choices while answering', async () => {
  answer('root = Answer([c])', 'c = Choices("Weiter?", ["Und mit Hund?", "Und im Winter?"])');
  mockAsk.mockImplementationOnce(async function* () { yield { type: 'status', text: 'Ich suche …' }; await new Promise(() => undefined); });
  await render(<AssistantScreen />);
  await ask('Parken?');
  await waitFor(() => expect(screen.getByText('Und mit Hund?')).toBeTruthy());
  await fireEvent.changeText(screen.getByLabelText('Deine Frage'), 'Noch nicht fertig');
  await fireEvent.press(screen.getByText('Und mit Hund?'));
  await waitFor(() => expect(screen.getByText('Ich suche …')).toBeTruthy());
  expect(screen.getByLabelText('Deine Frage').props.value).toBe('Noch nicht fertig');
  expect(screen.getByRole('button', { name: 'Und im Winter?' })).toBeDisabled();
});

it('can stop an answer and start over', async () => {
  mockAsk.mockImplementationOnce(async function* (_url: string, _messages: unknown, signal: AbortSignal) {
    yield { type: 'status', text: 'Ich suche Stempelstellen …' };
    await new Promise((_resolve, reject) => signal.addEventListener('abort', () => reject(new Error('aborted'))));
  });
  await render(<AssistantScreen />);
  await ask('Lange Frage');
  await waitFor(() => expect(screen.getByText('Ich suche Stempelstellen …')).toBeTruthy());
  await fireEvent.press(screen.getByLabelText('Antwort anhalten'));
  await waitFor(() => expect(screen.getByText('Du hast die Antwort angehalten.')).toBeTruthy());
  await fireEvent.press(screen.getByText('Neue Unterhaltung'));
  expect(screen.getByText('Was hast du vor?')).toBeTruthy();
  await act(async () => undefined);
});

it('does not send anything offline', async () => {
  mockConnectivity.confirmedOffline = true;
  await render(<AssistantScreen />);
  await ask('Hallo');
  expect(mockAsk).not.toHaveBeenCalled();
  expect(screen.getByText('Der Assistent antwortet nur mit Internetverbindung.')).toBeTruthy();
});
