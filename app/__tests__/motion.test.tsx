import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { Animated, Text, View } from 'react-native';
import { DialogCard, MotionButton, useStepMotion } from '@/components/ui/motion';
import { ConfirmPulse } from '@/components/ui/feedback';
import { MotionPreference } from '@/hooks/motion-preference';
import { resistedOffset } from '@/hooks/use-carousel-edge';

afterEach(() => jest.restoreAllMocks());

it('dampens pulls symmetrically and limits their range', () => {
  expect(resistedOffset(0)).toBe(0);
  expect(resistedOffset(-64)).toBe(-resistedOffset(64));
  expect(resistedOffset(128)).toBeLessThan(2 * resistedOffset(64));
  expect(resistedOffset(10000)).toBeLessThan(64);
});

it('animates pressure only when motion is enabled', async () => {
  const timing = jest.spyOn(Animated, 'timing');
  const button = <MotionButton onPressIn={jest.fn()} onPressOut={jest.fn()} accessibilityLabel="Weiter"><Text>Weiter</Text></MotionButton>;
  const view = await render(<MotionPreference.Provider value={true}><View>{button}</View></MotionPreference.Provider>);
  await fireEvent(screen.getByLabelText('Weiter'), 'pressIn', {});
  expect(timing).not.toHaveBeenCalled();
  await view.rerender(<MotionPreference.Provider value={false}><View>{button}</View></MotionPreference.Provider>);
  await fireEvent(screen.getByLabelText('Weiter'), 'pressIn', {});
  expect(timing).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ toValue: 0.97, duration: 100 }));
  await fireEvent(screen.getByLabelText('Weiter'), 'pressOut', {});
  expect(timing).toHaveBeenLastCalledWith(expect.anything(), expect.objectContaining({ toValue: 1, duration: 150 }));
});

it('starts forward and backward steps on opposite sides', async () => {
  const position = jest.spyOn(Animated.Value.prototype, 'setValue');
  function Step({ index }: { index: number }) {
    return <Animated.View style={useStepMotion(index)} />;
  }
  const step = (index: number) => <MotionPreference.Provider value={false}><Step index={index} /></MotionPreference.Provider>;
  const view = await render(step(1));
  await view.rerender(step(2));
  expect(position).toHaveBeenCalledWith(28);
  await view.rerender(step(1));
  expect(position).toHaveBeenCalledWith(-28);
});

it('pulses only when a state becomes confirmed, never on mount or when it is taken back', async () => {
  const sequence = jest.spyOn(Animated, 'sequence');
  const pulse = (value: boolean | number, reduced = false) => (
    <MotionPreference.Provider value={reduced}><ConfirmPulse value={value}><Text>Besucht</Text></ConfirmPulse></MotionPreference.Provider>
  );
  const view = await render(pulse(true));
  await view.rerender(pulse(false));
  expect(sequence).not.toHaveBeenCalled();
  await view.rerender(pulse(true));
  expect(sequence).toHaveBeenCalledTimes(1);
  await view.rerender(pulse(false, true));
  await view.rerender(pulse(true, true));
  expect(sequence).toHaveBeenCalledTimes(1);
});

it('fades dialogs in without the native driver and always ends visible', async () => {
  // Natively driven, dialogs with a focused field often stayed at the starting opacity 0 on iOS.
  const timing = jest.spyOn(Animated, 'timing');
  const dialog = (reduced: boolean) => (
    <MotionPreference.Provider value={reduced}><DialogCard testID="card"><Text>Neues Heft</Text></DialogCard></MotionPreference.Provider>
  );
  const view = await render(dialog(false));
  expect(timing).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ toValue: 1, useNativeDriver: false }));
  const card = () => screen.getByTestId('card', { includeHiddenElements: true });
  await waitFor(() => expect(card()).toHaveStyle({ opacity: 1 }));

  // Turning motion off while a dialog fades in must not leave it half visible.
  await view.unmount();
  const second = await render(dialog(false));
  expect(card()).not.toHaveStyle({ opacity: 1 });
  await second.rerender(dialog(true));
  await waitFor(() => expect(card()).toHaveStyle({ opacity: 1 }));
});
