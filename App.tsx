import React, { useEffect, useState } from 'react';
import { StatusBar } from 'expo-status-bar';
import * as Notifications from 'expo-notifications';
import { ActivityIndicator, AppState, StyleSheet, View } from 'react-native';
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
import {
  addAppVersionListener,
  checkAppVersionRequirement,
  getAppVersionStatus,
  type AppVersionStatus,
} from './src/services/appVersionGate';
import { getSyncAccount } from './src/database/syncRepository';
import { UpdateRequiredScreen } from './src/screens/UpdateRequiredScreen';
import { flushFeedbackQueue } from './src/services/feedbackService';
import { resolveReleaseNotesOnStartup } from './src/services/releaseNotesService';
import { ReleaseNotesSheet } from './src/components/ReleaseNotesSheet';
import type { ReleaseNote } from './src/config/releaseNotes';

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
      <AppVersionGate>
        <SyncAuthProvider>
          <ToastProvider>
            <PushNotificationBridge />
            <FeedbackQueueBridge />
            <ReleaseNotesBridge />
            <AppNavigator />
          </ToastProvider>
        </SyncAuthProvider>
      </AppVersionGate>
    </View>
  );
}

/**
 * Zeď pro verze, které už server nepodporuje.
 *
 * Kontrola na startu je jen kvůli UX — ať uživatel vidí, co se děje, místo
 * chyby u každé akce. Vynucení drží server (426 Upgrade Required), takže se
 * tudy nedá nic obejít. Když server neodpoví, aplikace běží dál: je to
 * offline-first appka a nedostupný server nesmí znamenat zamčenou appku.
 */
function AppVersionGate({ children }: { children: React.ReactNode }) {
  const [status, setStatus] = useState<AppVersionStatus>(getAppVersionStatus);

  useEffect(() => {
    const unsubscribe = addAppVersionListener(setStatus);

    const check = async () => {
      try {
        const account = await getSyncAccount();
        await checkAppVersionRequirement(account.config.server_url);
      } catch (error) {
        console.warn(
          '[app-version] check failed:',
          error instanceof Error ? error.message : 'unknown error'
        );
      }
    };

    void check();
    return unsubscribe;
  }, []);

  if (!status.supported) {
    return <UpdateRequiredScreen status={status} />;
  }

  return <>{children}</>;
}

/**
 * Ukáže jednou po aktualizaci panel s novinkami.
 *
 * Rozhodnutí i zápis „tuhle verzi už viděl" dělá `releaseNotesService`, tady
 * zůstává jen zobrazení. Čerstvá instalace nic nedostane.
 */
function ReleaseNotesBridge() {
  const [note, setNote] = useState<ReleaseNote | null>(null);

  useEffect(() => {
    resolveReleaseNotesOnStartup()
      .then((decision) => setNote(decision.note))
      .catch((error) => {
        // Novinky jsou ozdoba. Když se nepovedou, appka jede dál.
        console.warn(
          '[release-notes] check failed:',
          error instanceof Error ? error.message : 'unknown error'
        );
      });
  }, []);

  return (
    <ReleaseNotesSheet visible={note !== null} note={note} onClose={() => setNote(null)} />
  );
}

/**
 * Dosílá zpětnou vazbu, která zůstala v lokální frontě.
 *
 * Zkouší to při startu a při každém návratu aplikace do popředí — tedy právě
 * ve chvílích, kdy se nejčastěji obnoví připojení. Chyby jsou tiché: zpráva
 * zůstává ve frontě a zkusí se znovu, uživatele tím nemá smysl otravovat.
 */
function FeedbackQueueBridge() {
  useEffect(() => {
    const flush = async () => {
      try {
        const result = await flushFeedbackQueue();
        if (result.sent > 0) {
          console.log(`[feedback] odesláno z fronty: ${result.sent}`);
        }
      } catch (error) {
        console.warn(
          '[feedback] flush failed:',
          error instanceof Error ? error.message : 'unknown error'
        );
      }
    };

    void flush();

    const subscription = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        void flush();
      }
    });

    return () => subscription.remove();
  }, []);

  return null;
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
