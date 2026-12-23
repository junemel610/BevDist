import { Alert, Platform } from 'react-native';

function requestWebDialog(detail) {
  return new Promise(resolve => {
    if (typeof window === 'undefined' || typeof CustomEvent === 'undefined') {
      resolve(false);
      return;
    }
    window.dispatchEvent(new CustomEvent('bevdist:dialog', { detail: { ...detail, resolve } }));
  });
}

export function showAppAlert(title, message) {
  if (Platform.OS === 'web') void requestWebDialog({ type: 'alert', title, message });
  else Alert.alert(title, message);
}

export function confirmAction({ title, message, confirmLabel = 'Confirm', destructive = false, onConfirm }) {
  const run = async () => {
    try { await onConfirm(); }
    catch (error) {
      const message = error.response?.data?.error || error.message || 'Could not save. Please try again.';
      showAppAlert('Could not save', message);
    }
  };
  if (Platform.OS === 'web') {
    void requestWebDialog({ type: 'confirm', title, message, confirmLabel, destructive })
      .then(confirmed => { if (confirmed) void run(); });
    return;
  }

  Alert.alert(title, message, [
    { text: 'Go back', style: 'cancel' },
    { text: confirmLabel, style: destructive ? 'destructive' : 'default', onPress: run },
  ]);
}
