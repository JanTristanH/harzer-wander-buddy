import { Alert, Platform } from 'react-native';

import { triggerHaptic } from '@/lib/haptics-preferences';

type ConfirmActionOptions = {
  title: string;
  message: string;
  confirmText: string;
  cancelText?: string;
  destructive?: boolean;
  onConfirm: () => void;
};

export function confirmAction({
  title,
  message,
  confirmText,
  cancelText = 'Abbrechen',
  destructive = false,
  onConfirm,
}: ConfirmActionOptions) {
  if (Platform.OS === 'web') {
    if (window.confirm(`${title}\n\n${message}`)) {
      onConfirm();
    }
    return;
  }

  Alert.alert(title, message, [
    {
      text: cancelText,
      style: 'cancel',
    },
    {
      text: confirmText,
      style: destructive ? 'destructive' : 'default',
      onPress: () => {
        if (destructive) void triggerHaptic('deleteConfirmed');
        onConfirm();
      },
    },
  ]);
}

/** Alert.alert does nothing on the web. */
export function showMessage(title: string, message: string, onAcknowledge?: () => void) {
  if (Platform.OS === 'web') {
    window.alert(`${title}\n\n${message}`);
    onAcknowledge?.();
    return;
  }

  if (onAcknowledge) {
    Alert.alert(title, message, [{ text: 'OK', onPress: onAcknowledge }]);
  } else {
    Alert.alert(title, message);
  }
}
