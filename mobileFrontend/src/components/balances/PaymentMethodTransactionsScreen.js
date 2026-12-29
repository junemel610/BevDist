import React, { useMemo } from 'react';
import { FlatList, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { MaterialIcons } from '@expo/vector-icons';
import { useApp } from '../../context/AppContext';
import theme from '../../styles/theme';
import { PageHeader } from '../ui/PageHeader';
import { paymentMethodHistory } from './paymentMethodHistory';

const formatPeso = amount => `₱${Number(amount ?? 0).toLocaleString('en-PH', { maximumFractionDigits: 2 })}`;

export function PaymentMethodTransactionsScreen({ method, title, description, icon, emptyTitle, emptyDescription, onBack }) {
  const { payments, paymentTransactions, customers, orders } = useApp();
  const { transactions, totals } = useMemo(() => paymentMethodHistory(payments, paymentTransactions, customers, orders, method), [payments, paymentTransactions, customers, orders, method]);

  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={styles.container}>
      <PageHeader title={title} subtitle={description} onBack={onBack} backLabel="Back to balances" />
      <FlatList
        data={transactions}
        keyExtractor={item => item.id}
        contentContainerStyle={styles.list}
        ItemSeparatorComponent={() => <View style={styles.separator} />}
        ListHeaderComponent={(
          <View style={styles.header}>
            <View style={styles.summary}>
              <Summary label="Total Received" value={totals.received} />
              <Summary label="Invoice Payments" value={totals.applied} />
              <Summary label="Excess Payments" value={totals.excess} />
            </View>
          </View>
        )}
        renderItem={({ item }) => (
          <View style={styles.card}>
            <View style={styles.iconWrap}>
              <MaterialIcons name={icon} size={20} color={theme.colors.primary} accessible={false} />
            </View>
            <View style={styles.copy}>
              <Text style={styles.customer}>{item.customerName}</Text>
              <Text style={styles.meta}>{item.unallocated ? 'No invoice allocation' : item.invoiceNumber} · {item.date}</Text>
              {item.excess > 0 ? <Text style={styles.creditText}>{formatPeso(item.excess)} excess payment</Text> : null}
            </View>
            <View style={styles.amountColumn}>
              <Text style={styles.amount}>{formatPeso(item.unallocated ? item.amountReceived : item.amountApplied)}</Text>
              <Text style={styles.meta}>{item.unallocated ? 'Payment received' : 'Invoice payment'}</Text>
            </View>
          </View>
        )}
        ListEmptyComponent={(
          <View style={styles.empty}>
            <MaterialIcons name={icon} size={30} color={theme.colors.primary} accessible={false} />
            <Text style={styles.emptyTitle}>{emptyTitle}</Text>
            <Text style={styles.emptyDescription}>{emptyDescription}</Text>
          </View>
        )}
      />
    </SafeAreaView>
  );
}

function Summary({ label, value }) {
  return (
    <View style={styles.summaryItem} accessibilityLabel={`${label}: ${formatPeso(value)}`}>
      <Text style={styles.summaryLabel}>{label}</Text>
      <Text style={styles.summaryValue}>{formatPeso(value)}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: theme.colors.background },
  list: { width: '100%', maxWidth: theme.layout.maxContentWidth, alignSelf: 'center', padding: theme.spacing.lg, flexGrow: 1 },
  header: { gap: theme.spacing.sm, marginBottom: theme.spacing.md },
  summary: { flexDirection: 'row', gap: theme.spacing.sm, marginTop: theme.spacing.sm },
  summaryItem: { flex: 1, padding: theme.spacing.md, borderWidth: 1, borderColor: theme.colors.border, borderRadius: 10, backgroundColor: theme.colors.surface },
  summaryLabel: { color: theme.colors.textLight, fontSize: theme.fontSize.xs },
  summaryValue: { color: theme.colors.text, fontSize: theme.fontSize.base, fontWeight: theme.fontWeight.bold, marginTop: 5 },
  card: { minHeight: 76, flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm, padding: theme.spacing.md, borderWidth: 1, borderColor: theme.colors.border, borderRadius: 12, backgroundColor: theme.colors.surface },
  iconWrap: { width: 38, height: 38, alignItems: 'center', justifyContent: 'center', borderRadius: 10, backgroundColor: theme.colors.primarySoft },
  copy: { flex: 1, gap: 2 },
  customer: { color: theme.colors.text, fontSize: theme.fontSize.sm, fontWeight: theme.fontWeight.semibold },
  meta: { color: theme.colors.textLight, fontSize: theme.fontSize.xs },
  creditText: { color: theme.colors.primary, fontSize: theme.fontSize.xs },
  amountColumn: { alignItems: 'flex-end', maxWidth: '45%' },
  amount: { color: theme.colors.text, fontSize: theme.fontSize.sm, fontWeight: theme.fontWeight.bold },
  separator: { height: theme.spacing.sm },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: theme.spacing.sm, padding: theme.spacing.xl },
  emptyDescription: { color: theme.colors.textLight, fontSize: theme.fontSize.sm, lineHeight: 20, textAlign: 'center' },
  emptyTitle: { color: theme.colors.text, fontSize: theme.fontSize.base, fontWeight: theme.fontWeight.bold },
});
