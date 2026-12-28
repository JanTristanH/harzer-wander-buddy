import { OnImage } from '@/constants/theme';
import { themedStyles } from '@/hooks/use-theme';
import React, { useEffect, useRef } from 'react';
import { DialogCard } from '@/components/ui/motion';
import { AccessibilityInfo, Platform, Animated, Text, View } from 'react-native';

type StampingSuccessToastProps = {
  message: string;
  onHide: () => void;
  topOffset: number;
  visible: boolean;
  durationMs?: number;
};

export function StampingSuccessToast({
  message,
  onHide,
  topOffset,
  visible,
  durationMs = 2400,
}: StampingSuccessToastProps) {
  const styles = useStyles();
  const progress = useRef(new Animated.Value(1)).current;
  const hideTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onHideRef = useRef(onHide);

  useEffect(() => {
    if (visible && Platform.OS !== 'web') AccessibilityInfo.announceForAccessibility(message);
  }, [message, visible]);

  useEffect(() => {
    onHideRef.current = onHide;
  }, [onHide]);

  useEffect(() => {
    if (!visible) {
      progress.stopAnimation();
      progress.setValue(1);
      if (hideTimeoutRef.current) {
        clearTimeout(hideTimeoutRef.current);
        hideTimeoutRef.current = null;
      }
      return;
    }

    progress.setValue(1);
    Animated.timing(progress, {
      toValue: 0,
      duration: durationMs,
      useNativeDriver: false,
    }).start();

    hideTimeoutRef.current = setTimeout(() => {
      hideTimeoutRef.current = null;
      onHideRef.current();
    }, durationMs);

    return () => {
      progress.stopAnimation();
      if (hideTimeoutRef.current) {
        clearTimeout(hideTimeoutRef.current);
        hideTimeoutRef.current = null;
      }
    };
  }, [durationMs, progress, visible]);

  if (!visible) {
    return null;
  }

  return (
    <View accessibilityLiveRegion="polite" pointerEvents="none" style={[styles.container, { top: topOffset }]}>
      <DialogCard style={styles.toast}>
        <Text style={styles.message}>{message}</Text>
        <View style={styles.timerTrack}>
          <Animated.View
            style={[
              styles.timerBar,
              {
                width: progress.interpolate({
                  inputRange: [0, 1],
                  outputRange: ['0%', '100%'],
                }),
              },
            ]}
          />
        </View>
      </DialogCard>
    </View>
  );
}

const useStyles = themedStyles((colors) => ({
  container: {
    position: 'absolute',
    left: 16,
    right: 16,
    zIndex: 40,
  },
  toast: {
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingTop: 12,
    paddingBottom: 10,
    backgroundColor: 'rgba(36, 56, 41, 0.96)',
    shadowColor: '#141e14',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.18,
    shadowRadius: 20,
    elevation: 6,
  },
  message: {
    color: OnImage,
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '600',
  },
  timerTrack: {
    marginTop: 8,
    height: 3,
    borderRadius: 999,
    backgroundColor: 'rgba(245, 243, 238, 0.24)',
    overflow: 'hidden',
  },
  timerBar: {
    height: '100%',
    borderRadius: 999,
    backgroundColor: OnImage,
  },
}));
