import { fetch } from 'expo/fetch';

/** Messages of the Wander-Assistent service; the service lives in the website repository under assistant/. */
export type AssistantMessage = { role: 'user' | 'assistant'; content: string };
type AssistantEvent = { type: 'text' | 'status' | 'error'; text: string } | { type: 'reset' } | { type: 'done' };

export type AssistantTurn = {
  id: number;
  question: string;
  answer: string;
  status: string;
  state: 'busy' | 'done' | 'stopped' | 'failed';
  error?: string;
};

export const MAX_QUESTION_LENGTH = 1000;
const MAX_ANSWER_LENGTH = 12000;
const UNREACHABLE = 'Der Assistent ist gerade nicht erreichbar. Prüfe deine Verbindung und versuch es noch einmal.';

/** Only complete question and answer pairs go back to the model, newest first until the limit. */
export function buildAssistantMessages(turns: AssistantTurn[], question: string): AssistantMessage[] {
  const messages: AssistantMessage[] = [{ role: 'user', content: question }];
  let size = question.length;
  for (const turn of turns.filter((item) => item.state === 'done' && item.answer.length <= MAX_ANSWER_LENGTH).slice(-6).reverse()) {
    size += turn.question.length + turn.answer.length;
    if (size > 24000) break;
    messages.unshift({ role: 'user', content: turn.question }, { role: 'assistant', content: turn.answer });
  }
  return messages;
}

/** Reads the line-by-line reply. Always ends with `done` or `error`, or throws when aborted. */
export async function* askAssistant(
  url: string, messages: AssistantMessage[], signal: AbortSignal, stamp?: number
): AsyncGenerator<AssistantEvent> {
  let response: Awaited<ReturnType<typeof fetch>>;
  try {
    response = await fetch(`${url}/chat`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ messages, stamp }), signal, credentials: 'omit',
    });
  } catch (error) {
    if (signal.aborted) throw error;
    yield { type: 'error', text: UNREACHABLE };
    return;
  }
  if (!response.ok || !response.body) {
    const reply = await response.json().catch(() => null) as { error?: string } | null;
    yield { type: 'error', text: reply?.error ?? UNREACHABLE };
    return;
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let ended = false;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      buffer += done ? decoder.decode() : decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';
      for (const line of lines) {
        if (!line) continue;
        const event = JSON.parse(line) as AssistantEvent;
        ended ||= event.type === 'done' || event.type === 'error';
        yield event;
      }
      if (done) break;
    }
  } catch (error) {
    if (signal.aborted) throw error;
  } finally {
    if (!ended) reader.cancel().catch(() => undefined);
  }
  if (!ended) yield { type: 'error', text: 'Die Antwort wurde unterbrochen. Versuch es noch einmal.' };
}
