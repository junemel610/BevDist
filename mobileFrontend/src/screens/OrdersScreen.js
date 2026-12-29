import React, { useEffect, useMemo, useState, useCallback, useRef } from 'react';
import {
  Alert,
  FlatList,
  Modal,
  Pressable,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { MaterialIcons } from '@expo/vector-icons';
import { useApp } from '../context/AppContext';
import { stockNotice } from '../components/inventory/stockNotice';
import { formatCaseQuantity } from '../components/orders/caseQuantity';
import { FeedbackToast } from '../components/FeedbackToast';
import { DiscardDraftModal } from '../components/ui/DiscardDraftModal';
import { CustomerPaymentModal } from '../components/balances/CustomerPaymentModal';
import { DeliveryBadge } from '../components/orders/DeliveryBadge';
import { ContainerReturnEditor } from '../components/orders/ContainerReturnEditor';
import { sortInvoiceProducts } from '../components/orders/distributorCatalog';
import { InvoiceProductPicker } from '../components/orders/InvoiceProductPicker';
import { prepareContainerReturns, refundAmount, caseLineAmount } from '../components/orders/containerReturns';
import { invoiceEditorProducts } from '../components/orders/pendingInvoice';
import { invoiceSummary } from '../components/dashboard/salesSummary';
import { availableCases, casePackDisplay, casePacksForProduct, invoiceCaseItem, caseQuantityInputError } from '../components/orders/casePacks';
import { groupOpenCustomerBalances } from '../components/balances/customerAccounts';
import theme from '../styles/theme';
import { confirmAction, showAppAlert } from '../utils/confirmAction';
import { exportInvoiceExcel, exportInvoicePdf, printInvoice } from '../components/orders/invoiceExport';
import { INVOICE_PAPERS, layoutInvoice, recommendInvoicePaper } from '../components/orders/invoiceLayout';
import { nextInvoiceNumber } from '../components/orders/invoiceNumberPreview';
import { INVOICE_BUSINESS, formatInvoiceDate } from '../components/orders/invoiceIdentity';
import { PaginationControls, PAGE_SIZE } from '../components/ui/PaginationControls';
import { ProductPickerTrigger } from '../components/orders/ProductPickerTrigger';

const FILTERS = [
  { key: 'all', label: 'All invoices' },
  { key: 'outstanding', label: 'Outstanding' },
  { key: 'paid', label: 'Paid / carried' },
  { key: 'cancelled', label: 'Cancelled' },
];
const DISPATCH_FILTERS = [
  { key: 'all', label: 'All Outstanding' },
  { key: 'delivered', label: 'Dispatched' },
  { key: 'pending', label: 'Not Dispatched' },
];
const DATE_FILTERS = [
  ['all', 'All time'], ['today', 'Today'], ['week', 'This week'], ['month', 'This month'], ['previousMonth', 'Last month'], ['custom', 'Custom'],
];

const STATUS = {
  unpaid: { label: 'Unpaid', color: theme.colors.danger, background: theme.colors.dangerSoft, icon: 'error-outline' },
  partial: { label: 'Partial', color: theme.colors.warning, background: theme.colors.warningSoft, icon: 'schedule' },
  paid: { label: 'Fully paid', color: theme.colors.success, background: theme.colors.successSoft, icon: 'check-circle-outline' },
  transferred: { label: 'Carried forward', color: theme.colors.primary, background: theme.colors.primarySoft, icon: 'forward' },
  cancelled: { label: 'Cancelled', color: theme.colors.danger, background: theme.colors.dangerSoft, icon: 'cancel' },
};

const formatPeso = amount => `₱${Number(amount ?? 0).toLocaleString('en-PH')}`;

function manilaDate(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(date);
  const part = type => parts.find(value => value.type === type)?.value;
  return `${part('year')}-${part('month')}-${part('day')}`;
}

function invoicePeriodRange(period, today) {
  if (!period || period === 'all') return null;
  const date = new Date(`${today}T00:00:00Z`);
  if (period === 'today') return [today, today];
  if (period === 'week') {
    const monday = new Date(date);
    monday.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 6) % 7));
    return [monday.toISOString().slice(0, 10), today];
  }
  if (period === 'month') return [`${today.slice(0, 7)}-01`, today];
  if (period === 'previousMonth') {
    const previous = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() - 1, 1));
    const lastDay = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 0)).getUTCDate();
    return [previous.toISOString().slice(0, 10), `${previous.toISOString().slice(0, 7)}-${String(lastDay).padStart(2, '0')}`];
  }
  return null;
}

