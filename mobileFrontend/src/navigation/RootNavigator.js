import React from 'react';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { MaterialIcons } from '@expo/vector-icons';
import { useApp } from '../context/AppContext';
import { LoginScreen } from '../screens/LoginScreen';
import { CustomerCreditsScreen } from '../screens/CustomerCreditsScreen';
import { ProfileScreen } from '../screens/ProfileScreen';
import { DashboardScreen } from '../screens/DashboardScreen';
import {
  OrdersScreen,
  InventoryScreen,
  SupplierOrdersScreen,
  BalancesScreen,
  CustomerProfilesScreen,
  GCashTransactionsScreen,
  BankTransferTransactionsScreen,
} from '../screens/index';
import theme from '../styles/theme';

const Stack = createNativeStackNavigator();
const Tab = createBottomTabNavigator();

const stackScreenOptions = {
  headerStyle: { backgroundColor: theme.colors.surface },
  headerTintColor: theme.colors.text,
  headerTitleStyle: { fontSize: theme.fontSize.lg, fontWeight: theme.fontWeight.semibold },
  headerShadowVisible: false,
};

function createStackScreen(title, component) {
  return function AppStackScreen() {
    return (
      <Stack.Navigator screenOptions={stackScreenOptions}>
        <Stack.Screen name={`${title}Main`} component={component} options={{ title, headerShown: false }} />
      </Stack.Navigator>
    );
  };
}

const DashboardStackScreen = createStackScreen('Dashboard', DashboardScreen);
function OrdersStackScreen() {
  return (
    <Stack.Navigator screenOptions={stackScreenOptions}>
      <Stack.Screen name="InvoicesMain" component={OrdersScreen} options={{ title: 'Invoices', headerShown: false }} />
      <Stack.Screen name="CustomerProfiles" component={CustomerProfilesScreen} options={{ title: 'View customers', headerShown: false }} />
    </Stack.Navigator>
  );
}
const InventoryStackScreen = createStackScreen('Inventory', InventoryScreen);
const SupplierOrdersStackScreen = createStackScreen('Purchases', SupplierOrdersScreen);
function BalancesStackScreen() {
  return (
    <Stack.Navigator screenOptions={stackScreenOptions}>
      <Stack.Screen name="BalancesMain" component={BalancesScreen} options={{ title: 'Balances', headerShown: false }} />
      <Stack.Screen name="CustomerCredits" component={CustomerCreditsScreen} options={{ title: 'Customer credits', headerShown: false }} />
      <Stack.Screen name="GCashTransactions" component={GCashTransactionsScreen} options={{ title: 'GCash', headerShown: false }} />
      <Stack.Screen name="BankTransferTransactions" component={BankTransferTransactionsScreen} options={{ title: 'Bank Transfer', headerShown: false }} />
    </Stack.Navigator>
  );
}

const tabIcons = {
  Dashboard: 'dashboard',
  Invoices: 'receipt-long',
  Inventory: 'inventory',
  Orders: 'local-shipping',
  Balances: 'account-balance',
  Profile: 'account-circle',
};
const tabLabels = {
  Dashboard: 'Home',
  Invoices: 'Invoice',
  Inventory: 'Inventory',
  Orders: 'Purchases',
  Balances: 'Balance',
  Profile: 'Profile',
};

function HomeTabsScreen() {
  return (
    <Tab.Navigator
      screenOptions={({ route }) => ({
        tabBarIcon: ({ color, size }) => (
          <MaterialIcons name={tabIcons[route.name]} size={size} color={color} />
        ),
        tabBarLabel: tabLabels[route.name],
        tabBarActiveTintColor: theme.colors.primary,
        tabBarInactiveTintColor: theme.colors.textLight,
        tabBarLabelStyle: { fontSize: 12, fontWeight: theme.fontWeight.medium },
        tabBarItemStyle: { paddingVertical: 4 },
        tabBarStyle: {
          minHeight: 64,
          paddingTop: 5,
          backgroundColor: theme.colors.surface,
          borderTopColor: theme.colors.border,
          borderTopWidth: 1,
        },
        headerShown: false,
      })}
    >
      <Tab.Screen name="Dashboard" component={DashboardStackScreen} />
      <Tab.Screen name="Invoices" component={OrdersStackScreen} />
      <Tab.Screen name="Inventory" component={InventoryStackScreen} />
      <Tab.Screen name="Orders" component={SupplierOrdersStackScreen} />
      <Tab.Screen name="Balances" component={BalancesStackScreen} />
      <Tab.Screen name="Profile" component={ProfileScreen} />
    </Tab.Navigator>
  );
}

export function RootNavigator() {
  const { isLoggedIn } = useApp();

  return (
    <Stack.Navigator screenOptions={{ headerShown: false }}>
      {!isLoggedIn ? (
        <Stack.Screen
          name="Login"
          component={LoginScreen}
          options={{ animationEnabled: false }}
        />
      ) : (
        <Stack.Screen
          name="HomeTabs"
          component={HomeTabsScreen}
          options={{ animationEnabled: false }}
        />
      )}
    </Stack.Navigator>
  );
}
