import React, { useEffect } from 'react';
import { StatusBar } from 'expo-status-bar';
import * as Notifications from 'expo-notifications';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AppNavigator } from './src/navigation/AppNavigator';
import { Icon } from './src/components/Icon';
import { SyncAuthProvider, useSyncAuth } from './src/auth/SyncAuthContext';
import { AppThemeProvider, useAppTheme } from './src/theme';
import { ToastProvider } from './src/ui/toast';
import {
  syncPushNotificationsForCurrentUser,
  unregisterStoredPushNotifications,
} from './src/services/notificationService';

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldPlaySound: false,
    shouldSetBadge: false,
    shouldShowBanner: true,
    shouldShowList: true,
  }),
});

export default function App() {
  return (
    <SafeAreaProvider>
      <AppThemeProvider>
        <AppShell />
      </AppThemeProvider>
    </SafeAreaProvider>
  );
}

function AppShell() {
  const { colors, isDark, isReady } = useAppTheme();

  if (!isReady) {
    return (
      <View style={[styles.bootSplash, { backgroundColor: colors.background }]}>
        <StatusBar style={isDark ? 'light' : 'dark'} />
        <View style={[styles.bootBadge, { backgroundColor: colors.surfaceMuted, borderColor: colors.border }]}>
          <Icon name="routes" size={38} color={colors.primary} />
        </View>
        <ActivityIndicator size="small" color={colors.primary} />
      </View>
    );
  }

  return (
    <View style={[styles.appRoot, { backgroundColor: colors.background }]}>
      <StatusBar style={isDark ? 'light' : 'dark'} />
      <SyncAuthProvider>
        <ToastProvider>
          <PushNotificationBridge />
          <AppNavigator />
        </ToastProvider>
      </SyncAuthProvider>
    </View>
  );
}

function PushNotificationBridge() {
  const { isAuthenticated } = useSyncAuth();

  useEffect(() => {
    const sync = async () => {
      try {
        if (isAuthenticated) {
          await syncPushNotificationsForCurrentUser();
        } else {
          await unregisterStoredPushNotifications();
        }
      } catch (error) {
        console.warn(
          '[push] auth sync failed:',
          error instanceof Error ? error.message : 'unknown error'
        );
      }
    };

    sync();
  }, [isAuthenticated]);

  return null;
}

const styles = StyleSheet.create({
  appRoot: {
    flex: 1,
  },
  bootSplash: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 18,
  },
  bootBadge: {
    width: 84,
    height: 84,
    borderRadius: 28,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
  },
});