export function OrdersScreen({ navigation, route }) {
  const { orders, balances, products, customers, saveCustomer, createOrder, editPendingInvoice, updateOrderStatus, markInvoicePrinted, getAvailableStock } = useApp();
  const [activeFilter, setActiveFilter] = useState('all');
  const [dispatchFilter, setDispatchFilter] = useState('all');
  const [printingFilter, setPrintingFilter] = useState('all');
  const [dateFilter, setDateFilter] = useState('all');
  const [dateStart, setDateStart] = useState('');
  const [dateEnd, setDateEnd] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [detailOrder, setDetailOrder] = useState(null);
  const [exporting, setExporting] = useState('');
  const [creatingInvoice, setCreatingInvoice] = useState(false);
  const [editingOrder, setEditingOrder] = useState(null);
  const invoiceProducts = useMemo(() => invoiceEditorProducts(products, editingOrder), [products, editingOrder]);
  const [selectedCustomer, setSelectedCustomer] = useState(null);
  const [newCustomer, setNewCustomer] = useState({ name: '', contact: '', address: '' });
  const [isNewCustomer, setIsNewCustomer] = useState(false);
  const [containerReturns, setContainerReturns] = useState([]);
  const [cart, setCart] = useState({});
  const [paymentInvoice, setPaymentInvoice] = useState(null);
  const [invoiceConfirmation, setInvoiceConfirmation] = useState(null);
  const [caseToast, setCaseToast] = useState('');
  const [stockFeedback, setStockFeedback] = useState(false);
  const { width, fontScale } = useWindowDimensions();
  const compact = width < 390 * Math.min(fontScale, 1.25);

  useEffect(() => {
    if (!caseToast) return undefined;
    const timer = setTimeout(() => setCaseToast(''), 6500);
    return () => clearTimeout(timer);
  }, [caseToast]);

  useEffect(() => {
    const invoiceId = route?.params?.openInvoiceId;
    if (!invoiceId) return;
    const invoice = orders.find(order => order.id === invoiceId);
    if (!invoice) return;
    // The navigation parameter is an external request to open an invoice and reset filters.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setActiveFilter('all');
    setPrintingFilter('all');
    setDateFilter('all');
    setSearch('');
    setDetailOrder(invoice);
    navigation.setParams({ openInvoiceId: undefined });
  }, [navigation, orders, route?.params?.openInvoiceId]);

  const invoiceFor = useCallback(order => invoiceSummary(order, balances.find(balance => balance.orderId === order.id)), [balances]);
  const today = manilaDate();
  const closeInvoiceEditor = () => {
    setCreatingInvoice(false);
    setEditingOrder(null);
    setCart({});
    setContainerReturns([]);
    setNewCustomer({ name: '', contact: '', address: '' });
    setIsNewCustomer(false);
    setSelectedCustomer(null);
    navigation.setParams({ openCreateInvoiceToken: undefined });
  };
  const exportInvoice = async (format, order, paper) => {
    if (!order) return;
    setExporting(format);
    let exported = false;
    try {
      const balance = balances.find(item => item.orderId === order.id);
      if (format === 'print') {
        await printInvoice(order, products, paper);
        if (!order.printed) confirmAction({
          title: 'Confirm printing',
          message: 'Did you submit this invoice to the printer? If you cancelled the print dialog, dismiss this confirmation to keep it Not Printed.',
          confirmLabel: 'Mark as Printed',
          onConfirm: async () => {
            try {
              await markInvoicePrinted(order.id);
              setDetailOrder(current => current?.id === order.id ? { ...current, printed: true } : current);
            } catch (error) {
              showAppAlert('Printing status not saved', error?.message || 'Please refresh and try again.');
            }
          },
        });
        return;
      }
      if (format === 'pdf') await exportInvoicePdf(order, balance, products, paper);
      else await exportInvoiceExcel(order, balance, products);
      exported = true;
      if (!order.printed) await markInvoicePrinted(order.id);
      setDetailOrder(current => current?.id === order.id ? { ...current, printed: true } : current);
    } catch (error) {
      console.error(format === 'print' ? 'Invoice printing failed:' : 'Invoice export failed:', error);
      const message = error?.message || 'Could not create this invoice file. Please try again.';
      if (exported) showAppAlert('Export completed', `The file was exported, but printing status could not be confirmed. ${message}`);
      else if (format === 'print') showAppAlert('Print failed', message);
      else if (Platform.OS === 'web') globalThis.alert?.(`Export failed: ${message}`);
      else Alert.alert('Export failed', message);
    } finally {
      setExporting('');
    }
  };
  const selectedDateRange = useMemo(() => (dateFilter === 'custom'
    ? [dateStart || '', dateEnd || '9999-12-31']
    : invoicePeriodRange(dateFilter, today)), [dateFilter, dateStart, dateEnd, today]);
  const dateScopedOrders = useMemo(() => orders.filter(order => (
    !selectedDateRange || ((!selectedDateRange[0] || order.date >= selectedDateRange[0]) && order.date <= selectedDateRange[1])
  )), [orders, selectedDateRange]);
  const counts = useMemo(() => {
    const result = { all: dateScopedOrders.length, outstanding: 0, paid: 0, cancelled: 0 };
    dateScopedOrders.forEach(order => {
      const status = invoiceFor(order).status;
      if (status === 'unpaid' || status === 'partial') result.outstanding += 1;
      else if (status === 'paid' || status === 'transferred') result.paid += 1;
      else if (status === 'cancelled') result.cancelled += 1;
    });
    return result;
  }, [dateScopedOrders, invoiceFor]);

  const visibleOrders = useMemo(() => orders
    .map(order => ({ ...order, lifecycleStatus: order.status, ...invoiceFor(order) }))
    .filter(order => activeFilter === 'all'
      || (activeFilter === 'outstanding' && ['unpaid', 'partial'].includes(order.status))
      || (activeFilter === 'paid' && ['paid', 'transferred'].includes(order.status))
      || order.status === activeFilter)
    .filter(order => activeFilter !== 'outstanding' || dispatchFilter === 'all' || order.deliveryStatus === dispatchFilter)
    .filter(order => printingFilter === 'all' || Boolean(order.printed) === (printingFilter === 'printed'))
    .filter(order => {
      const query = search.trim().toLocaleLowerCase();
      return !query || order.invoiceNumber.toLocaleLowerCase().includes(query)
        || order.customer.name.toLocaleLowerCase().includes(query);
    })
    .filter(order => !selectedDateRange || ((!selectedDateRange[0] || order.date >= selectedDateRange[0]) && order.date <= selectedDateRange[1]))
    .slice()
    .sort((a, b) => b.date.localeCompare(a.date)), [orders, invoiceFor, activeFilter, dispatchFilter, printingFilter, search, selectedDateRange]);
  const pageCount = Math.max(1, Math.ceil(visibleOrders.length / PAGE_SIZE));
  const currentPage = Math.min(page, pageCount);
  const pagedOrders = visibleOrders.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);
  const changePageFilter = setter => value => { setter(value); setPage(1); };

  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={styles.container}>
      <FlatList
        data={pagedOrders}
        keyExtractor={order => order.id}
        contentContainerStyle={styles.listContent}
        keyboardShouldPersistTaps="handled"
        ListHeaderComponent={(
          <View style={styles.headerContent}>
            <View style={[styles.titleRow, styles.pageHeadingBand]}>
              <View style={styles.headingBlock}>
                <Text accessibilityRole="header" style={styles.title}>Invoice management</Text>
                <Text style={styles.subtitle}>{orders.length} total {orders.length === 1 ? 'invoice' : 'invoices'}</Text>
              </View>
              <Pressable
                onPress={() => setCreatingInvoice(true)}
                accessibilityRole="button"
                accessibilityLabel="Create invoice"
                style={({ pressed }) => [styles.createButton, styles.headerActionButton, pressed && styles.pressed]}
              >
                <MaterialIcons name="add" size={20} color={theme.colors.primary} accessible={false} />
                <Text style={[styles.createButtonText, styles.headerActionText]}>{compact ? 'Create' : 'Create invoice'}</Text>
              </Pressable>
            </View>
            <Pressable onPress={() => navigation.navigate('CustomerProfiles')} accessibilityRole="button" style={({ pressed }) => [styles.customerProfilesLink, pressed && styles.pressed]}>
              <MaterialIcons name="groups" size={18} color={theme.colors.primary} accessible={false} />
              <Text style={styles.customerProfilesLinkText}>View customers</Text>
            </Pressable>

            <View style={styles.searchBox}>
              <MaterialIcons name="search" size={22} color={theme.colors.textLight} accessible={false} />
              <TextInput
                value={search}
                onChangeText={changePageFilter(setSearch)}
                placeholder="Invoice number or customer"
                placeholderTextColor={theme.colors.placeholder}
                accessibilityLabel="Search invoices by invoice number or customer"
                returnKeyType="search"
                style={styles.searchInput}
              />
              {!!search && (
                <Pressable
                  onPress={() => changePageFilter(setSearch)('')}
                  accessibilityRole="button"
                  accessibilityLabel="Clear invoice search"
                  hitSlop={8}
                  style={styles.clearSearch}
                >
                  <MaterialIcons name="close" size={20} color={theme.colors.textLight} accessible={false} />
                </Pressable>
              )}
            </View>

            <View>
              <Text style={styles.filterGroupLabel}>Date range</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.dateFilterRow} accessibilityLabel="Filter invoices by date">
                {DATE_FILTERS.map(([key, label]) => {
                  const selected = dateFilter === key;
                  return <Pressable key={key} onPress={() => changePageFilter(setDateFilter)(key)} accessibilityRole="button" accessibilityState={{ selected }} {...(Platform.OS === 'web' ? { 'aria-pressed': selected } : {})} style={({ pressed }) => [styles.dateFilterChip, selected && styles.dateFilterChipSelected, pressed && styles.pressed]}>
                    <Text style={[styles.dateFilterLabel, selected && styles.dateFilterLabelSelected]}>{label === 'Custom' ? 'Date range' : label}</Text>
                  </Pressable>;
                })}
              </ScrollView>
              {dateFilter === 'custom' ? <View style={styles.customDateRow}>
                <TextInput value={dateStart} onChangeText={changePageFilter(setDateStart)} placeholder="Start · YYYY-MM-DD" placeholderTextColor={theme.colors.placeholder} accessibilityLabel="Invoice date start" style={styles.dateInput} />
                <TextInput value={dateEnd} onChangeText={changePageFilter(setDateEnd)} placeholder="End · YYYY-MM-DD" placeholderTextColor={theme.colors.placeholder} accessibilityLabel="Invoice date end" style={styles.dateInput} />
              </View> : null}
            </View>

            <Text style={styles.filterGroupLabel}>Payment status</Text>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.filterList}
              accessibilityLabel="Filter invoices by payment status"
            >
              {FILTERS.map(filter => {
                const selected = activeFilter === filter.key;
                return (
                  <Pressable
                    key={filter.key}
                    onPress={() => { changePageFilter(setActiveFilter)(filter.key); setDispatchFilter('all'); }}
                    accessibilityRole="button"
                    accessibilityLabel={`${filter.label}, ${counts[filter.key]} ${counts[filter.key] === 1 ? 'invoice' : 'invoices'}`}
                    accessibilityState={{ selected }}
                    {...(Platform.OS === 'web' ? { 'aria-pressed': selected } : {})}
                    style={({ pressed }) => [styles.filterChip, selected && styles.filterChipSelected, pressed && styles.pressed]}
                  >
                    {selected && <MaterialIcons name="check" size={15} color={theme.colors.onPrimary} accessible={false} />}
                    <Text style={[styles.filterLabel, selected && styles.filterLabelSelected]}>{filter.label}</Text>
                    <Text style={[styles.filterCount, selected && styles.filterCountSelected]}>{counts[filter.key]}</Text>
                  </Pressable>
                );
              })}
            </ScrollView>
            {activeFilter === 'outstanding' && <View>
              <Text style={styles.filterGroupLabel}>Dispatch status</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterList} accessibilityLabel="Filter outstanding invoices by dispatch status">
                {DISPATCH_FILTERS.map(filter => {
                  const selected = dispatchFilter === filter.key;
                  return <Pressable key={filter.key} onPress={() => changePageFilter(setDispatchFilter)(filter.key)} accessibilityRole="button" accessibilityLabel={filter.label} accessibilityState={{ selected }} {...(Platform.OS === 'web' ? { 'aria-pressed': selected } : {})} style={({ pressed }) => [styles.filterChip, selected && styles.filterChipSelected, pressed && styles.pressed]}>
                    <Text style={[styles.filterLabel, selected && styles.filterLabelSelected]}>{filter.label}</Text>
                  </Pressable>;
                })}
              </ScrollView>
            </View>}
            <Text style={styles.filterGroupLabel}>Printing status</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterList} accessibilityLabel="Filter invoices by printing status">
              {[{ key: 'all', label: 'All' }, { key: 'printed', label: 'Printed' }, { key: 'notPrinted', label: 'Not Printed' }].map(filter => {
                const selected = printingFilter === filter.key;
                const count = dateScopedOrders.filter(order => filter.key === 'all' || Boolean(order.printed) === (filter.key === 'printed')).length;
                return <Pressable key={filter.key} onPress={() => changePageFilter(setPrintingFilter)(filter.key)} accessibilityRole="button" accessibilityLabel={`Printing status: ${filter.label}`} accessibilityState={{ selected }} {...(Platform.OS === 'web' ? { 'aria-pressed': selected } : {})} style={({ pressed }) => [styles.filterChip, selected && styles.filterChipSelected, pressed && styles.pressed]}>
                  {selected && <MaterialIcons name="check" size={15} color={theme.colors.onPrimary} accessible={false} />}
                  <Text style={[styles.filterLabel, selected && styles.filterLabelSelected]}>{filter.label}</Text>
                  <Text style={[styles.filterCount, selected && styles.filterCountSelected]}>{count}</Text>
                </Pressable>;
              })}
            </ScrollView>
          </View>
        )}
        renderItem={({ item }) => (
          <OrderCard
            order={item}
            compact={compact}
            onView={() => setDetailOrder(item)}
          />
        )}
        ItemSeparatorComponent={() => <View style={styles.cardSeparator} />}
        ListEmptyComponent={(
          <View style={styles.emptyState}>
            <View style={styles.emptyIcon}>
              <MaterialIcons name="receipt-long" size={26} color={theme.colors.primary} accessible={false} />
            </View>
            <Text style={styles.emptyTitle}>No invoices found</Text>
            <Text style={styles.emptyText}>{search ? 'Try another invoice number or customer name.' : 'There are no invoices in this status yet.'}</Text>
          </View>
        )}
        ListFooterComponent={<PaginationControls page={currentPage} totalItems={visibleOrders.length} onPageChange={setPage} />}
      />

      <OrderDetailModal
        key={detailOrder?.id || 'closed'}
        order={detailOrder}
        products={products}
        width={width}
        exporting={exporting}
        onExportPdf={paper => exportInvoice('pdf', detailOrder, paper)}
        onExportExcel={() => exportInvoice('excel', detailOrder)}
        onPrint={paper => exportInvoice('print', detailOrder, paper)}
        onClose={() => setDetailOrder(null)}
        onEdit={() => {
          if (!detailOrder) return;
          setEditingOrder(detailOrder);
          setContainerReturns((detailOrder.containerReturns || []).map(row => ({ ...row })));
          setSelectedCustomer(detailOrder.customer);
          setIsNewCustomer(false);
          setCart(detailOrder.items.reduce((cart, item) => {
            const key = `${item.productId}:${item.packId}`;
            cart[key] = (cart[key] || 0) + Number(item.quantity);
            return cart;
          }, {}));
          setDetailOrder(null);
        }}
        onPay={() => { setPaymentInvoice(detailOrder); setDetailOrder(null); }}
        onMarkDelivered={() => {
          if (!detailOrder) return;
          confirmAction({
            title: 'Dispatch invoice?',
            message: `Dispatch ${detailOrder.invoiceNumber} for ${detailOrder.customer.name}? This confirms the order has left the store. You can still edit it afterward and record payment.`,
            confirmLabel: 'Dispatch invoice',
            onConfirm: async () => {
              if (await updateOrderStatus(detailOrder.id, 'completed')) setDetailOrder(null);
              else showAppAlert('Could not dispatch invoice', 'This invoice may already be dispatched or cancelled.');
            },
          });
        }}
        onCancel={() => {
          if (!detailOrder) return;
          confirmAction({
            title: 'Cancel invoice?',
            message: 'Reserved stock will be released. This action cannot be undone.',
            confirmLabel: 'Cancel invoice',
            destructive: true,
            onConfirm: async () => {
              if (await updateOrderStatus(detailOrder.id, 'cancelled')) setDetailOrder(null);
              else showAppAlert('Could not cancel', 'Delivered or completed invoices cannot be cancelled here.');
            },
          });
        }}
      />
      <CreateInvoiceModal
        visible={creatingInvoice || Boolean(route.params?.openCreateInvoiceToken) || Boolean(editingOrder)}
        products={invoiceProducts}
        customers={customers}
        balances={balances}
        orders={orders}
        cart={cart}
        editingOrder={editingOrder}
        containerReturns={containerReturns}
        onChangeReturns={setContainerReturns}
        customer={selectedCustomer}
        isNewCustomer={isNewCustomer}
        newCustomer={newCustomer}
        getAvailableStock={getAvailableStock}
        onSelectCustomer={setSelectedCustomer}
        onSelectCustomerMode={setIsNewCustomer}
        onChangeNewCustomer={(field, value) => setNewCustomer(current => ({ ...current, [field]: value }))}
        onChangeQuantity={(productId, packId, quantity) => setCart(current => ({ ...current, [`${productId}:${packId}`]: quantity }))}
        onStepQuantity={(productId, packId, amount) => {
          const product = invoiceProducts.find(item => item.id === productId);
          const pack = product && casePacksForProduct(product).find(item => item.id === packId);
          const existing = editingOrder?.items.filter(item => item.productId === productId && item.packId === packId).reduce((sum, item) => sum + Number(item.quantity), 0) || 0;
          const maximum = pack ? availableCases(getAvailableStock(productId, packId) + existing, pack) : 0;
          const key = `${productId}:${packId}`;
          setCart(current => {
            const next = Math.max(0, (Number(current[key]) || 0) + amount);
            return next > maximum ? current : { ...current, [key]: next };
          });
        }}
        onClose={closeInvoiceEditor}
        onSetupProduct={product => {
          setCreatingInvoice(false);
          navigation.setParams({ openCreateInvoiceToken: undefined });
          navigation.getParent()?.navigate('Inventory', {
            screen: 'InventoryMain',
            params: { setupProductToken: Date.now(), setupProduct: product },
          });
        }}
        onSave={() => {
          const items = sortInvoiceProducts(invoiceProducts).flatMap(product => casePacksForProduct(product).flatMap(pack => {
            const quantity = Number(cart[`${product.id}:${pack.id}`]) || 0;
            const item = quantity > 0 ? invoiceCaseItem(product, pack, quantity) : null;
            return item ? [item] : [];
          }));
          if (!items.length) return;
          const customerName = isNewCustomer ? newCustomer.name.trim() : selectedCustomer?.name;
          if (!customerName) {
            Alert.alert('Customer name required', 'Enter a customer name to save this profile.');
            return;
          }
          if (isNewCustomer && customers.some(customer => customer.name.trim().toLocaleLowerCase() === customerName.toLocaleLowerCase())) {
            Alert.alert('Customer already exists', 'Choose the saved customer profile to avoid creating a duplicate.');
            return;
          }
          const subtotal = items.reduce((sum, item) => sum + Math.round(caseLineAmount(item.quantity, item.casePrice ?? item.unitPrice) * 100), 0) / 100;
          const settlement = balances.find(balance => balance.orderId === editingOrder?.id)?.amountPaid || 0;
          const prepared = prepareContainerReturns(containerReturns, subtotal, settlement);
          if (prepared.error) { Alert.alert('Check deposits and returns', prepared.error); return; }
          const baseTotal = prepared.total;
          const previousBalance = editingOrder
            ? Math.max(0, Number(editingOrder.previousBalanceTotal) || 0)
            : balances.filter(balance => balance.customerId === (selectedCustomer?.id || null)
              && balance.deliveryStatus === 'delivered' && Number(balance.remainingBalance) > 0)
              .reduce((sum, balance) => sum + Number(balance.remainingBalance), 0);
          const totalBeforeRounding = baseTotal + previousBalance;
          const roundingAdjustment = Math.ceil(totalBeforeRounding) - totalBeforeRounding;
          const total = totalBeforeRounding + roundingAdjustment;
          setInvoiceConfirmation({
            title: editingOrder ? 'Save invoice changes?' : 'Create this invoice?',
            customerName,
            productLineCount: items.length,
            total,
            previousBalance,
            roundingAdjustment,
            deposit: prepared.deposit,
            refund: prepared.refund,
            savesCustomer: isNewCustomer,
            confirmLabel: editingOrder ? 'Save changes' : 'Create invoice',
            onConfirm: async () => {
              if (editingOrder) {
                const result = await editPendingInvoice(editingOrder.id, items, prepared.entries);
                if (result.error) {
                  Alert.alert('Could not update invoice', result.error);
                  return;
                }
                setStockFeedback(true);
                setCaseToast(stockNotice(items, result.products, `${editingOrder.invoiceNumber} updated`));
                setEditingOrder(null);
                setContainerReturns([]);
                setCart({});
                return;
              }
              const customer = isNewCustomer ? await saveCustomer(newCustomer) : selectedCustomer;
              if (!customer) {
                Alert.alert('Customer name required', 'Enter a customer name to save this profile.');
                return;
              }
              setSelectedCustomer(customer);
              setIsNewCustomer(false);
              const order = await createOrder(customer, items, prepared.entries);
              if (!order) {
                Alert.alert('Not enough stock', 'Available stock changed. Review the case quantities and try again.');
                return;
              }
              const invoiceNumber = order.invoiceNumber || `INV-2026-${String(orders.length + 1).padStart(3, '0')}`;
              setCart({});
              setContainerReturns([]);
              setNewCustomer({ name: '', contact: '', address: '' });
              setIsNewCustomer(false);
              setCreatingInvoice(false);
              navigation.setParams({ openCreateInvoiceToken: undefined });
              setStockFeedback(true);
              setCaseToast(stockNotice(items, order.products, `${invoiceNumber} created${order.appliedCredit > 0 ? ` · ${formatPeso(order.appliedCredit)} credit applied` : ''}`));

            },
          });
        }}
      />
      {invoiceConfirmation && <InvoiceSaveConfirmation
        confirmation={invoiceConfirmation}
        onClose={() => setInvoiceConfirmation(null)}
        onConfirm={async () => {
          const confirmation = invoiceConfirmation;
          setInvoiceConfirmation(null);
          try { await confirmation.onConfirm(); }
          catch (error) {
            const message = error.response?.data?.error || error.message || 'Could not save. Please try again.';
            if (Platform.OS === 'web') globalThis.alert?.(message);
            else Alert.alert('Could not save', message);
          }
        }}
      />}
      {paymentInvoice && <CustomerPaymentModal customerId={paymentInvoice.customerId || paymentInvoice.customer.id} invoiceNumber={paymentInvoice.invoiceNumber} onClose={() => setPaymentInvoice(null)} onSaved={message => { setStockFeedback(false); setCaseToast(message); }} />}
      <FeedbackToast message={caseToast} onDismiss={() => setCaseToast('')} onViewStock={stockFeedback ? () => { setCaseToast(''); navigation.getParent()?.navigate('Inventory'); } : undefined} />
    </SafeAreaView>
  );
}

