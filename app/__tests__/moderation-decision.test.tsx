import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import React from 'react';

import { ModerationDecisionForm, ModerationDecisionList, RestrictedProfileList } from '@/components/moderation-decision';

const REASON = 'Der Profilname beleidigt eine andere Person.';
const input = () => screen.getByLabelText('Begründung für die betroffene Person');

test('the decision needs a reason and a preview of exactly this reason', async () => {
  const onPreview = jest.fn(async (reason: string) => ({ subject: 'Betreff', text: `Mail: ${reason}`, deliveryConfigured: true }));
  const onSubmit = jest.fn().mockRejectedValueOnce(new Error('Nicht mehr offen.'));
  await render(<ModerationDecisionForm confirmLabel="Entfernen" disabled={false} onCancel={jest.fn()} onPreview={onPreview} onSubmit={onSubmit} />);

  await fireEvent.changeText(input(), 'zu kurz');
  await fireEvent.press(screen.getByText('E-Mail prüfen'));
  expect(onPreview).not.toHaveBeenCalled();
  expect(screen.queryByText('Entfernen')).toBeNull();

  await fireEvent.changeText(input(), REASON);
  await fireEvent.press(screen.getByText('E-Mail prüfen'));
  await screen.findByText(`Mail: ${REASON}`);
  // Changing the reason requires a new preview; the text is kept.
  await fireEvent.press(screen.getByText('Begründung ändern'));
  expect(screen.queryByText('Entfernen')).toBeNull();
  expect(input().props.value).toBe(REASON);

  await fireEvent.press(screen.getByText('E-Mail prüfen'));
  await fireEvent.press(await screen.findByText('Entfernen'));
  await screen.findByText('Nicht mehr offen.');
  expect(onSubmit).toHaveBeenCalledWith(REASON);
});

test('only undelivered mails can be sent again', async () => {
  const base = { targetUser: 'u', measure: 'account_moderated', reason: REASON, decidedAt: '2026-12-22T10:00:00Z', attempts: 1 };
  const failed = { ...base, ID: '1', deliveryStatus: 'failed', deliveryError: 'no_verified_address' };
  const onRetry = jest.fn();
  await render(<ModerationDecisionList disabled={false} onRetry={onRetry} decisions={[
    failed, { ...base, ID: '2', deliveryStatus: 'sent' }, { ...base, ID: '3', deliveryStatus: 'pending' }]} />);
  expect(screen.getByText(/fehlgeschlagen\. Zum Konto gibt es keine verifizierte/)).toBeTruthy();
  await fireEvent.press(screen.getByText('E-Mail erneut senden'));
  await waitFor(() => expect(onRetry).toHaveBeenCalledWith(failed));
});

test('the list says what a repeated moderation really did', async () => {
  const base = { targetUser: 'u', measure: 'account_moderated', decidedAt: '2026-12-22T10:00:00Z', attempts: 1, deliveryStatus: 'sent' };
  await render(<ModerationDecisionList disabled={false} onRetry={jest.fn()} decisions={[
    { ...base, ID: '1', affected: 'Profilname' }, { ...base, ID: '2', affected: '', restrictionExisted: true },
    { ...base, ID: '3', measure: 'restriction_lifted', deliveryStatus: 'not_required' },
    { ...base, ID: '4', affected: 'Profilname', deliveryStatus: 'superseded' }]} />);
  expect(screen.getAllByText('Inhalte entfernt, Veröffentlichungen gesperrt')).toHaveLength(2);
  expect(screen.getByText('Keine Inhalte entfernt, Sperre bestand bereits')).toBeTruthy();
  expect(screen.getByText('Sperre aufgehoben')).toBeTruthy();
  expect(screen.getByText(/nicht mehr gesendet/)).toBeTruthy();
  expect(screen.queryByText('E-Mail erneut senden')).toBeNull();
});

test('lifting a restriction needs a reason and keeps it after an error', async () => {
  const profile = { ID: 'u', name: 'Profil moderiert', email: 'u@example.org' };
  const onLift = jest.fn().mockRejectedValueOnce(new Error('Nicht mehr gesperrt.'));
  await render(<RestrictedProfileList profiles={[profile]} disabled={false} onLift={onLift} />);
  await fireEvent.press(screen.getByText('Sperre aufheben'));
  const reason = screen.getByLabelText('Begründung für die Aufhebung');
  await fireEvent.changeText(reason, 'zu kurz');
  await fireEvent.press(screen.getByText('Aufhebung bestätigen'));
  expect(onLift).not.toHaveBeenCalled();
  await fireEvent.changeText(reason, 'Die Beschwerde war berechtigt.');
  await fireEvent.press(screen.getByText('Aufhebung bestätigen'));
  await screen.findByText('Nicht mehr gesperrt.');
  expect(onLift).toHaveBeenCalledWith(profile, 'Die Beschwerde war berechtigt.');
  expect(screen.getByLabelText('Begründung für die Aufhebung').props.value).toBe('Die Beschwerde war berechtigt.');
});
