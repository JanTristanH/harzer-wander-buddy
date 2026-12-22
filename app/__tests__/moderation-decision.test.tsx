import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import React from 'react';

import { ModerationDecisionForm, ModerationDecisionList } from '@/components/moderation-decision';

const REASON = 'Der Profilname beleidigt eine andere Person.';
const input = () => screen.getByLabelText('Begründung für die betroffene Person');

test('the decision needs a reason and a preview of exactly this reason', async () => {
  const onPreview = jest.fn(async (reason: string) => ({ subject: 'Betreff', text: `Mail: ${reason}`, deliveryConfigured: true }));
  const onSubmit = jest.fn().mockRejectedValueOnce(new Error('Nicht mehr offen.'));
  render(<ModerationDecisionForm confirmLabel="Entfernen" disabled={false} onCancel={jest.fn()} onPreview={onPreview} onSubmit={onSubmit} />);

  fireEvent.changeText(input(), 'zu kurz');
  fireEvent.press(screen.getByText('E-Mail prüfen'));
  expect(onPreview).not.toHaveBeenCalled();
  expect(screen.queryByText('Entfernen')).toBeNull();

  fireEvent.changeText(input(), REASON);
  fireEvent.press(screen.getByText('E-Mail prüfen'));
  await screen.findByText(`Mail: ${REASON}`);
  // Changing the reason requires a new preview; the text is kept.
  fireEvent.press(screen.getByText('Begründung ändern'));
  expect(screen.queryByText('Entfernen')).toBeNull();
  expect(input().props.value).toBe(REASON);

  fireEvent.press(screen.getByText('E-Mail prüfen'));
  fireEvent.press(await screen.findByText('Entfernen'));
  await screen.findByText('Nicht mehr offen.');
  expect(onSubmit).toHaveBeenCalledWith(REASON);
});

test('only undelivered mails can be sent again', async () => {
  const base = { targetUser: 'u', measure: 'account_moderated', reason: REASON, decidedAt: '2026-12-22T10:00:00Z', attempts: 1 };
  const failed = { ...base, ID: '1', deliveryStatus: 'failed', deliveryError: 'no_verified_address' };
  const onRetry = jest.fn();
  render(<ModerationDecisionList disabled={false} onRetry={onRetry} decisions={[
    failed, { ...base, ID: '2', deliveryStatus: 'sent' }, { ...base, ID: '3', deliveryStatus: 'pending' }]} />);
  expect(screen.getByText(/fehlgeschlagen\. Zum Konto gibt es keine verifizierte/)).toBeTruthy();
  fireEvent.press(screen.getByText('E-Mail erneut senden'));
  await waitFor(() => expect(onRetry).toHaveBeenCalledWith(failed));
});
