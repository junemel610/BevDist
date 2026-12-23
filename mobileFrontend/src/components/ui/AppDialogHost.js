import React, { useEffect, useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import theme from '../../styles/theme';

export function AppDialogHost() {
  const [dialog, setDialog] = useState(null);

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const handleDialog = event => setDialog(event.detail);
    window.addEventListener('bevdist:dialog', handleDialog);
    return () => window.removeEventListener('bevdist:dialog', handleDialog);
  }, []);

  const close = confirmed => {
    dialog?.resolve?.(confirmed);
    setDialog(null);
  };
  const isAlert = dialog?.type === 'alert';

  return (
    <Modal visible={Boolean(dialog)} transparent animationType="fade" onRequestClose={() => close(false)}>
      <View style={styles.backdrop}>
        <View style={styles.dialog} accessibilityViewIsModal accessibilityRole="alertdialog" accessibilityLabel={dialog?.title}>
          <Text accessibilityRole="header" style={styles.title}>{dialog?.title}</Text>
          <Text style={styles.message}>{dialog?.message}</Text>
          <View style={styles.actions}>
            {!isAlert && (
              <Pressable onPress={() => close(false)} accessibilityRole="button" style={({ pressed }) => [styles.cancelButton, pressed && styles.pressed]}>
                <Text style={styles.cancelText}>Cancel</Text>
              </Pressable>
            )}
            <Pressable
              onPress={() => close(!isAlert)}
              accessibilityRole="button"
              style={({ pressed }) => [styles.confirmButton, dialog?.destructive && styles.destructiveButton, pressed && styles.pressed]}
            >
              <Text style={styles.confirmText}>{isAlert ? 'Got it' : dialog?.confirmLabel || 'Confirm'}</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: theme.spacing.lg, backgroundColor: theme.colors.overlay },
  dialog: { width: '100%', maxWidth: 440, padding: theme.spacing.lg, borderRadius: 16, backgroundColor: theme.colors.surface, elevation: 8 },
  title: { color: theme.colors.text, fontSize: theme.fontSize.lg, fontWeight: theme.fontWeight.bold },
  message: { color: theme.colors.textLight, fontSize: theme.fontSize.sm, lineHeight: 22, marginTop: theme.spacing.sm },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', flexWrap: 'wrap', gap: theme.spacing.sm, marginTop: theme.spacing.lg },
  cancelButton: { minHeight: 44, justifyContent: 'center', paddingHorizontal: theme.spacing.md, borderWidth: 1, borderColor: theme.colors.border, borderRadius: 9 },
  cancelText: { color: theme.colors.text, fontSize: theme.fontSize.sm, fontWeight: theme.fontWeight.semibold },
  confirmButton: { minHeight: 44, justifyContent: 'center', paddingHorizontal: theme.spacing.md, borderRadius: 9, backgroundColor: theme.colors.primary },
  destructiveButton: { backgroundColor: theme.colors.danger },
  confirmText: { color: theme.colors.onPrimary, fontSize: theme.fontSize.sm, fontWeight: theme.fontWeight.bold },
  pressed: { opacity: 0.78 },
});
