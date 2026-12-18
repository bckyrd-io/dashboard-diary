import React from 'react';
import { StatusBar } from 'expo-status-bar';
import { ActivityIndicator, View } from 'react-native';
import { NavigationContainer } from '@react-navigation/native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { AuthProvider, useAuth } from './src/context/AuthContext';
import { BrandProvider, useBrand } from './src/context/BrandContext';
import { OfflineProvider } from './src/context/OfflineContext';
import { CartProvider } from './src/context/CartContext';
import { TransferProvider } from './src/context/TransferContext';
import AppNavigator from './src/navigation/AppNavigator';
import { Theme } from './src/constants/Theme';

function AppContent() {
  const { loading } = useAuth();
  // Subscribe to brand changes so the loading spinner repaints with the accent.
  useBrand();

  if (loading) {
    return (
      <View style={{ flex: 1, backgroundColor: Theme.background, alignItems: 'center', justifyContent: 'center' }}>
        <ActivityIndicator size="large" color={Theme.primary} />
      </View>
    );
  }

  return (
    <>
      <AppNavigator />
      <StatusBar style="auto" />
    </>
  );
}

export default function App() {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <BrandProvider>
          <AuthProvider>
            <OfflineProvider>
              <CartProvider>
                <TransferProvider>
                  <NavigationContainer>
                    <AppContent />
                  </NavigationContainer>
                </TransferProvider>
              </CartProvider>
            </OfflineProvider>
          </AuthProvider>
        </BrandProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