function InvoiceSaveConfirmation({ confirmation, onClose, onConfirm }) {
  const money = amount => `₱${Number(amount || 0).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.confirmationBackdrop}>
        <View style={styles.confirmationCard} accessibilityViewIsModal>
          <Text accessibilityRole="header" style={styles.confirmationTitle}>{confirmation.title}</Text>
          <Text style={styles.confirmationCustomer}>{confirmation.customerName}</Text>
          <Text style={styles.confirmationLines}>{confirmation.productLineCount} {confirmation.productLineCount === 1 ? 'product line' : 'product lines'}</Text>
          <View style={styles.confirmationTotal}>
            <Text style={styles.confirmationTotalLabel}>{confirmation.previousBalance > 0 ? 'Grand total · includes balance' : 'Grand total'}</Text>
            <Text style={styles.confirmationTotalValue}>{money(confirmation.total)}</Text>
          </View>
          {confirmation.previousBalance > 0 && <Text style={styles.confirmationDetail}>Previous balance added · +{money(confirmation.previousBalance)}</Text>}
          {confirmation.roundingAdjustment > 0 && <Text style={styles.confirmationDetail}>Round-up adjustment · +{money(confirmation.roundingAdjustment)}</Text>}
          {confirmation.deposit > 0 && <Text style={styles.confirmationDetail}>Deposits added · +{money(confirmation.deposit)}</Text>}
          {confirmation.refund > 0 && <Text style={styles.confirmationDetail}>Returns deducted · −{money(confirmation.refund)}</Text>}
          {confirmation.savesCustomer && <Text style={styles.confirmationNote}>A new customer profile will also be saved.</Text>}
          <View style={styles.confirmationActions}>
            <Pressable onPress={onClose} accessibilityRole="button" style={({ pressed }) => [styles.confirmationBack, pressed && styles.confirmationPressed]}>
              <Text style={styles.confirmationBackLabel}>Go back</Text>
            </Pressable>
            <Pressable onPress={onConfirm} accessibilityRole="button" style={({ pressed }) => [styles.confirmationSubmit, pressed && styles.confirmationPressed]}>
              <Text style={styles.confirmationSubmitLabel}>{confirmation.confirmLabel}</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

function OrderCard({ order, compact, onView }) {
  const status = STATUS[order.status] ?? STATUS.unpaid;
  const caseCount = order.items.every(item => item.unitsPerCase)
    ? order.items.reduce((sum, item) => sum + Number(item.quantity), 0)
    : null;
  return (
    <View style={styles.orderCard}>
      <View style={styles.cardTop}>
        <View style={styles.orderIdentity}>
          <Text style={styles.orderNumber}>{order.invoiceNumber}</Text>
          <View style={[styles.statusBadge, { backgroundColor: status.background }]}>
            <MaterialIcons name={status.icon} size={14} color={status.color} accessible={false} />
            <Text style={[styles.statusText, { color: status.color }]}>{status.label}</Text>
          </View>
        </View>
        <Text style={styles.orderDate}>{order.date}</Text>
      </View>

      <View style={styles.cardMiddle}>
        <View style={styles.customerBlock}>
          <Text style={styles.customerName} numberOfLines={1}>{order.customer.name}</Text>
          <Text style={styles.customerContact} numberOfLines={1}>{order.customer.contact}</Text>
          <View style={styles.invoiceStatusBadges}><DeliveryBadge order={order} /><PrintedBadge printed={order.printed} /></View>
          <Text style={styles.itemMeta}>{caseCount === null ? `${order.items.length} ${order.items.length === 1 ? 'item' : 'items'}` : `${formatCaseQuantity(caseCount)} ${caseCount === 1 ? 'case' : 'cases'}`}</Text>
        </View>
        <View style={styles.totalBlock}>
          <Text style={styles.totalCaption}>Invoice total</Text>
          <Text style={styles.totalValue}>{formatPeso(order.grandTotal)}</Text>
          <Text style={styles.depositText}>Paid {formatPeso(order.amountPaid)}</Text>
          {order.remainingBalance > 0 && <Text style={styles.balanceText}>Due {formatPeso(order.remainingBalance)}</Text>}
        </View>
      </View>

      <View style={styles.cardActions}>
        <Pressable
          onPress={onView}
          accessibilityRole="button"
          accessibilityLabel={`View details for ${order.invoiceNumber}`}
          accessibilityHint="Opens invoice delivery and payment details"
          style={({ pressed }) => [styles.secondaryButton, pressed && styles.pressed]}
        >
          <MaterialIcons name="visibility" size={18} color={theme.colors.primary} accessible={false} />
          <Text style={styles.secondaryButtonText}>{compact ? 'Details' : 'View details & invoice'}</Text>
          <MaterialIcons name="chevron-right" size={18} color={theme.colors.primary} accessible={false} />
        </Pressable>
      </View>
    </View>
  );
}

function OverlayModal({ visible, onClose, children, width, panelStyle, fullScreen = false }) {
  return (
    <Modal visible={visible} transparent={!fullScreen} animationType={fullScreen ? 'slide' : 'fade'} onRequestClose={onClose}>
      <View style={fullScreen ? styles.fullScreenScrim : styles.modalScrim}>
        {fullScreen ? (
          <SafeAreaView edges={['top', 'right', 'bottom', 'left']} style={styles.fullScreenPanel}>
            {children}
          </SafeAreaView>
        ) : (
          <View style={[styles.modalPanel, width > 720 && styles.wideModalPanel, panelStyle]}>
            {children}
          </View>
        )}
      </View>
    </Modal>
  );
}

function InvoiceDocumentHeading({ invoiceNumber, date, onClose, closeLabel }) {
  return <>
    <View style={styles.invoiceStoreHeader}>
      <View style={styles.invoiceStoreCopy}>
        <Text style={styles.invoiceStoreName}>{INVOICE_BUSINESS.name}</Text>
        <Text style={styles.invoiceStoreSubtitle}>{INVOICE_BUSINESS.street}</Text>
        <Text style={styles.invoiceStoreSubtitle}>{INVOICE_BUSINESS.city}</Text>
        <Text style={styles.invoiceStoreSubtitle}>{INVOICE_BUSINESS.contact}</Text>
      </View>
      <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel={closeLabel} style={[styles.closeButton, styles.invoiceHeaderClose]}>
        <MaterialIcons name="close" size={22} color={theme.colors.onPrimary} accessible={false} />
      </Pressable>
    </View>
    <View style={styles.invoiceDraftMeta}>
      <View style={styles.invoiceDraftMetaRow}>
        <View style={styles.invoiceNumberBlock}>
          <Text style={styles.metaCaption}>INV:</Text>
          <Text style={styles.invoiceDraftNumber}>{invoiceNumber}</Text>
        </View>
        <View style={styles.metaDate}>
          <Text style={styles.metaCaption}>Date:</Text>
          <Text style={styles.invoiceDraftDate}>{formatInvoiceDate(date)}</Text>
        </View>
      </View>
    </View>
  </>;
}

function CreateInvoiceModal({ containerReturns, onChangeReturns, visible, products, customers, balances, orders, cart, customer, isNewCustomer, newCustomer, editingOrder, getAvailableStock, onSelectCustomer, onSelectCustomerMode, onChangeNewCustomer, onChangeQuantity, onStepQuantity, onClose, onSave, onSetupProduct }) {
  const [showProductPicker, setShowProductPicker] = useState(false);
  const [showCustomerPicker, setShowCustomerPicker] = useState(false);
  const [customerPage, setCustomerPage] = useState(1);
  const [discardVisible, setDiscardVisible] = useState(false);
  const wasVisible = useRef(false);
  const [customerQuery, setCustomerQuery] = useState(customer?.name || newCustomer.name || '');
  useEffect(() => {
    if (visible && !wasVisible.current && !editingOrder) setCustomerQuery(customer?.name || newCustomer.name || '');
    wasVisible.current = visible;
  }, [visible, editingOrder, customer?.name, newCustomer.name]);
  const requestClose = () => setDiscardVisible(true);
  const discardDraft = () => {
    setDiscardVisible(false);
    setShowProductPicker(false);
    setShowCustomerPicker(false);
    onClose();
  };
  const subtotal = products.reduce((sum, product) => {
    return sum + casePacksForProduct(product).reduce((productTotal, pack) => {
      const quantity = Number(cart[`${product.id}:${pack.id}`]) || 0;
      const item = quantity > 0 ? invoiceCaseItem(product, pack, quantity) : null;
      return productTotal + (item ? Math.round(caseLineAmount(item.quantity, item.casePrice ?? item.unitPrice) * 100) / 100 : 0);
    }, 0);
  }, 0);
  const prepared = prepareContainerReturns(containerReturns, subtotal, balances.find(balance => balance.orderId === editingOrder?.id)?.amountPaid || 0);
  const baseTotal = prepared.total ?? subtotal;
  const itemCount = Object.values(cart).reduce((sum, quantity) => sum + (Number(quantity) || 0), 0);
  const selectedProducts = sortInvoiceProducts(products.filter(product => casePacksForProduct(product).some(pack => Number(cart[`${product.id}:${pack.id}`]) > 0)));
  const invalidQuantity = products.some(product => casePacksForProduct(product).some(pack => {
    const reserved = editingOrder?.items.filter(item => item.productId === product.id && item.packId === pack.id).reduce((sum, item) => sum + item.quantity, 0) || 0;
    return !!caseQuantityInputError(cart[`${product.id}:${pack.id}`] ?? '', getAvailableStock(product.id, pack.id) + reserved, product.wholeCasesOnly);
  }));
  const normalizedNewCustomerName = newCustomer.name.trim().toLocaleLowerCase();
  const duplicateCustomer = isNewCustomer && normalizedNewCustomerName
    ? customers.find(item => item.name.trim().toLocaleLowerCase() === normalizedNewCustomerName)
    : null;
  const matchingCustomers = customerQuery.trim()
    ? customers.filter(item => `${item.name} ${item.contact || ''} ${item.address || ''}`.toLocaleLowerCase().includes(customerQuery.trim().toLocaleLowerCase()))
    : customers;
  const matchingCustomerNames = customerQuery.trim()
    ? customers.filter(item => item.name.toLocaleLowerCase().includes(customerQuery.trim().toLocaleLowerCase()))
    : [];
  const matchingCustomerDetails = customerQuery.trim() && customers.some(item => `${item.contact || ''} ${item.address || ''}`.toLocaleLowerCase().includes(customerQuery.trim().toLocaleLowerCase()));
  const canOfferNewCustomer = !!customerQuery.trim() && !matchingCustomerNames.length;
  const canOfferNewCustomerInPicker = canOfferNewCustomer && !matchingCustomerDetails;
  const activeCustomerPage = Math.min(customerPage, Math.max(1, Math.ceil(matchingCustomers.length / PAGE_SIZE)));
  const pagedCustomers = matchingCustomers.slice((activeCustomerPage - 1) * PAGE_SIZE, activeCustomerPage * PAGE_SIZE);
  const autocompleteCustomers = matchingCustomerNames.slice(0, 5);
  const chooseCustomer = item => {
    setCustomerQuery(item.name);
    onSelectCustomer(item);
    onSelectCustomerMode(false);
    setShowCustomerPicker(false);
  };
  const updateCustomerSearch = value => {
    setCustomerQuery(value);
    setCustomerPage(1);
    if (isNewCustomer) onChangeNewCustomer('name', value);
    else if (customer && customer.name.trim().toLocaleLowerCase() !== value.trim().toLocaleLowerCase()) onSelectCustomer(null);
  };
  const createCustomerFromSearch = () => {
    const name = customerQuery.trim();
    if (!name) return;
    onSelectCustomer(null);
    onChangeNewCustomer('name', name);
    onChangeNewCustomer('contact', '');
    onChangeNewCustomer('address', '');
    onSelectCustomerMode(true);
    setShowCustomerPicker(false);
  };
  const openCustomerDropdown = () => {
    const query = customer && customer.name.trim().toLocaleLowerCase() === customerQuery.trim().toLocaleLowerCase()
      ? '' : customerQuery;
    setCustomerQuery(query);
    setCustomerPage(1);
    setShowCustomerPicker(true);
  };
  const canCreate = !duplicateCustomer && !invalidQuantity && !prepared.error && itemCount > 0 && (editingOrder || (isNewCustomer ? !!newCustomer.name.trim() : !!customer?.id));
  const customerIdentity = isNewCustomer
    ? customers.find(item => item.name.trim().toLocaleLowerCase() === newCustomer.name.trim().toLocaleLowerCase()) || { name: newCustomer.name }
    : customer;
  const openAccount = customerIdentity
    ? groupOpenCustomerBalances(balances, orders).find(account => (
      customerIdentity.id ? account.customerId === customerIdentity.id
        : account.customerName.toLocaleLowerCase() === customerIdentity.name.trim().toLocaleLowerCase()
    ))
    : null;
  const carryableBalances = openAccount?.balances.filter(balance => (
    balance.deliveryStatus === 'delivered' && Number(balance.remainingBalance) > 0
  )) || [];
  const previousBalance = editingOrder
    ? Math.max(0, Number(editingOrder.previousBalanceTotal) || 0)
    : carryableBalances.reduce((sum, balance) => sum + Number(balance.remainingBalance), 0);
  const totalBeforeRounding = baseTotal + previousBalance;
  const roundingAdjustment = Math.ceil(totalBeforeRounding) - totalBeforeRounding;
  const total = totalBeforeRounding + roundingAdjustment;
  const closeLabel = editingOrder ? 'Close edit pending invoice' : 'Close create invoice';
  const invoiceNumberPreview = editingOrder?.invoiceNumber || nextInvoiceNumber(orders);
  const paidSoFar = Number(balances.find(balance => balance.orderId === editingOrder?.id)?.amountPaid) || 0;
  const balanceDue = Math.max(0, total - paidSoFar);

  return (
    <OverlayModal visible={visible} onClose={requestClose} fullScreen>
      {showCustomerPicker ? <>
        <View style={styles.pickerPageHeader}>
          <Pressable onPress={() => setShowCustomerPicker(false)} accessibilityRole="button" accessibilityLabel="Back to invoice" style={styles.pickerBackButton}>
            <MaterialIcons name="arrow-back" size={22} color={theme.colors.onPrimary} accessible={false} />
          </Pressable>
          <View style={styles.modalHeading}>
            <Text style={styles.modalTitle}>Select address</Text>
            <Text style={styles.modalSubtitle}>{customers.length} saved profiles · 10 per page</Text>
          </View>
          <Pressable onPress={requestClose} accessibilityRole="button" accessibilityLabel={closeLabel} style={styles.closeButton}>
            <MaterialIcons name="close" size={22} color={theme.colors.onPrimary} accessible={false} />
          </Pressable>
        </View>
        <View style={styles.customerPickerSearch}>
          <MaterialIcons name="search" size={20} color={theme.colors.textLight} accessible={false} />
          <TextInput value={customerQuery} onChangeText={updateCustomerSearch} placeholder="Search address, customer, or phone" placeholderTextColor={theme.colors.placeholder} accessibilityLabel="Search addresses or enter a new address" autoFocus style={styles.customerSearchInput} />
          {!!customerQuery && <Pressable onPress={() => updateCustomerSearch('')} accessibilityRole="button" accessibilityLabel="Clear customer search" style={styles.clearSearch}><MaterialIcons name="close" size={18} color={theme.colors.textLight} accessible={false} /></Pressable>}
        </View>
        <FlatList
          data={pagedCustomers}
          keyExtractor={item => item.id}
          initialNumToRender={PAGE_SIZE}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={styles.customerPickerList}
          ListHeaderComponent={canOfferNewCustomerInPicker ? <Pressable onPress={createCustomerFromSearch} accessibilityRole="button" accessibilityLabel={`Use ${customerQuery.trim()} as invoice address`} style={styles.createCustomerOption}>
            <MaterialIcons name="person-add" size={19} color={theme.colors.primary} accessible={false} />
            <Text style={styles.createCustomerOptionText}>Use “{customerQuery.trim()}” as the invoice address</Text>
          </Pressable> : null}
          ListEmptyComponent={<Text style={styles.customerPickerEmpty}>{customerQuery.trim() ? matchingCustomerDetails ? 'No profiles match these details.' : 'No matching profiles. Use the option above to continue with this address.' : 'No customer profiles yet.'}</Text>}
          renderItem={({ item }) => {
            const selected = item.id === customer?.id;
            const details = [item.address ? `Name: ${item.address}` : '', item.contact ? `Tel: ${item.contact}` : ''].filter(Boolean);
            return <Pressable onPress={() => chooseCustomer(item)} accessibilityRole="button" accessibilityState={{ selected }} {...(Platform.OS === 'web' ? { 'aria-pressed': selected } : {})} style={[styles.customerOption, selected && styles.customerOptionSelected]}>
              <View style={styles.customerOptionText}>
                <Text style={styles.infoPrimary}>{item.name}</Text>
                {details.length ? details.map(detail => <Text key={detail} style={styles.infoSecondary}>{detail}</Text>) : <Text style={styles.infoSecondary}>Profile · {item.id.slice(0, 6)}</Text>}
              </View>
              {selected && <MaterialIcons name="check-circle" size={20} color={theme.colors.primary} accessible={false} />}
            </Pressable>;
          }}
          ListFooterComponent={<PaginationControls page={activeCustomerPage} totalItems={matchingCustomers.length} onPageChange={setCustomerPage} />}
        />
      </> : showProductPicker ? <>
        <View style={styles.pickerPageHeader}>
          <Pressable onPress={() => setShowProductPicker(false)} accessibilityRole="button" accessibilityLabel="Back to invoice" style={styles.pickerBackButton}>
            <MaterialIcons name="arrow-back" size={22} color={theme.colors.onPrimary} accessible={false} />
          </Pressable>
          <View style={styles.modalHeading}>
            <Text style={styles.modalTitle}>Select products</Text>
            <Text style={styles.modalSubtitle}>Filter by distributor, then enter cases.</Text>
          </View>
          <Pressable onPress={requestClose} accessibilityRole="button" accessibilityLabel={closeLabel} style={styles.closeButton}>
            <MaterialIcons name="close" size={22} color={theme.colors.onPrimary} accessible={false} />
          </Pressable>
        </View>
        <InvoiceProductPicker products={products} cart={cart} editingOrder={editingOrder} getAvailableStock={getAvailableStock} onChangeQuantity={onChangeQuantity} onStepQuantity={onStepQuantity} onDone={() => setShowProductPicker(false)} onSetupProduct={onSetupProduct} />
      </> : <>
      <InvoiceDocumentHeading invoiceNumber={invoiceNumberPreview} date={editingOrder?.date || new Date()} onClose={requestClose} closeLabel={closeLabel} />
      <ScrollView style={styles.createInvoiceScroll} contentContainerStyle={styles.createOrderBody} keyboardShouldPersistTaps="handled">
        {!editingOrder ? <View style={styles.createSection}>
          <Text style={styles.createSectionTitle}>Address <Text style={styles.requiredMarker}>· required</Text></Text>
          <View style={styles.customerSearchRow}>
            <View style={styles.customerSearchBox}>
              <MaterialIcons name="search" size={20} color={theme.colors.textLight} accessible={false} />
              <TextInput value={customerQuery} onChangeText={updateCustomerSearch} placeholder={isNewCustomer ? 'Enter address' : 'Search or type address'} placeholderTextColor={theme.colors.placeholder} accessibilityLabel={isNewCustomer ? 'Invoice address, required' : 'Search or enter invoice address'} returnKeyType="search" style={styles.customerSearchInput} />
              {!!customerQuery && <Pressable onPress={() => updateCustomerSearch('')} accessibilityRole="button" accessibilityLabel="Clear address search" style={styles.clearSearch}><MaterialIcons name="close" size={18} color={theme.colors.textLight} accessible={false} /></Pressable>}
            </View>
            <Pressable onPress={openCustomerDropdown} accessibilityRole="button" accessibilityLabel="Browse saved addresses, paginated list" accessibilityState={{ expanded: showCustomerPicker }} style={styles.customerBrowseButton}>
              <MaterialIcons name="arrow-drop-down" size={24} color={theme.colors.primary} accessible={false} />
            </Pressable>
          </View>
          {customerQuery.trim() && (autocompleteCustomers.length > 0 || (!isNewCustomer && canOfferNewCustomer)) && customer?.name.trim().toLocaleLowerCase() !== customerQuery.trim().toLocaleLowerCase() && <View style={styles.customerAutocomplete}>
            {autocompleteCustomers.map(option => {
              const details = [option.address ? `Name: ${option.address}` : '', option.contact ? `Tel: ${option.contact}` : ''].filter(Boolean);
              return <Pressable key={option.id} onPress={() => chooseCustomer(option)} accessibilityRole="button" accessibilityLabel={`Select address ${option.name}${option.contact ? `, phone ${option.contact}` : ''}`} style={styles.customerSuggestion}>
                <View style={styles.customerOptionText}>
                  <Text style={styles.infoPrimary}>{option.name}</Text>
                  {details.length ? details.map(detail => <Text key={detail} style={styles.infoSecondary}>{detail}</Text>) : <Text style={styles.infoSecondary}>Profile · {option.id.slice(0, 6)}</Text>}
                </View>
                <MaterialIcons name="north-west" size={18} color={theme.colors.textLight} accessible={false} />
              </Pressable>;
            })}
            {matchingCustomers.length > 5 && <Text style={styles.customerSuggestionHint}>Showing 5 of {matchingCustomers.length}. Browse the full list for more.</Text>}
            {!isNewCustomer && canOfferNewCustomer && <Pressable onPress={createCustomerFromSearch} accessibilityRole="button" accessibilityLabel={`Use ${customerQuery.trim()} as invoice address`} style={styles.createCustomerOption}>
              <MaterialIcons name="person-add" size={19} color={theme.colors.primary} accessible={false} />
              <Text style={styles.createCustomerOptionText}>Use “{customerQuery.trim()}” as the invoice address</Text>
            </Pressable>}
          </View>}
          {isNewCustomer ? (
            <View style={styles.newCustomerFields}>
              <Text style={styles.newCustomerNotice}>New profile · Name and phone are optional</Text>
              <Text style={styles.customerFieldLabel}>Name <Text style={styles.optionalMarker}>(optional)</Text></Text>
              <TextInput value={newCustomer.address} onChangeText={value => onChangeNewCustomer('address', value)} placeholder="Name" placeholderTextColor={theme.colors.placeholder} accessibilityLabel="Name, optional" style={styles.customerInput} />
              <Text style={styles.customerFieldLabel}>Contact / Tel No</Text>
              <TextInput value={newCustomer.contact} onChangeText={value => onChangeNewCustomer('contact', value)} placeholder="Phone" placeholderTextColor={theme.colors.placeholder} accessibilityLabel="New customer contact number, optional" keyboardType="phone-pad" style={styles.customerInput} />
            </View>
          ) : null}
        </View> : (
          <View style={styles.createSection}>
            <Text style={styles.createSectionTitle}>Address</Text>
            <Text style={styles.infoPrimary}>{editingOrder.customer.name}</Text>
            {!!editingOrder.customer.contact && <Text style={styles.infoSecondary}>Tel: {editingOrder.customer.contact}</Text>}
            {!!editingOrder.customer.address && <Text style={styles.infoSecondary}>Name: {editingOrder.customer.address}</Text>}
            <Text style={styles.infoSecondary}>This invoice stays with its original customer.</Text>
          </View>
        )}
        <View style={styles.createSection}>
          <View style={styles.invoiceTableHeader}>
            <Text style={[styles.invoiceColumnHeading, styles.invoiceProductColumn]}>Product</Text>
            <Text style={[styles.invoiceColumnHeading, styles.invoiceQtyColumn]}>QTY</Text>
            <Text style={[styles.invoiceColumnHeading, styles.invoicePriceColumn]}>PRICE</Text>
          </View>
          <ProductPickerTrigger onPress={() => setShowProductPicker(true)} accessibilityLabel="Select invoice products" />
          {!selectedProducts.length ? <View style={styles.productsEmpty}>
            <Text style={styles.productsEmptyTitle}>No products selected</Text>
            <Text style={styles.infoSecondary}>Choose a distributor to find products in your stock list.</Text>
          </View> : selectedProducts.map(product => {
            const productPacks = casePacksForProduct(product);
            return (
              <View key={product.id}>
                {productPacks.map(pack => {
                  const quantity = Number(cart[`${product.id}:${pack.id}`]) || 0;
                  const existingQuantity = editingOrder?.items.reduce((sum, item) => (
                    item.productId === product.id && item.packId === pack.id ? sum + item.quantity : sum
                  ), 0) || 0;
                  const available = getAvailableStock(product.id, pack.id) + existingQuantity;
                  const maxCases = availableCases(available, pack);
                  const step = product.wholeCasesOnly ? 1 : 0.5;
                  const quantityError = caseQuantityInputError(cart[`${product.id}:${pack.id}`] ?? '', maxCases, product.wholeCasesOnly);
                  return (
                    <View key={pack.id} style={styles.invoiceProductRow}>
                      <View style={styles.invoiceProductNameBlock}>
                        <Text style={styles.invoiceProductName}>{product.name}</Text>
                        <Text style={styles.infoSecondary}>{casePackDisplay(pack)} · {formatPeso(pack.casePrice)} per case</Text>
                        {!!quantityError && <Text accessibilityRole="alert" style={styles.quantityError}>{quantityError}</Text>}
                      </View>
                      <View style={[styles.quantityControls, styles.invoiceQtyColumn]}>
                        <Pressable
                          onPress={() => onStepQuantity(product.id, pack.id, -step)}
                          disabled={!quantity}
                          accessibilityRole="button"
                          accessibilityLabel={`Remove ${product.wholeCasesOnly ? 'one' : 'half a'} ${casePackDisplay(pack)} case of ${product.name}`}
                          style={[styles.invoiceQuantityButton, !quantity && styles.quantityButtonDisabled]}
                        >
                          <MaterialIcons name="remove" size={18} color={quantity ? theme.colors.primary : theme.colors.textLight} accessible={false} />
                        </Pressable>
                        <TextInput
                          value={String(cart[`${product.id}:${pack.id}`] ?? '0')}
                          onChangeText={value => onChangeQuantity(product.id, pack.id, value)}
                          selectTextOnFocus keyboardType={product.wholeCasesOnly ? 'number-pad' : 'decimal-pad'}
                          accessibilityLabel={`${product.name}, ${casePackDisplay(pack)}, quantity in cases`}
                          style={[styles.invoiceQuantityEntry, quantityError && styles.quantityEntryError]}
                        />
                        <Pressable
                          onPress={() => onStepQuantity(product.id, pack.id, step)}
                          disabled={quantity + step > maxCases}
                          accessibilityRole="button"
                          accessibilityLabel={`Add ${product.wholeCasesOnly ? 'one' : 'half a'} ${casePackDisplay(pack)} case of ${product.name}`}
                          style={[styles.invoiceQuantityButton, quantity + step > maxCases && styles.quantityButtonDisabled]}
                        >
                          <MaterialIcons name="add" size={18} color={quantity + step <= maxCases ? theme.colors.primary : theme.colors.textLight} accessible={false} />
                        </Pressable>
                      </View>
                      <Text style={[styles.invoiceLinePrice, styles.invoicePriceColumn]}>{formatPeso(quantity * pack.casePrice)}</Text>
                    </View>
                  );
                })}
              </View>
            );
          })}
        </View>
        <ContainerReturnEditor rows={containerReturns} onChange={onChangeReturns} error={prepared.error} />
        <SummaryLine label="Product subtotal" value={formatPeso(subtotal)} />
        <SummaryLine label="Deposits added" value={`+${formatPeso(prepared.deposit || 0)}`} />
        <SummaryLine label="Returns deducted" value={`−${formatPeso(prepared.refund || 0)}`} />
        {previousBalance > 0 && <SummaryLine label="Previous remaining balance" value={`+${formatPeso(previousBalance)}`} />}
        {roundingAdjustment > 0 && <SummaryLine label="Rounding adjustment" value={`+${formatPeso(roundingAdjustment)}`} />}
        <SummaryLine label="Payments and credit applied" value={`−${formatPeso(paidSoFar)}`} />
        <View style={styles.invoiceGrandTotalRow}>
          <Text style={styles.invoiceGrandTotalLabel}>{previousBalance > 0 ? 'Grand total · includes balance' : 'Grand total'}</Text>
          <Text style={styles.invoiceGrandTotalValue}>{formatPeso(total)}</Text>
        </View>
        <SummaryLine label="Remaining balance" value={formatPeso(balanceDue)} />
        {!editingOrder && carryableBalances.length > 0 && (
          <View style={styles.openInvoiceNotice}>
            <Text style={styles.openInvoiceTitle}>Previous remaining balance included</Text>
            <Text style={styles.openInvoiceHelp}>
              {`${carryableBalances.length} dispatched ${carryableBalances.length === 1 ? 'invoice' : 'invoices'} · ${formatPeso(previousBalance)} is added to this invoice's grand total. The earlier invoices stay in history.`}
            </Text>
          </View>
        )}
      </ScrollView>
      <View style={styles.createOrderFooter}>
        <View style={styles.createTotal}>
          <Text style={styles.infoSecondary}>{formatCaseQuantity(itemCount)} {itemCount === 1 ? 'case' : 'cases'} selected</Text>
          <Text style={styles.createTotalValue}>{formatPeso(total)}</Text>
        </View>
        <Pressable
          onPress={onSave}
          disabled={!canCreate}
          accessibilityRole="button"
          accessibilityLabel={editingOrder ? 'Save invoice changes' : 'Create invoice'}
          style={({ pressed }) => [styles.createSubmit, !canCreate && styles.createSubmitDisabled, pressed && canCreate && styles.pressed]}
        >
          <Text style={styles.createSubmitText}>{editingOrder ? 'Save changes' : 'Create invoice'}</Text>
        </Pressable>
      </View>
      </>}
      <DiscardDraftModal
        visible={discardVisible}
        title={editingOrder ? 'Discard invoice changes?' : 'Discard this invoice?'}
        message={editingOrder ? 'Your unsaved edits will be lost. The saved invoice will remain unchanged.' : 'The invoice has not been saved. Leaving now will discard this draft.'}
        onKeepEditing={() => setDiscardVisible(false)}
        onDiscard={discardDraft}
        discardLabel={editingOrder ? 'Discard changes' : 'Discard invoice'}
      />
    </OverlayModal>
  );
}

