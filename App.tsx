import React, { useEffect, useState } from 'react';
import { StatusBar } from 'expo-status-bar';
import * as Notifications from 'expo-notifications';
import { ActivityIndicator, AppState, StyleSheet, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AppNavigator } from './src/navigation/AppNavigator';
import { Icon } from './src/components/Icon';
import { SyncAuthProvider, useSyncAuth } from './src/auth/SyncAuthContext';
import { startAutoSync, stopAutoSync } from './src/services/autoSyncService';
import { AppThemeProvider, useAppTheme } from './src/theme';
import { ToastProvider, useToast } from './src/ui/toast';
import { AreaModeProvider } from './src/context/AreaModeContext';
import { ModeratorProvider } from './src/context/ModeratorContext';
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
import { UpdateRequiredSheet } from './src/components/UpdateRequiredSheet';
import { flushFeedbackQueue } from './src/services/feedbackService';
import {
  closeStaleSessionIfNeeded,
  ensureSessionIdleCategory,
  formatIdleHours,
  handleSessionIdleAction,
  syncSessionIdleReminder,
} from './src/services/sessionGuardService';
import { resolveReleaseNotesOnStartup } from './src/services/releaseNotesService';
import { ReleaseNotesSheet } from './src/components/ReleaseNotesSheet';
import type { ReleaseNote } from './src/config/releaseNotes';
import { AppErrorBoundary } from './src/components/AppErrorBoundary';
import { initCrashReporting } from './src/services/crashReporting';
import { checkPlayUpdateOnStart } from './src/services/playUpdateService';

// Hned při načtení modulu, ať se zachytí i pády během startu.
initCrashReporting();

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
      <AppErrorBoundary>
      <AppVersionGate>
        <SyncAuthProvider>
          <ToastProvider>
            {/*
              Režim oblasti obaluje navigaci, protože na něm závisí i podoba
              dolní lišty - v oblasti je kratší.
            */}
            <ModeratorProvider>
              <AreaModeProvider>
              <AutoSyncBridge />
              <PushNotificationBridge />
              <SessionGuardBridge />
              <FeedbackQueueBridge />
              <ReleaseNotesBridge />
              <AppNavigator />
              </AreaModeProvider>
            </ModeratorProvider>
          </ToastProvider>
        </SyncAuthProvider>
      </AppVersionGate>
      </AppErrorBoundary>
    </View>
  );
}

/**
 * Upozornění na verzi, kterou už server nepodporuje.
 *
 * Není to zeď: appka běží dál v offline režimu nad lokální SQLite. Server si
 * svoje stejně ohlídá sám (426 Upgrade Required), takže se nic neobchází —
 * jen uživatele neodstřihneme od vlastního deníku, když je pod skalami bez
 * signálu a aktualizovat ani nemůže.
 *
 * Panel se ukáže jednou za spuštění. Po zavření se znovu neotevírá, aby
 * neskákal přes obrazovku při každém dalším requestu, kterému server odpoví
 * 426.
 */
function AppVersionGate({ children }: { children: React.ReactNode }) {
  const [status, setStatus] = useState<AppVersionStatus>(getAppVersionStatus);
  const [dismissed, setDismissed] = useState(false);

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
    // Nabídka nové verze přímo z Obchodu Play, nezávisle na serveru.
    void checkPlayUpdateOnStart();
    return unsubscribe;
  }, []);

  return (
    <>
      {children}
      <UpdateRequiredSheet
        visible={!status.supported && !dismissed}
        status={status}
        onClose={() => setDismissed(true)}
      />
    </>
  );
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

/**
 * Hlídač zapomenuté session.
 *
 * Při startu a při každém návratu do popředí zavře session, která je nečinná
 * víc než 12 hodin (s `ended_at` podle poslední aktivity), a srovná
 * naplánovanou připomínku „Lezeš ještě?". Zároveň obsluhuje tlačítka z té
 * notifikace, včetně stavu, kdy appka zrovna neběží na popředí.
 */
function SessionGuardBridge() {
  const toast = useToast();

  useEffect(() => {
    const check = async () => {
      try {
        const result = await closeStaleSessionIfNeeded();
        if (result.closed) {
          // Uživatel musí vědět, že se mu session zavřela sama, a k jakému
          // času - jinak by si myslel, že o data přišel.
          toast.show({
            title: 'Session ukončena',
            message: `"${result.sessionName}" běžela ${formatIdleHours(
              result.idleHours
            )} bez výstupu, tak jsme ji uzavřeli k poslednímu zápisu.`,
            variant: 'info',
            durationMs: 6000,
          });
        }
        await syncSessionIdleReminder();
      } catch (error) {
        // Hlídač je pojistka, ne funkce, bez které by appka nejela.
        console.warn(
          '[session-guard] kontrola selhala:',
          error instanceof Error ? error.message : 'neznámá chyba'
        );
      }
    };

    void ensureSessionIdleCategory();
    void check();

    const appStateSubscription = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        void check();
      }
    });

    const responseSubscription = Notifications.addNotificationResponseReceivedListener((response) => {
      if (response.notification.request.content.data?.type !== 'session_idle') {
        return;
      }

      handleSessionIdleAction(response.actionIdentifier).catch((error) => {
        console.warn(
          '[session-guard] akce z notifikace selhala:',
          error instanceof Error ? error.message : 'neznámá chyba'
        );
      });
    });

    return () => {
      appStateSubscription.remove();
      responseSubscription.remove();
    };
  }, [toast]);

  return null;
}

/**
 * Synchronizace běží po celou dobu, kdy je uživatel přihlášený. Nic ji
 * nezapíná ani nevypíná, jen přihlášení a odhlášení.
 */
function AutoSyncBridge() {
  const { isAuthenticated } = useSyncAuth();

  useEffect(() => {
    if (!isAuthenticated) {
      return undefined;
    }

    startAutoSync();
    return stopAutoSync;
  }, [isAuthenticated]);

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
