import React, { useState } from 'react';
import { KeyboardAvoidingView, Platform, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { useApp } from '../../context/AppContext';
import { PAYMENT_METHOD } from '../../types';
import { allocateAccountPayment, groupOpenCustomerBalances, getSplitPaymentInput } from './customerAccounts';
import { confirmAction } from '../../utils/confirmAction';
import theme from '../../styles/theme';
import { PesoInput } from '../ui/PesoInput';

const SPLIT = 'Split Payment';
const peso = value => `₱${Number(value || 0).toLocaleString('en-PH', { maximumFractionDigits: 2 })}`;

export function CustomerPaymentModal({ customerId, invoiceNumber, onClose, onSaved }) {
  const { balances, orders, recordCustomerPayment, recordSplitCustomerPayment } = useApp();
  const [amount, setAmount] = useState('0');
  const [method, setMethod] = useState(PAYMENT_METHOD.CASH);
  const [error, setError] = useState('');
  const [splitAmounts, setSplitAmounts] = useState({});
  const account = groupOpenCustomerBalances(balances, orders).find(row => row.customerId === customerId);
  if (!account) return null;
  const split = method === SPLIT;
  const splitInput = getSplitPaymentInput(splitAmounts);
  const eligibleBalances = account.balances.filter(balance => balance.deliveryStatus === 'delivered');
  const total = split ? splitInput.total : Number(amount);
  const breakdown = allocateAccountPayment(eligibleBalances, orders, total);
  const remaining = Math.max(0, Math.round((account.outstanding - breakdown.applied) * 100) / 100);
  const valid = (split ? splitInput.valid : /^\d+(\.\d{1,2})?$/.test(amount) && total <= 9999999999.99) && breakdown.valid;
  const save = () => {
    if (!valid) {
      setError(split ? splitInput.error || 'No dispatched invoice is available for payment.' : 'Enter an amount above ₱0, with up to two decimal places.');
      return;
    }
    const description = split ? splitInput.payments.map(p => `${p.method}: ${peso(p.amountReceived)}`).join(' · ') : `${peso(amount)} by ${method}`;
    confirmAction({
      title: 'Record this payment?',
      message: `${description} for ${account.customerName}. Oldest invoices are paid first; extra payment becomes customer credit. Remaining balance: ${peso(remaining)}.`,
      confirmLabel: 'Record payment',
      onConfirm: async () => {
        const result = split
          ? await recordSplitCustomerPayment({ id: customerId }, splitInput.payments)
          : await recordCustomerPayment({ id: customerId }, Number(amount), method);
        onClose();
        onSaved?.(result.excess > 0 ? `${peso(result.applied)} applied · ${peso(result.excess)} saved as credit` : `${peso(result.applied)} payment recorded`);
      },
    });
  };
  return <Modal visible transparent animationType="fade" onRequestClose={onClose}>
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={styles.backdrop}><View style={styles.dialog}>
      <View style={styles.heading}><View style={styles.grow}>
        <Text style={styles.title}>Record payment</Text>
        <Text style={styles.help}>{invoiceNumber ? `Opened from ${invoiceNumber}` : account.customerName}</Text>
      </View><Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Close payment form" style={styles.close}><MaterialIcons name="close" size={24} color={theme.colors.text} /></Pressable></View>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.body}>
        <Text style={styles.customer}>{account.customerName}</Text>
        <Text style={styles.help}>Total outstanding: {peso(account.outstanding)}</Text>
        <Text style={styles.help}>Payment covers the customer’s oldest dispatched invoices first. Undispatched invoices are not eligible yet.</Text>
        <View style={styles.sectionDivider} />
        <Text style={styles.label}>Payment method</Text>
        <View style={styles.methods}>{[...Object.values(PAYMENT_METHOD), SPLIT].map(option => <Pressable key={option} onPress={() => { setMethod(option); setError(''); }} accessibilityRole="radio" accessibilityState={{ checked: method === option }} aria-checked={method === option} style={[styles.method, method === option && styles.selected]}>
          <MaterialIcons name={method === option ? 'radio-button-checked' : 'radio-button-unchecked'} size={18} color={theme.colors.primary} />
          <Text style={styles.copy}>{option}</Text>
        </Pressable>)}</View>
        {split ? <>
          {Object.values(PAYMENT_METHOD).map(option => <View key={option} style={styles.splitField}>
            <Text style={styles.label}>{option}</Text>
            <PesoInput value={splitAmounts[option] ?? ''} onChangeText={value => { setSplitAmounts(previous => ({ ...previous, [option]: value })); setError(''); }} placeholder="0"
              selectTextOnFocus keyboardType="decimal-pad" accessibilityLabel={`${option} amount in pesos`} style={styles.input} />
          </View>)}
          <View style={styles.line}><Text style={styles.label}>Total received</Text><Text style={styles.label}>{peso(splitInput.total)}</Text></View>
        </> : <>
          <Text style={styles.label}>Payment received</Text>
          <PesoInput value={amount} onChangeText={value => { setAmount(value); setError(''); }} selectTextOnFocus keyboardType="decimal-pad" accessibilityLabel="Payment received in pesos" placeholderTextColor={theme.colors.placeholder} style={styles.input} />
        </>}
        <View style={styles.sectionDivider} />
        <Text style={styles.label}>Invoices paid first</Text>
        {eligibleBalances.map(balance => <View key={balance.id} style={styles.line}><Text style={styles.copy}>{balance.invoiceNumber}</Text><Text style={styles.copy}>{peso(balance.remainingBalance)} due</Text></View>)}
        {valid && <View style={styles.breakdown}><Text style={styles.label}>This payment will apply</Text>
          {breakdown.allocations.map(row => <View key={row.balanceId} style={styles.line}><Text style={styles.copy}>{row.invoiceNumber}</Text><Text style={styles.copy}>{peso(row.amount)}</Text></View>)}
          <View style={styles.line}><Text style={styles.label}>Remaining after payment</Text><Text style={styles.label}>{peso(remaining)}</Text></View>
          {breakdown.excess > 0 && <Text style={styles.copy}>Customer credit: {peso(breakdown.excess)}</Text>}
        </View>}
        {!!error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
      </ScrollView>
      <Pressable onPress={save} accessibilityRole="button" style={styles.save}><Text style={styles.saveText}>Record payment</Text></Pressable>
    </View></KeyboardAvoidingView>
  </Modal>;
}
const styles = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: 'center', padding: 16, backgroundColor: theme.colors.overlay },
  dialog: { width: '100%', maxWidth: 560, maxHeight: '90%', alignSelf: 'center', padding: 20, borderRadius: 16, backgroundColor: theme.colors.surface, gap: 16 },
  heading: { flexDirection: 'row', alignItems: 'center', gap: 8 }, grow: { flex: 1 },
  title: { fontSize: 22, fontWeight: '700', color: theme.colors.text }, customer: { fontSize: 18, fontWeight: '600', color: theme.colors.text },
  help: { color: theme.colors.textLight, fontSize: 15, lineHeight: 22 }, body: { gap: 12 },
  label: { fontSize: 16, fontWeight: '600', color: theme.colors.text }, copy: { color: theme.colors.text, fontSize: 15, flexShrink: 1 },
  close: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  methods: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 }, method: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 48, paddingHorizontal: 12, borderWidth: 1, borderColor: theme.colors.border, borderRadius: 10 },
  splitField: { gap: 6 },
  sectionDivider: { height: StyleSheet.hairlineWidth, backgroundColor: theme.colors.border, marginVertical: 2 },
  selected: { borderColor: theme.colors.primary, backgroundColor: theme.colors.primarySoft },
  input: { minHeight: 54, borderWidth: 1, borderColor: theme.colors.border, borderRadius: 10, paddingHorizontal: 12, fontSize: 20, color: theme.colors.text },
  line: { flexDirection: 'row', justifyContent: 'space-between', gap: 12 }, breakdown: { padding: 12, gap: 10, backgroundColor: theme.colors.primarySoft, borderRadius: 10 },
  error: { color: theme.colors.danger, fontSize: 15 }, save: { minHeight: 52, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.colors.primary, borderRadius: 10 },
  saveText: { color: theme.colors.onPrimary, fontSize: 16, fontWeight: '600' },
});