function PrintedBadge({ printed }) {
  return <View style={[styles.printedBadge, { backgroundColor: printed ? theme.colors.successSoft : theme.colors.surfaceMuted }]}>
    <MaterialIcons name="print" size={16} color={printed ? theme.colors.success : theme.colors.textLight} accessible={false} />
    <Text style={[styles.printedBadgeLabel, { color: printed ? theme.colors.success : theme.colors.textLight }]}>{printed ? 'Printed' : 'Not Printed'}</Text>
  </View>;
}

function OrderDetailModal({ onPay, order, products, onClose, onEdit, onMarkDelivered, onCancel, onExportPdf, onExportExcel, onPrint, exporting, width }) {
  const recommended = useMemo(() => order ? recommendInvoicePaper(order, products) : 'small', [order, products]);
  const [paper, setPaper] = useState(recommended);
  const [paperExpanded, setPaperExpanded] = useState(false);
  const paperFit = useMemo(() => {
    if (!order) return true;
    try { return Boolean(layoutInvoice(order, paper, products)); } catch { return false; }
  }, [order, paper, products]);
  if (!order) return null;
  const status = STATUS[order.status] ?? STATUS.unpaid;
  const invoiceNumber = order.invoiceNumber;
  const depositTotal = Number(order.containerDepositTotal) || 0;
  const returnTotal = Number(order.containerRefundTotal) || 0;
  return (
    <OverlayModal visible={!!order} onClose={onClose} width={width} panelStyle={styles.invoiceDetailsPanel}>
      <InvoiceDocumentHeading invoiceNumber={invoiceNumber} date={order.date} onClose={onClose} closeLabel="Close invoice details" />
      <ScrollView style={styles.invoicePreviewScroll} contentContainerStyle={styles.invoiceBody}>
        <View style={styles.invoiceCustomerBlock}>
          <Text style={styles.sectionLabel}>Customer details</Text>
          <View style={styles.invoiceCustomerLine}><Text style={styles.invoiceCustomerLabel}>Address:</Text><Text style={styles.invoiceCustomerValue}>{order.customer.name || '—'}</Text></View>
          <View style={styles.invoiceCustomerLine}><Text style={styles.invoiceCustomerLabel}>Name:</Text><Text style={styles.invoiceCustomerNameValue}>{order.customer.address || '—'}</Text></View>
          <View style={styles.invoiceCustomerLine}><Text style={styles.invoiceCustomerLabel}>Contact / Tel No:</Text><Text style={styles.invoiceCustomerValue}>{order.customer.contact || '—'}</Text></View>
        </View>

        <View style={styles.invoiceTableHeader}>
          <Text style={[styles.invoiceColumnHeading, styles.invoiceProductColumn]}>Product</Text>
          <Text style={[styles.invoiceColumnHeading, styles.previewQuantityColumn]}>QTY</Text>
          <Text style={[styles.invoiceColumnHeading, styles.previewPriceColumn]}>PRICE</Text>
        </View>
        {sortInvoiceProducts(order.items, products).map((item, index) => (
          <View key={`${item.productId}-${index}`} style={styles.invoiceItem}>
            <View style={styles.itemDescription}>
              <Text style={styles.itemName}>{item.productName}</Text>
              <Text style={styles.infoSecondary}>{item.unitsPerCase ? `${casePackDisplay({ id: item.packId, label: item.packLabel, unitsPerCase: item.unitsPerCase })} · ${formatPeso(item.casePrice ?? item.unitPrice)} per case` : 'Historical invoice line'}</Text>
            </View>
            <Text style={styles.previewQuantity}>{formatCaseQuantity(item.quantity)}</Text>
            <Text style={styles.previewAmount}>{formatPeso(caseLineAmount(item.quantity, item.casePrice ?? item.unitPrice))}</Text>
          </View>
        ))}

        {(order.containerReturns || []).length > 0 && <View>
          <View style={styles.sectionDivider} />
          <Text style={styles.sectionLabel}>Deposit / Return</Text>
          {order.containerReturns.map((entry, index) => <View key={entry.id || index} style={styles.invoiceItem}>
            <View style={styles.itemDescription}>
              <Text style={styles.itemName}>{entry.kind === 'deposit' ? 'Deposit' : 'Return'}: {entry.type}</Text>
              <Text style={styles.infoSecondary}>{entry.kind === 'deposit' ? 'Deposit' : 'Return'} · {formatPeso(entry.amountPerCase ?? entry.refundPerCase)} per case</Text>
            </View>
            <Text style={styles.previewQuantity}>{formatCaseQuantity(entry.quantity)}</Text>
            <Text style={styles.previewAmount}>{entry.kind === 'deposit' ? '+' : '−'}{formatPeso(refundAmount(entry))}</Text>
          </View>)}
        </View>}

        <View style={styles.invoiceSummary}>
          <SummaryLine label="Product subtotal" value={formatPeso(order.subtotal)} />
          <SummaryLine label="Deposits added" value={`+${formatPeso(depositTotal)}`} />
          <SummaryLine label="Returns deducted" value={`−${formatPeso(returnTotal)}`} />
          {order.previousBalanceTotal > 0 && <SummaryLine label="Previous remaining balance" value={`+${formatPeso(order.previousBalanceTotal)}`} />}
          {order.previousInvoiceNumbers?.length > 0 && <Text style={styles.infoSecondary}>Carried from {order.previousInvoiceNumbers.join(', ')}</Text>}
          {order.balanceCarriedForward > 0 && <SummaryLine label="Balance carried forward" value={formatPeso(order.balanceCarriedForward)} />}
          {order.balanceCarriedForwardTo?.length > 0 && <Text style={styles.infoSecondary}>Carried to {order.balanceCarriedForwardTo.join(', ')}</Text>}
          {order.roundUpAdjustment > 0 && <SummaryLine label="Rounding adjustment" value={`+${formatPeso(order.roundUpAdjustment)}`} />}
          <SummaryLine label="Paid" value={`−${formatPeso(order.amountPaid)}`} valueColor={theme.colors.success} />
          <View style={styles.invoiceGrandTotal}>
            <Text style={styles.invoiceTotalLabel}>{order.previousBalanceTotal > 0 ? 'Grand total · includes balance' : 'Grand total'}</Text>
            <Text style={styles.invoiceTotalValue}>{formatPeso(order.grandTotal)}</Text>
          </View>
          <SummaryLine label="Remaining balance" value={formatPeso(order.remainingBalance)} valueColor={order.remainingBalance > 0 ? theme.colors.danger : theme.colors.success} />
        </View>

        <View style={styles.invoiceStatusBadges}><DeliveryBadge order={order} /><PrintedBadge printed={order.printed} /></View>
        <View style={styles.invoiceStatusNote}>
          <MaterialIcons name={status.icon} size={17} color={status.color} accessible={false} />
          <Text style={[styles.invoiceStatusText, { color: status.color }]}>Payment status: {status.label}</Text>
        </View>
      </ScrollView>
      <View style={styles.invoiceDetailsFooter}>
        {order.status !== 'cancelled' && order.remainingBalance > 0 && (order.deliveryStatus === 'delivered'
          ? <Pressable onPress={onPay} accessibilityRole="button" style={[styles.footerButton, { backgroundColor: theme.colors.primary }]}><Text style={styles.paymentActionLabel}>Record payment</Text></Pressable>
          : <Text style={styles.infoSecondary}>Dispatch this invoice before recording payment.</Text>)}
        <View style={styles.paperSelection}>
          <View style={styles.paperSelectionRow}>
            <View style={styles.paperSelectionCopy}>
              <Text style={styles.paperLabel}>Prepare paper size</Text>
              <Text style={styles.paperName}>{INVOICE_PAPERS[paper].label}</Text>
              <Text style={styles.infoSecondary}>{INVOICE_PAPERS[paper].dimensions}</Text>
            </View>
            <Pressable accessibilityRole="button" accessibilityLabel="Change invoice paper size" accessibilityState={{ expanded: paperExpanded }} disabled={Boolean(exporting)} onPress={() => setPaperExpanded(value => !value)} style={styles.paperDropdown}>
              <Text style={styles.footerOutlineText}>{INVOICE_PAPERS[paper].label}</Text>
              <MaterialIcons name={paperExpanded ? 'expand-less' : 'expand-more'} size={20} color={theme.colors.primary} accessible={false} />
            </Pressable>
          </View>
          {paperExpanded && <View style={styles.invoiceStatusBadges}>{Object.entries(INVOICE_PAPERS).map(([key, option]) => <Pressable key={key} accessibilityRole="button" accessibilityLabel={`Paper size: ${option.label}`} accessibilityState={{ selected: paper === key }} onPress={() => { setPaper(key); setPaperExpanded(false); }} style={[styles.paperDropdown, paper === key && styles.paperOptionSelected]}><Text style={[styles.footerOutlineText, paper === key && styles.paperOptionLabelSelected]}>{option.label}</Text></Pressable>)}</View>}
          {!paperFit && <Text style={styles.paperWarning}>This invoice cannot fit on the selected paper. Choose a larger size or review the characters in the invoice.</Text>}
        </View>
        <View style={[styles.invoiceExportActions, width < 500 && styles.invoiceExportActionsCompact]}>
          <Pressable onPress={() => onExportPdf(paper)} disabled={Boolean(exporting) || !paperFit} accessibilityRole="button" accessibilityLabel={`Export ${invoiceNumber} as PDF`} style={({ pressed }) => [styles.invoiceExportButton, pressed && styles.pressed, exporting && styles.exportDisabled]}>
            <MaterialIcons name="picture-as-pdf" size={19} color={theme.colors.primary} accessible={false} />
            <Text style={styles.invoiceExportLabel}>{exporting === 'pdf' ? 'Preparing…' : 'Export PDF'}</Text>
          </Pressable>
          <Pressable onPress={onExportExcel} disabled={Boolean(exporting)} accessibilityRole="button" accessibilityLabel={`Export ${invoiceNumber} as Excel`} style={({ pressed }) => [styles.invoiceExportButton, pressed && styles.pressed, exporting && styles.exportDisabled]}>
            <MaterialIcons name="table-chart" size={19} color={theme.colors.primary} accessible={false} />
            <Text style={styles.invoiceExportLabel}>{exporting === 'excel' ? 'Preparing…' : 'Export Excel'}</Text>
          </Pressable>
          <Pressable onPress={() => onPrint(paper)} disabled={Boolean(exporting) || !paperFit} accessibilityRole="button" accessibilityLabel={`Print ${invoiceNumber}`} style={({ pressed }) => [styles.invoiceExportButton, styles.invoicePrintButton, width < 500 && styles.invoicePrintButtonCompact, pressed && styles.pressed, (exporting || !paperFit) && styles.exportDisabled]}>
            <MaterialIcons name="print" size={19} color={theme.colors.onPrimary} accessible={false} />
            <Text style={styles.invoicePrintLabel}>{exporting === 'print' ? 'Preparing…' : 'Print Invoice'}</Text>
          </Pressable>
        </View>
        {order.lifecycleStatus !== 'cancelled' ? (
          <View style={styles.invoiceManagementActions}>
            <Pressable onPress={onEdit} style={({ pressed }) => [styles.footerButton, styles.footerButtonOutline, pressed && styles.pressed]}>
              <Text style={styles.footerOutlineText}>Edit invoice</Text>
            </Pressable>
            {order.amountPaid === 0 && order.deliveryStatus !== 'delivered' ? (
              <Pressable onPress={onCancel} style={({ pressed }) => [styles.footerButton, styles.footerButtonOutline, pressed && styles.pressed]}>
                <Text style={styles.footerOutlineText}>Cancel invoice</Text>
              </Pressable>
            ) : null}
            {order.deliveryStatus !== 'delivered' && <Pressable onPress={onMarkDelivered} style={({ pressed }) => [styles.footerButton, styles.createSubmit, pressed && styles.pressed]}>
              <Text style={styles.createSubmitText}>Dispatch invoice</Text>
            </Pressable>}
          </View>
        ) : null}
      </View>
    </OverlayModal>
  );
}

