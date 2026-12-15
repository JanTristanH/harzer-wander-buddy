import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { Animated, Text, View } from 'react-native';
import { MotionButton, useStepMotion } from '@/components/ui/motion';
import { MotionPreference } from '@/hooks/motion-preference';
import { resistedOffset } from '@/hooks/use-carousel-edge';

afterEach(() => jest.restoreAllMocks());

it('dampens pulls symmetrically and limits their range', () => {
  expect(resistedOffset(0)).toBe(0);
  expect(resistedOffset(-64)).toBe(-resistedOffset(64));
  expect(resistedOffset(128)).toBeLessThan(2 * resistedOffset(64));
  expect(resistedOffset(10000)).toBeLessThan(64);
});

it('animates pressure only when motion is enabled', () => {
  const timing = jest.spyOn(Animated, 'timing');
  const button = <MotionButton onPressIn={jest.fn()} onPressOut={jest.fn()} accessibilityLabel="Weiter"><Text>Weiter</Text></MotionButton>;
  const view = render(<MotionPreference.Provider value={true}><View>{button}</View></MotionPreference.Provider>);
  fireEvent(screen.getByLabelText('Weiter'), 'pressIn', {});
  expect(timing).not.toHaveBeenCalled();
  view.rerender(<MotionPreference.Provider value={false}><View>{button}</View></MotionPreference.Provider>);
  fireEvent(screen.getByLabelText('Weiter'), 'pressIn', {});
  expect(timing).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ toValue: 0.97, duration: 100 }));
  fireEvent(screen.getByLabelText('Weiter'), 'pressOut', {});
  expect(timing).toHaveBeenLastCalledWith(expect.anything(), expect.objectContaining({ toValue: 1, duration: 150 }));
});

it('starts forward and backward steps on opposite sides', () => {
  const position = jest.spyOn(Animated.Value.prototype, 'setValue');
  function Step({ index }: { index: number }) {
    return <Animated.View style={useStepMotion(index)} />;
  }
  const step = (index: number) => <MotionPreference.Provider value={false}><Step index={index} /></MotionPreference.Provider>;
  const view = render(step(1));
  view.rerender(step(2));
  expect(position).toHaveBeenCalledWith(28);
  view.rerender(step(1));
  expect(position).toHaveBeenCalledWith(-28);
});
