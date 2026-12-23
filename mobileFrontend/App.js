import React from 'react';
import { NavigationContainer } from '@react-navigation/native';
import { StatusBar } from 'expo-status-bar';
import { AppProvider } from './src/context/AppContext';
import { RootNavigator } from './src/navigation/RootNavigator';
import { DataSyncGate } from './src/components/DataSyncGate';
import { AppDialogHost } from './src/components/ui/AppDialogHost';
import theme from './src/styles/theme';

export default function App() {
  return (
    <AppProvider>
      <StatusBar hidden={false} style="light" backgroundColor={theme.colors.primary} />
      <NavigationContainer>
        <DataSyncGate><RootNavigator /></DataSyncGate>
      </NavigationContainer>
      <AppDialogHost />
    </AppProvider>
  );
}