function SummaryLine({ label, value, valueColor = theme.colors.text }) {
  return (
    <View style={styles.summaryLine}>
      <Text style={styles.summaryLabel}>{label}</Text>
      <Text style={[styles.summaryValue, { color: valueColor }]}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  quantityEntry: { width: 66, minHeight: 44, paddingHorizontal: 6, borderWidth: 1, borderColor: theme.colors.border, borderRadius: 8, textAlign: 'center', fontSize: 16, color: theme.colors.text },
  quantityEntryError: { borderColor: theme.colors.danger }, quantityError: { color: theme.colors.danger, fontSize: 14 },
  paymentActionLabel: { color: theme.colors.onPrimary, fontSize: 16, fontWeight: '600' },
  container: { flex: 1, backgroundColor: theme.colors.background },
  listContent: { width: '100%', maxWidth: theme.layout.maxContentWidth, alignSelf: 'center', padding: theme.spacing.lg, paddingBottom: theme.spacing['2xl'], flexGrow: 1 },
  headerContent: { gap: theme.spacing.md, marginBottom: theme.spacing.lg },
  headingBlock: { marginBottom: theme.spacing.xs },
  titleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: theme.spacing.sm },
  createButton: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4, borderRadius: 9, paddingHorizontal: theme.spacing.md, backgroundColor: theme.colors.primary },
  createButtonText: { color: theme.colors.onPrimary, fontSize: theme.fontSize.sm, fontWeight: theme.fontWeight.semibold },
  customerProfilesLink: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 7, alignSelf: 'flex-start', paddingHorizontal: theme.spacing.sm },
  customerProfilesLinkText: { color: theme.colors.primary, fontSize: theme.fontSize.sm, fontWeight: theme.fontWeight.semibold },
  pageHeadingBand: { marginHorizontal: -theme.spacing.lg, marginTop: -theme.spacing.lg, paddingHorizontal: theme.spacing.lg, paddingVertical: theme.spacing.md, backgroundColor: theme.colors.primary },
  title: { fontSize: theme.fontSize['2xl'], fontWeight: theme.fontWeight.bold, color: theme.colors.onPrimary },
  subtitle: { fontSize: theme.fontSize.sm, color: theme.colors.onPrimary, opacity: 0.82, marginTop: 4 },
  headerActionButton: { backgroundColor: theme.colors.surface },
  headerActionText: { color: theme.colors.primary },
  searchBox: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm, backgroundColor: theme.colors.surface, borderColor: theme.colors.border, borderWidth: 1, borderRadius: 10, paddingHorizontal: theme.spacing.md },
  searchInput: { flex: 1, minHeight: 46, fontSize: theme.fontSize.base, color: theme.colors.text, paddingVertical: theme.spacing.sm },
  clearSearch: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  filterGroupLabel: { color: theme.colors.text, fontSize: theme.fontSize.xs, fontWeight: theme.fontWeight.semibold, marginTop: theme.spacing.xs, marginBottom: 2 },
  filterList: { gap: theme.spacing.sm, paddingVertical: 2, paddingRight: theme.spacing.md },
  filterChip: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm, paddingHorizontal: theme.spacing.md, borderRadius: 10, backgroundColor: theme.colors.surfaceMuted },
  dateFilterRow: { flexDirection: 'row', gap: theme.spacing.xs, paddingVertical: theme.spacing.xs },
  dateFilterChip: { minHeight: 36, alignItems: 'center', justifyContent: 'center', paddingHorizontal: theme.spacing.md, borderWidth: 1, borderColor: theme.colors.border, borderRadius: 999, backgroundColor: theme.colors.surface },
  dateFilterChipSelected: { borderColor: theme.colors.primary, backgroundColor: theme.colors.primary },
  dateFilterLabel: { color: theme.colors.textLight, fontSize: theme.fontSize.xs, fontWeight: theme.fontWeight.semibold },
  dateFilterLabelSelected: { color: theme.colors.onPrimary },
  customDateRow: { flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.sm, paddingTop: theme.spacing.sm },
  dateInput: { minHeight: 44, flexGrow: 1, flexBasis: 145, paddingHorizontal: theme.spacing.sm, borderWidth: 1, borderColor: theme.colors.border, borderRadius: 9, color: theme.colors.text, backgroundColor: theme.colors.surface, fontSize: theme.fontSize.sm },
  filterChipSelected: { backgroundColor: theme.colors.primary },
  filterLabel: { fontSize: theme.fontSize.sm, fontWeight: theme.fontWeight.medium, color: theme.colors.textLight },
  filterLabelSelected: { color: theme.colors.onPrimary, fontWeight: theme.fontWeight.semibold },
  filterCount: { minWidth: 22, textAlign: 'center', fontSize: theme.fontSize.xs, fontWeight: theme.fontWeight.bold, color: theme.colors.textLight, overflow: 'hidden' },
  filterCountSelected: { color: theme.colors.onPrimary },
  orderCard: { backgroundColor: theme.colors.surface, borderRadius: 12, borderWidth: 1, borderColor: theme.colors.border, padding: theme.spacing.md, gap: theme.spacing.md },
  cardSeparator: { height: theme.spacing.md },
  cardTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: theme.spacing.sm },
  orderIdentity: { flex: 1, flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: theme.spacing.sm },
  orderNumber: { fontSize: theme.fontSize.base, fontWeight: theme.fontWeight.bold, color: theme.colors.text },
  statusBadge: { minHeight: 32, flexDirection: 'row', alignItems: 'center', gap: 4, borderRadius: 20, paddingHorizontal: 10, paddingVertical: 5 },
  statusText: { fontSize: theme.fontSize.xs, fontWeight: theme.fontWeight.semibold },
  orderDate: { fontSize: theme.fontSize.xs, color: theme.colors.textLight },
  cardMiddle: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: theme.spacing.sm },
  customerBlock: { flex: 1, minWidth: 0, gap: 3 },
  customerName: { fontSize: theme.fontSize.base, fontWeight: theme.fontWeight.semibold, color: theme.colors.text },
  customerContact: { fontSize: theme.fontSize.sm, color: theme.colors.textLight },
  itemMeta: { fontSize: theme.fontSize.xs, color: theme.colors.textLight, marginTop: 3 },
  totalBlock: { alignItems: 'flex-end', maxWidth: '47%' },
  totalCaption: { fontSize: theme.fontSize.xs, color: theme.colors.textLight },
  totalValue: { fontSize: theme.fontSize.lg, fontWeight: theme.fontWeight.bold, color: theme.colors.text, textAlign: 'right' },
  depositText: { fontSize: theme.fontSize.xs, color: theme.colors.success, marginTop: 2, textAlign: 'right' },
  balanceText: { fontSize: theme.fontSize.xs, color: theme.colors.danger, marginTop: 2, textAlign: 'right' },
  cardActions: { flexDirection: 'row', gap: theme.spacing.sm, borderTopWidth: 1, borderTopColor: theme.colors.border, paddingTop: theme.spacing.sm },
  secondaryButton: { minHeight: 44, flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, borderWidth: 1, borderColor: theme.colors.border, borderRadius: 9, paddingHorizontal: theme.spacing.sm },
  secondaryButtonText: { fontSize: theme.fontSize.sm, fontWeight: theme.fontWeight.semibold, color: theme.colors.primary },
  pressed: { opacity: 0.72 },
  emptyState: { flex: 1, minHeight: 280, alignItems: 'center', justifyContent: 'center', paddingHorizontal: theme.spacing.xl },
  emptyIcon: { width: 52, height: 52, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.colors.primarySoft, borderRadius: 16, marginBottom: theme.spacing.md },
  emptyTitle: { fontSize: theme.fontSize.lg, fontWeight: theme.fontWeight.bold, color: theme.colors.text },
  emptyText: { marginTop: theme.spacing.xs, fontSize: theme.fontSize.sm, color: theme.colors.textLight, textAlign: 'center', lineHeight: 21 },
  modalScrim: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: theme.spacing.md, backgroundColor: theme.colors.overlay },
  confirmationBackdrop: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: theme.spacing.lg, backgroundColor: theme.colors.overlay },
  confirmationCard: { width: '100%', maxWidth: 440, padding: theme.spacing.lg, borderWidth: 1, borderColor: theme.colors.border, borderRadius: 16, backgroundColor: theme.colors.surface, elevation: 8 },
  confirmationTitle: { color: theme.colors.text, fontSize: theme.fontSize.lg, fontWeight: theme.fontWeight.bold },
  confirmationCustomer: { color: theme.colors.text, fontSize: theme.fontSize.base, fontWeight: theme.fontWeight.semibold, marginTop: theme.spacing.md },
  confirmationLines: { color: theme.colors.textLight, fontSize: theme.fontSize.sm, marginTop: 2 },
  confirmationTotal: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: theme.spacing.md, padding: theme.spacing.md, borderRadius: 10, backgroundColor: theme.colors.primarySoft },
  confirmationTotalLabel: { color: theme.colors.primary, fontSize: theme.fontSize.sm, fontWeight: theme.fontWeight.semibold },
  confirmationTotalValue: { color: theme.colors.primary, fontSize: theme.fontSize.xl, fontWeight: theme.fontWeight.bold },
  confirmationDetail: { color: theme.colors.textLight, fontSize: theme.fontSize.sm, marginTop: theme.spacing.xs },
  confirmationNote: { color: theme.colors.primary, fontSize: theme.fontSize.sm, marginTop: theme.spacing.sm },
  confirmationActions: { flexDirection: 'row', justifyContent: 'flex-end', flexWrap: 'wrap', gap: theme.spacing.sm, marginTop: theme.spacing.lg },
  confirmationBack: { minHeight: 44, justifyContent: 'center', paddingHorizontal: theme.spacing.md, borderWidth: 1, borderColor: theme.colors.border, borderRadius: 9 },
  confirmationBackLabel: { color: theme.colors.text, fontSize: theme.fontSize.sm, fontWeight: theme.fontWeight.semibold },
  confirmationSubmit: { minHeight: 44, justifyContent: 'center', paddingHorizontal: theme.spacing.md, borderRadius: 9, backgroundColor: theme.colors.primary },
  confirmationSubmitLabel: { color: theme.colors.onPrimary, fontSize: theme.fontSize.sm, fontWeight: theme.fontWeight.bold },
  confirmationPressed: { opacity: 0.78 },
  fullScreenScrim: { flex: 1, backgroundColor: theme.colors.surface },
  modalPanel: { width: '100%', maxWidth: 560, maxHeight: '92%', backgroundColor: theme.colors.surface, borderRadius: 16, overflow: 'hidden' },
  fullScreenPanel: { flex: 1, width: '100%', backgroundColor: theme.colors.surface, overflow: 'hidden' },
  wideModalPanel: { maxWidth: 760 },
  modalHeader: { minHeight: 72, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: theme.spacing.md, paddingHorizontal: theme.spacing.lg, paddingVertical: theme.spacing.md, backgroundColor: theme.colors.primary },
  pickerPageHeader: { minHeight: 72, flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm, paddingHorizontal: theme.spacing.md, paddingVertical: theme.spacing.sm, backgroundColor: theme.colors.primary },
  pickerBackButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 10, backgroundColor: theme.colors.onPrimaryOverlay },
  modalHeading: { flex: 1 },
  modalTitle: { fontSize: theme.fontSize.lg, fontWeight: theme.fontWeight.bold, color: theme.colors.onPrimary },
  modalSubtitle: { fontSize: theme.fontSize.sm, color: theme.colors.onPrimaryMuted, marginTop: 3 },
  closeButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 10, backgroundColor: theme.colors.onPrimaryOverlay },
  modalBody: { padding: theme.spacing.lg, gap: theme.spacing.lg },
  createInvoiceScroll: { flex: 1 },
  createOrderBody: { padding: theme.spacing.lg, gap: theme.spacing.lg },
  invoiceStoreHeader: { minHeight: 116, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: theme.spacing.md, paddingHorizontal: theme.spacing.lg, paddingVertical: theme.spacing.md, backgroundColor: theme.colors.primary },
  invoiceStoreCopy: { flex: 1, minWidth: 0, alignItems: 'center' },
  invoiceStoreName: { color: theme.colors.onPrimary, fontSize: theme.fontSize.lg, fontWeight: theme.fontWeight.bold },
  invoiceStoreSubtitle: { color: theme.colors.onPrimaryMuted, fontSize: theme.fontSize.sm, marginTop: 2, textAlign: 'center' },
  invoiceHeaderClose: { position: 'absolute', right: theme.spacing.md },
  invoiceDraftMeta: { paddingHorizontal: theme.spacing.lg, paddingTop: theme.spacing.sm, paddingBottom: theme.spacing.lg, backgroundColor: theme.colors.surface },
  invoiceDraftMetaRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-end', justifyContent: 'space-between', gap: theme.spacing.md },
  invoiceNumberBlock: { flexDirection: 'row', alignItems: 'flex-end', gap: theme.spacing.xs },
  metaDate: { flexDirection: 'row', alignItems: 'flex-end', gap: theme.spacing.xs },
  metaCaption: { color: theme.colors.text, fontSize: theme.fontSize.sm, fontWeight: theme.fontWeight.medium },
  invoiceDraftNumber: { minWidth: 120, paddingBottom: 3, borderBottomWidth: 1, borderBottomColor: theme.colors.text, color: theme.colors.text, fontSize: theme.fontSize.xs },
  invoiceDraftDate: { minWidth: 132, paddingBottom: 3, borderBottomWidth: 1, borderBottomColor: theme.colors.text, color: theme.colors.text, fontSize: theme.fontSize.xs, textAlign: 'center' },
  metaValue: { color: theme.colors.text, fontSize: theme.fontSize.sm, fontWeight: theme.fontWeight.semibold, marginTop: 2 },
  createSection: { gap: theme.spacing.sm, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.colors.border, paddingTop: theme.spacing.md },
  sectionDivider: { height: StyleSheet.hairlineWidth, backgroundColor: theme.colors.border, marginVertical: theme.spacing.sm },
  createSectionTitle: { fontSize: theme.fontSize.base, fontWeight: theme.fontWeight.bold, color: theme.colors.text, marginBottom: theme.spacing.xs },
  addCustomerButton: { width: 42, height: 42, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: theme.colors.border, borderRadius: 8, backgroundColor: theme.colors.surface },
  sectionHeadingRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: theme.spacing.sm },
  sectionHeadingCopy: { flex: 1, minWidth: 0, gap: 2 },
  chooseProductsButton: { minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4, borderRadius: 8, backgroundColor: theme.colors.primary, paddingHorizontal: theme.spacing.sm },
  chooseProductsText: { color: theme.colors.onPrimary, fontSize: theme.fontSize.xs, fontWeight: theme.fontWeight.semibold },
  productsEmpty: { minHeight: 104, alignItems: 'center', justifyContent: 'center', gap: 5, borderWidth: 1, borderStyle: 'dashed', borderColor: theme.colors.border, borderRadius: 10, padding: theme.spacing.md },
  productsEmptyTitle: { color: theme.colors.text, fontSize: theme.fontSize.sm, fontWeight: theme.fontWeight.semibold },
  invoiceTableHeader: { minHeight: 40, flexDirection: 'row', alignItems: 'center', borderBottomWidth: 1, borderBottomColor: theme.colors.border },
  invoiceColumnHeading: { color: theme.colors.text, fontSize: theme.fontSize.sm, fontWeight: theme.fontWeight.semibold },
  invoiceProductColumn: { flex: 1, minWidth: 60 },
  invoiceQtyColumn: { width: 102, alignItems: 'center' },
  invoicePriceColumn: { width: 88, textAlign: 'right' },
  previewQuantityColumn: { width: 102, textAlign: 'center' },
  previewPriceColumn: { width: 88, textAlign: 'right' },
  invoiceProductRow: { minHeight: 64, flexDirection: 'row', alignItems: 'center', gap: 2, borderBottomWidth: 1, borderBottomColor: theme.colors.border, paddingVertical: theme.spacing.sm },
  invoiceProductNameBlock: { flex: 1, minWidth: 60, gap: 2 },
  invoiceProductName: { color: theme.colors.text, fontSize: theme.fontSize.sm, fontWeight: theme.fontWeight.semibold },
  invoiceQuantityButton: { width: 28, height: 40, alignItems: 'center', justifyContent: 'center', borderRadius: 6, backgroundColor: theme.colors.primarySoft },
  invoiceQuantityEntry: { width: 48, height: 40, borderWidth: 1, borderColor: theme.colors.border, borderRadius: 6, textAlign: 'center', color: theme.colors.text, fontSize: theme.fontSize.sm, paddingHorizontal: 2 },
  invoiceLinePrice: { color: theme.colors.text, fontSize: theme.fontSize.sm, fontWeight: theme.fontWeight.semibold },
  invoiceGrandTotalRow: { flexDirection: 'row', alignSelf: 'flex-end', width: '65%', justifyContent: 'space-between', alignItems: 'center', borderTopWidth: 1, borderTopColor: theme.colors.border, paddingTop: theme.spacing.md, marginTop: theme.spacing.md },
  invoiceGrandTotalLabel: { color: theme.colors.text, fontSize: theme.fontSize.base, fontWeight: theme.fontWeight.bold },
  invoiceGrandTotalValue: { color: theme.colors.primary, fontSize: theme.fontSize.lg, fontWeight: theme.fontWeight.bold },
  selectedProductCard: { gap: theme.spacing.sm, borderWidth: 1, borderColor: theme.colors.border, borderRadius: 10, padding: theme.spacing.md },
  customerMode: { flexDirection: 'row', gap: theme.spacing.sm, marginBottom: theme.spacing.xs },
  customerModeButton: { minHeight: 46, flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: theme.spacing.xs, borderWidth: 1, borderColor: theme.colors.border, borderRadius: 9 },
  customerModeButtonSelected: { borderColor: theme.colors.primary, backgroundColor: theme.colors.primarySoft },
  customerModeText: { fontSize: theme.fontSize.sm, fontWeight: theme.fontWeight.medium, color: theme.colors.textLight },
  customerModeTextSelected: { color: theme.colors.primary, fontWeight: theme.fontWeight.semibold },
  newCustomerFields: { gap: theme.spacing.sm },
  customerSearchRow: { flexDirection: 'row', alignItems: 'stretch', gap: theme.spacing.sm },
  customerSearchBox: { flex: 1, minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm, paddingHorizontal: theme.spacing.md, borderWidth: 1, borderColor: theme.colors.border, borderRadius: 9, backgroundColor: theme.colors.surface },
  customerBrowseButton: { width: 52, minHeight: 52, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: theme.colors.border, borderRadius: 9, backgroundColor: theme.colors.primarySoft },
  customerAutocomplete: { gap: theme.spacing.xs, marginTop: 2, padding: theme.spacing.xs, borderWidth: 1, borderColor: theme.colors.border, borderRadius: 10, backgroundColor: theme.colors.surfaceMuted },
  customerSuggestion: { minHeight: 64, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: theme.spacing.md, paddingHorizontal: theme.spacing.md, paddingVertical: theme.spacing.sm, borderWidth: 1, borderColor: theme.colors.border, borderRadius: 8, backgroundColor: theme.colors.surface },
  customerSuggestionHint: { paddingHorizontal: theme.spacing.sm, paddingVertical: theme.spacing.xs, color: theme.colors.textLight, fontSize: theme.fontSize.xs },
  customerPickerSearch: { minHeight: 54, flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm, margin: theme.spacing.md, paddingHorizontal: theme.spacing.md, borderWidth: 1, borderColor: theme.colors.border, borderRadius: 9, backgroundColor: theme.colors.surface },
  customerSearchInput: { flex: 1, minHeight: 46, color: theme.colors.text, fontSize: theme.fontSize.sm },
  customerPickerList: { flexGrow: 1, gap: theme.spacing.sm, paddingHorizontal: theme.spacing.md, paddingBottom: theme.spacing.xl },
  customerPickerEmpty: { padding: theme.spacing.lg, color: theme.colors.textLight, fontSize: theme.fontSize.sm, textAlign: 'center' },
  newCustomerNotice: { color: theme.colors.primary, fontSize: theme.fontSize.sm, fontWeight: theme.fontWeight.semibold, paddingVertical: theme.spacing.xs },
  requiredMarker: { color: theme.colors.danger, fontSize: theme.fontSize.sm, fontWeight: theme.fontWeight.bold },
  optionalMarker: { color: theme.colors.textLight, fontSize: theme.fontSize.xs, fontWeight: theme.fontWeight.regular },
  createCustomerOption: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm, paddingHorizontal: theme.spacing.md, borderWidth: 1, borderColor: theme.colors.primary, borderRadius: 9, backgroundColor: theme.colors.primarySoft },
  createCustomerOptionText: { flex: 1, color: theme.colors.primary, fontSize: theme.fontSize.sm, fontWeight: theme.fontWeight.semibold },
  duplicateCustomerNotice: { color: theme.colors.danger, fontSize: theme.fontSize.sm, fontWeight: theme.fontWeight.medium },
  customerInput: { minHeight: 48, paddingHorizontal: theme.spacing.md, borderWidth: 1, borderColor: theme.colors.border, borderRadius: 9, color: theme.colors.text, fontSize: theme.fontSize.sm },
  customerOption: { minHeight: 60, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: theme.spacing.md, paddingVertical: theme.spacing.sm, borderWidth: 1, borderColor: theme.colors.border, borderRadius: 9 },
  customerOptionSelected: { borderColor: theme.colors.primary, backgroundColor: theme.colors.primarySoft },
  customerOptionText: { gap: 2 },
  openInvoiceNotice: { gap: theme.spacing.xs, padding: theme.spacing.md, borderRadius: 10, backgroundColor: theme.colors.primarySoft },
  openInvoiceTitle: { color: theme.colors.primary, fontSize: theme.fontSize.sm, fontWeight: theme.fontWeight.bold, marginBottom: 2 },
  openInvoiceRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: theme.spacing.sm, paddingTop: theme.spacing.xs, borderTopWidth: 1, borderTopColor: theme.colors.border },
  openInvoiceCopy: { flex: 1, gap: 2 },
  openInvoiceBalance: { alignItems: 'flex-end' },
  openInvoiceNumber: { color: theme.colors.text, fontSize: theme.fontSize.xs, fontWeight: theme.fontWeight.semibold },
  openInvoiceAmount: { color: theme.colors.danger, fontSize: theme.fontSize.sm, fontWeight: theme.fontWeight.bold },
  openInvoiceHelp: { color: theme.colors.primary, fontSize: theme.fontSize.xs, marginTop: theme.spacing.xs },
  caseProductOption: { gap: theme.spacing.sm, paddingVertical: theme.spacing.md, borderBottomWidth: 1, borderBottomColor: theme.colors.border },
  packLabelBlock: { flex: 1, minWidth: 130, gap: 2 },
  packLabel: { color: theme.colors.text, fontSize: theme.fontSize.sm, fontWeight: theme.fontWeight.semibold },
  caseQuantityRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: theme.spacing.sm },
  productOptionInfo: { flex: 1, gap: 3 },
  quantityControls: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm },
  quantityButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 9, backgroundColor: theme.colors.primarySoft },
  quantityButtonDisabled: { opacity: 0.45 },
  createOrderFooter: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: theme.spacing.md, padding: theme.spacing.md, borderTopWidth: 1, borderTopColor: theme.colors.border, backgroundColor: theme.colors.background },
  createTotal: { gap: 2 },
  createTotalValue: { fontSize: theme.fontSize.lg, fontWeight: theme.fontWeight.bold, color: theme.colors.text },
  createSubmit: { minHeight: 46, alignItems: 'center', justifyContent: 'center', borderRadius: 9, paddingHorizontal: theme.spacing.lg, backgroundColor: theme.colors.primary },
  createSubmitDisabled: { opacity: 0.45 },
  createSubmitText: { fontSize: theme.fontSize.sm, fontWeight: theme.fontWeight.semibold, color: theme.colors.onPrimary },
  infoGroup: { padding: theme.spacing.md, gap: 4, borderRadius: 10, backgroundColor: theme.colors.background },
  sectionLabel: { marginBottom: theme.spacing.sm, fontSize: theme.fontSize.xs, fontWeight: theme.fontWeight.bold, color: theme.colors.textLight, textTransform: 'uppercase', letterSpacing: 0.3 },
  infoPrimary: { fontSize: theme.fontSize.base, fontWeight: theme.fontWeight.semibold, color: theme.colors.text },
  infoSecondary: { fontSize: theme.fontSize.sm, color: theme.colors.textLight, lineHeight: 20 },
  infoLine: { minHeight: 28, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: theme.spacing.sm },
  infoValue: { fontSize: theme.fontSize.sm, fontWeight: theme.fontWeight.semibold, color: theme.colors.text },
  itemRow: { minHeight: 60, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: theme.spacing.md, borderBottomWidth: 1, borderBottomColor: theme.colors.border },
  itemDescription: { flex: 1, minWidth: 0, gap: 2 },
  itemName: { fontSize: theme.fontSize.sm, fontWeight: theme.fontWeight.semibold, color: theme.colors.text },
  itemAmount: { fontSize: theme.fontSize.sm, fontWeight: theme.fontWeight.semibold, color: theme.colors.text, textAlign: 'right' },
  grandTotalRow: { flexDirection: 'row', justifyContent: 'space-between', gap: theme.spacing.sm, paddingTop: theme.spacing.md, borderTopWidth: 1, borderTopColor: theme.colors.border },
  grandTotalLabel: { fontSize: theme.fontSize.base, fontWeight: theme.fontWeight.bold, color: theme.colors.text },
  grandTotalValue: { fontSize: theme.fontSize.base, fontWeight: theme.fontWeight.bold, color: theme.colors.primary },
  modalFooter: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', gap: theme.spacing.sm, padding: theme.spacing.md, borderTopWidth: 1, borderTopColor: theme.colors.border, backgroundColor: theme.colors.background },
  invoiceStatusBadges: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: theme.spacing.xs },
  printedBadge: { flexDirection: 'row', alignSelf: 'flex-start', alignItems: 'center', gap: 5, paddingVertical: 5, paddingHorizontal: 8, borderRadius: 7 },
  printedBadgeLabel: { fontSize: 14, fontWeight: '600' },
  paperSelection: { padding: theme.spacing.sm, backgroundColor: theme.colors.primarySoft, borderRadius: 9, gap: theme.spacing.xs },
  paperSelectionRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: theme.spacing.sm },
  paperSelectionCopy: { flexGrow: 1, flexShrink: 1, minWidth: 130, gap: 2 },
  paperLabel: { color: theme.colors.primary, fontSize: theme.fontSize.xs, fontWeight: theme.fontWeight.medium },
  paperName: { color: theme.colors.primary, fontSize: theme.fontSize.lg, fontWeight: theme.fontWeight.bold },
  paperDropdown: { minHeight: 44, minWidth: 100, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: theme.spacing.xs, paddingHorizontal: theme.spacing.sm, backgroundColor: theme.colors.surface, borderWidth: 1, borderColor: theme.colors.border, borderRadius: 9 },
  paperOptionSelected: { backgroundColor: theme.colors.primary, borderColor: theme.colors.primary },
  paperOptionLabelSelected: { color: theme.colors.onPrimary },
  paperWarning: { color: theme.colors.warning, fontSize: theme.fontSize.xs },
  invoiceDetailsPanel: { maxWidth: 980 },
  invoiceDetailsFooter: { gap: theme.spacing.sm, padding: theme.spacing.md, borderTopWidth: 1, borderTopColor: theme.colors.border, backgroundColor: theme.colors.background },
  invoiceManagementActions: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', gap: theme.spacing.sm },
  invoiceExportActions: { flexDirection: 'row', gap: theme.spacing.sm },
  invoiceExportActionsCompact: { flexWrap: 'wrap' },
  invoicePrintButton: { backgroundColor: theme.colors.primary },
  invoicePrintButtonCompact: { flexBasis: '100%' },
  invoicePrintLabel: { color: theme.colors.onPrimary, fontSize: theme.fontSize.sm, fontWeight: theme.fontWeight.semibold },
  invoiceExportButton: { minHeight: 48, flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: theme.spacing.xs, paddingHorizontal: theme.spacing.sm, borderRadius: 9, backgroundColor: theme.colors.primarySoft },
  invoiceExportLabel: { color: theme.colors.primary, fontSize: theme.fontSize.sm, fontWeight: theme.fontWeight.semibold },
  exportDisabled: { opacity: 0.6 },
  footerButton: { minHeight: 48, minWidth: 112, alignItems: 'center', justifyContent: 'center', borderRadius: 9, paddingHorizontal: theme.spacing.lg },
  footerButtonOutline: { borderWidth: 1, borderColor: theme.colors.border, backgroundColor: theme.colors.surface },
  footerOutlineText: { fontSize: theme.fontSize.sm, fontWeight: theme.fontWeight.semibold, color: theme.colors.text },
  invoiceBody: { padding: theme.spacing.lg, gap: theme.spacing.lg },
  invoicePreviewScroll: { flex: 1 },
  invoiceBrandRow: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: theme.spacing.md },
  invoiceBusiness: { flex: 1, gap: 3 },
  businessName: { fontSize: theme.fontSize.lg, fontWeight: theme.fontWeight.bold, color: theme.colors.text, marginBottom: 2 },
  invoiceMark: { alignItems: 'flex-end', gap: 3 },
  invoiceMarkText: { backgroundColor: theme.colors.primary, color: theme.colors.onPrimary, fontSize: theme.fontSize.xs, fontWeight: theme.fontWeight.bold, paddingHorizontal: theme.spacing.sm, paddingVertical: 5, borderRadius: 6, overflow: 'hidden' },
  invoiceNumber: { fontSize: theme.fontSize.sm, fontWeight: theme.fontWeight.bold, color: theme.colors.text, textAlign: 'right' },
  billedTo: { padding: theme.spacing.md, gap: 3, borderWidth: 1, borderColor: theme.colors.border, borderRadius: 10, backgroundColor: theme.colors.background },
  invoiceCustomerBlock: { gap: 4 },
  invoiceCustomerLine: { minHeight: 30, flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm, borderBottomWidth: 1, borderBottomColor: theme.colors.border, paddingVertical: 4 },
  invoiceCustomerLabel: { width: 112, color: theme.colors.text, fontSize: theme.fontSize.xs, fontWeight: theme.fontWeight.semibold },
  invoiceCustomerValue: { flex: 1, color: theme.colors.text, fontSize: theme.fontSize.sm },
  invoiceCustomerNameValue: { flex: 1, color: theme.colors.text, fontSize: theme.fontSize.md, fontWeight: theme.fontWeight.bold },
  invoiceItem: { minHeight: 60, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: theme.spacing.md, paddingVertical: theme.spacing.sm, borderBottomWidth: 1, borderBottomColor: theme.colors.border },
  previewQuantity: { width: 102, color: theme.colors.text, fontSize: theme.fontSize.sm, textAlign: 'center' },
  previewAmount: { width: 88, color: theme.colors.text, fontSize: theme.fontSize.sm, fontWeight: theme.fontWeight.semibold, textAlign: 'right' },
  invoiceSummary: { width: '100%', maxWidth: 340, alignSelf: 'flex-end', gap: theme.spacing.sm },
  summaryLine: { minHeight: 28, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: theme.spacing.sm },
  summaryLabel: { flex: 1, fontSize: theme.fontSize.sm, color: theme.colors.textLight },
  summaryValue: { fontSize: theme.fontSize.sm, fontWeight: theme.fontWeight.medium, textAlign: 'right' },
  invoiceGrandTotal: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: theme.spacing.sm, paddingHorizontal: theme.spacing.md, borderRadius: 9, backgroundColor: theme.colors.primary },
  invoiceTotalLabel: { fontSize: theme.fontSize.base, fontWeight: theme.fontWeight.bold, color: theme.colors.onPrimary },
  invoiceTotalValue: { fontSize: theme.fontSize.base, fontWeight: theme.fontWeight.bold, color: theme.colors.onPrimary },
  invoiceStatusNote: { minHeight: 40, flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm, padding: theme.spacing.sm, borderRadius: 8, backgroundColor: theme.colors.background },
  invoiceStatusText: { fontSize: theme.fontSize.sm, fontWeight: theme.fontWeight.medium },
});
