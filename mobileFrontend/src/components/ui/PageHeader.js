import React from 'react';
import { Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import theme from '../../styles/theme';

// The navy band spans the screen; its inner content aligns with the same
// maximum-width container as the page body. Keep the header outside that body.
export function PageHeader({ title, subtitle, children, onBack, backLabel = 'Go back', onClose, closeLabel = 'Close' }) {
  const { width, fontScale } = useWindowDimensions();
  const stacked = Boolean(children) && width < 620 * Math.max(1, fontScale);
  return (
    <View testID="page-header" style={styles.band}>
      <View style={[styles.inner, stacked && styles.innerStacked]}>
        <View style={[styles.identity, stacked && styles.identityStacked]}>
          {onBack ? <HeaderIconButton icon="arrow-back" label={backLabel} onPress={onBack} /> : null}
          <View style={styles.copy}>
            <Text accessibilityRole="header" style={styles.title}>{title}</Text>
            {subtitle ? <Text style={styles.subtitle}>{subtitle}</Text> : null}
          </View>
          {onClose ? <HeaderIconButton icon="close" label={closeLabel} onPress={onClose} /> : null}
        </View>
        {children ? <View style={[styles.actions, stacked && styles.actionsStacked]}>{children}</View> : null}
      </View>
    </View>
  );
}

function HeaderIconButton({ icon, label, onPress }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={({ pressed }) => [styles.iconAction, pressed && styles.pressed]}>
      <MaterialIcons name={icon} size={22} color={theme.colors.onPrimary} accessible={false} />
    </Pressable>
  );
}

export function PageHeaderAction({ icon, label, accessibilityLabel = label, onPress, disabled = false, busy = false }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled, busy }}
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [styles.action, disabled && styles.disabled, pressed && styles.pressed]}
    >
      <MaterialIcons name={icon} size={20} color={theme.colors.primary} accessible={false} />
      <Text style={styles.actionLabel}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  band: { width: '100%', alignSelf: 'stretch', backgroundColor: theme.colors.primary, flexShrink: 0 },
  inner: { width: '100%', maxWidth: theme.layout.maxContentWidth, alignSelf: 'center', minHeight: 88, paddingHorizontal: theme.spacing.lg, paddingVertical: theme.spacing.md, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: theme.spacing.md },
  innerStacked: { flexDirection: 'column', alignItems: 'stretch' },
  copy: { flex: 1, minWidth: 0 },
  identity: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: theme.spacing.md },
  identityStacked: { flex: 0 },
  iconAction: { width: 48, height: 48, flexShrink: 0, alignItems: 'center', justifyContent: 'center', borderRadius: 10, backgroundColor: theme.colors.onPrimaryOverlay },
  title: { color: theme.colors.onPrimary, fontSize: theme.fontSize['2xl'], lineHeight: 30, fontWeight: theme.fontWeight.bold },
  subtitle: { color: theme.colors.onPrimaryMuted, fontSize: theme.fontSize.sm, lineHeight: 20, marginTop: theme.spacing.xs },
  actions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'flex-end', gap: theme.spacing.sm, maxWidth: '55%', flexShrink: 1 },
  actionsStacked: { maxWidth: '100%', justifyContent: 'flex-start' },
  action: { minHeight: 48, maxWidth: '100%', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: theme.spacing.xs, paddingHorizontal: theme.spacing.md, paddingVertical: theme.spacing.sm, borderRadius: 10, backgroundColor: theme.colors.surface },
  actionLabel: { color: theme.colors.primary, fontSize: theme.fontSize.sm, fontWeight: theme.fontWeight.semibold, flexShrink: 1 },
  disabled: { opacity: 0.6 },
  pressed: { opacity: 0.78 },
});
