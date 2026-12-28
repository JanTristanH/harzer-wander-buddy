import { showMessage } from '@/lib/confirm-action';

jest.mock('react-native', () => ({ Platform: { OS: 'web' } }));
jest.mock('@/lib/haptics-preferences', () => ({ triggerHaptic: jest.fn() }));

test('the web admin returns to the list after acknowledging a successful save', () => {
  const previous = window.alert;
  const back = jest.fn();
  try {
    window.alert = jest.fn(() => { expect(back).not.toHaveBeenCalled(); });
    showMessage('Gespeichert', 'Parkplatz wurde aktualisiert.', back);
    expect(window.alert).toHaveBeenCalledWith('Gespeichert\n\nParkplatz wurde aktualisiert.');
    expect(back).toHaveBeenCalledTimes(1);
  } finally {
    window.alert = previous;
  }
});
