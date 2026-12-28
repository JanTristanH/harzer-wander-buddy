import { DialogBackdrop, dialogSurface } from '@/components/ui/dialog-backdrop';
import { Design } from '@/constants/theme';
import { themedStyles, useTheme } from '@/hooks/use-theme';
import Feather from '@expo/vector-icons/Feather';
import React, { useEffect, useRef, useState } from 'react';
import { Animated, Easing, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions, type ViewInstance } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

type OverflowAction = {
  key: string;
  label: string;
  icon: React.ComponentProps<typeof Feather>['name'];
  onPress: () => void;
  disabled?: boolean;
};

type DetailOverflowMenuProps = {
  actions: OverflowAction[];
};

const MENU_MARGIN = 12;

export function DetailOverflowMenu({ actions }: DetailOverflowMenuProps) {
  const colors = useTheme();
  const styles = useStyles();
  const trigger = useRef<ViewInstance>(null);
  const [anchor, setAnchor] = useState<{ bottom: number; right: number } | null>(null);
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const reducedMotion = useReducedMotion();
  const scale = useRef(new Animated.Value(1)).current;

  function closeMenu() {
    setAnchor(null);
  }

  function openMenu() {
    trigger.current?.measureInWindow((x, y, buttonWidth, buttonHeight) => {
      scale.setValue(reducedMotion ? 1 : 0.94);
      setAnchor({ bottom: y + buttonHeight, right: x + buttonWidth });
    });
  }

  useEffect(() => {
    if (!anchor || reducedMotion) return;
    const opening = Animated.timing(scale, {
      toValue: 1,
      duration: 160,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: Platform.OS !== 'web',
    });
    opening.start();
    return () => opening.stop();
  }, [anchor, reducedMotion, scale]);

  if (actions.length === 0) {
    return null;
  }

  const menuWidth = Math.min(256, width - 2 * MENU_MARGIN);
  const bottomLimit = height - Math.max(insets.bottom, MENU_MARGIN);
  const top = Math.max(insets.top + MENU_MARGIN, Math.min((anchor?.bottom ?? 0) + 6, bottomLimit - 120));
  const right = Math.max(MENU_MARGIN, Math.min(width - (anchor?.right ?? width), width - menuWidth - MENU_MARGIN));

  return (
    <>
      <Pressable
        ref={trigger}
        accessibilityRole="button"
        accessibilityLabel="Aktionen"
        accessibilityState={{ expanded: anchor !== null }}
        aria-expanded={anchor !== null}
        aria-haspopup={Platform.OS === 'web' ? 'dialog' : undefined}
        hitSlop={10}
        onPress={openMenu}
        style={({ pressed }) => [
          styles.overflowHeaderButton,
          pressed && styles.headerButtonPressed,
          pressed && !reducedMotion && styles.pressedScale,
        ]}>
        <Feather color={colors.ink('#2e3a2e')} name="more-vertical" size={16} />
      </Pressable>

      <Modal accessibilityLabel="Aktionen" onRequestClose={closeMenu} transparent visible={anchor !== null}>
        <View style={styles.overflowModalBackdrop}>
          <DialogBackdrop popover />
          <View onStartShouldSetResponder={() => true} onResponderRelease={closeMenu} style={StyleSheet.absoluteFill} />
          <Animated.View
            accessibilityViewIsModal
            onAccessibilityEscape={closeMenu}
            style={[
              styles.overflowPopover,
              { top, right, width: menuWidth, maxHeight: bottomLimit - top, transform: [{ scale }] },
            ]}>
            <ScrollView contentContainerStyle={styles.overflowContent}>
              <Text style={styles.overflowTitle}>Aktionen</Text>
              {actions.map((action) => (
                <Pressable
                  key={action.key}
                  accessibilityLabel={action.label}
                  accessibilityRole="button"
                  accessibilityState={{ disabled: !!action.disabled }}
                  disabled={action.disabled}
                  onAccessibilityEscape={closeMenu}
                  onPress={() => {
                    closeMenu();
                    action.onPress();
                  }}
                  style={({ pressed }) => [
                    styles.overflowActionButton,
                    action.disabled && styles.overflowActionButtonDisabled,
                    pressed && !action.disabled && styles.headerButtonPressed,
                  ]}>
                  <Feather color={action.disabled ? colors.ink('#98a398') : colors.ink('#2e6b4b')} name={action.icon} size={15} />
                  <Text
                    style={[
                      styles.overflowActionLabel,
                      action.disabled && styles.overflowActionLabelDisabled,
                    ]}>
                    {action.label}
                  </Text>
                </Pressable>
              ))}
            </ScrollView>
          </Animated.View>
        </View>
      </Modal>
    </>
  );
}

const useStyles = themedStyles((colors) => ({
  overflowHeaderButton: {
    width: Design.touch,
    height: Design.touch,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.line('rgba(20, 30, 20, 0.10)'),
    backgroundColor: colors.fill('#eef4ee'),
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#141e14',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.08,
    shadowRadius: 10,
    elevation: 3,
  },
  headerButtonPressed: {
    backgroundColor: colors.fill('#dde9de'),
    borderTopColor: colors.line('rgba(255, 255, 255, 0.75)'),
  },
  pressedScale: {
    transform: [{ scale: 0.94 }],
  },
  overflowModalBackdrop: {
    flex: 1,
  },
  overflowPopover: {
    position: 'absolute',
    transformOrigin: 'right top',
    borderRadius: 22,
    borderWidth: 1,
    borderColor: colors.line('rgba(20, 30, 20, 0.10)'),
    ...dialogSurface(colors),
    ...Platform.select({
      web: { boxShadow: '0 1px 3px rgba(20,30,20,0.10), 0 6px 12px rgba(20,30,20,0.10), 0 16px 26px rgba(20,30,20,0.09)' },
      default: { shadowColor: '#141e14', shadowOffset: { width: 0, height: 8 }, shadowOpacity: 0.16, shadowRadius: 16, elevation: 6 },
    }),
  },
  overflowContent: {
    padding: 11,
    gap: 10,
  },
  overflowTitle: {
    color: colors.app.text,
    fontSize: 16,
    lineHeight: 20,
    fontWeight: '700',
  },
  overflowActionButton: {
    minHeight: Design.touch,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: 'transparent',
    paddingHorizontal: 12,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: colors.fill('#eef7f0'),
  },
  overflowActionButtonDisabled: {
    backgroundColor: colors.fill('#f1f4f1'),
  },
  overflowActionLabel: {
    flexShrink: 1,
    color: colors.ink('#1e2a1e'),
    fontSize: 13,
    lineHeight: 16,
    fontWeight: '600',
  },
  overflowActionLabelDisabled: {
    color: colors.ink('#98a398'),
  },
}));
