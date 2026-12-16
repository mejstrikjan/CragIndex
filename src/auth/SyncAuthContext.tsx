import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { getSyncAccount, refreshSyncSession } from '../database/syncRepository';
import { SyncAccount } from '../types';
import { useAppTheme } from '../theme';

interface SyncAuthContextValue {
  account: SyncAccount | null;
  isAuthenticated: boolean;
  isBootstrapping: boolean;
  reloadAuthState: () => Promise<void>;
}

const SyncAuthContext = createContext<SyncAuthContextValue | null>(null);

export function SyncAuthProvider({ children }: { children: React.ReactNode }) {
  const { colors } = useAppTheme();
  const [account, setAccount] = useState<SyncAccount | null>(null);
  const [isBootstrapping, setIsBootstrapping] = useState(true);
  const [bootError, setBootError] = useState<string | null>(null);

  const reloadAuthState = useCallback(async () => {
    let localAccount: SyncAccount;
    try {
      localAccount = await getSyncAccount();
      setAccount(localAccount);
      setBootError(null);
    } catch (error) {
      // Lokální databáze se neotevřela. Bez ní aplikace nemá co ukázat a
      // přihlašovací obrazovka by vypadala, jako by se uživatel odhlásil.
      // Ve verzi 3.2.1 tahle chyba skončila nekonečným kolečkem beze slova.
      const message = error instanceof Error ? error.message : String(error);
      console.warn('[auth] lokální účet se nepodařilo načíst:', message);
      setBootError(message);
      return;
    } finally {
      // Start aplikace čeká jen na lokální databázi. Ověření přihlášení na
      // serveru doběhne na pozadí: na pomalém připojení by jinak úvodní
      // kolečko viselo, dokud server neodpoví, a požadavek nemá časový limit.
      setIsBootstrapping(false);
    }

    try {
      const refreshed = await refreshSyncSession();
      setAccount(refreshed);
    } catch {
      // Keep locally stored login state when the device is offline or the server is temporarily unreachable.
      setAccount(localAccount);
    }
  }, []);

  useEffect(() => {
    reloadAuthState();
  }, [reloadAuthState]);

  const value = useMemo<SyncAuthContextValue>(
    () => ({
      account,
      isAuthenticated: Boolean(account?.isAuthenticated),
      isBootstrapping,
      reloadAuthState,
    }),
    [account, isBootstrapping, reloadAuthState]
  );

  if (bootError && !account) {
    return (
      <View style={[styles.boot, { backgroundColor: colors.background }]}>
        <Text style={[styles.errorTitle, { color: colors.text }]}>Aplikaci se nepodařilo spustit</Text>
        <Text style={[styles.errorText, { color: colors.text }]}>
          Nepodařilo se otevřít databázi v telefonu. Vaše data zůstala uložená. Zkuste aplikaci
          zavřít a spustit znovu, případně ji aktualizovat z Google Play.
        </Text>
        <Text style={[styles.errorDetail, { color: colors.text }]} numberOfLines={6}>
          {bootError}
        </Text>
      </View>
    );
  }

  if (isBootstrapping && !account) {
    return (
      <View style={[styles.boot, { backgroundColor: colors.background }]}>
        <ActivityIndicator size="small" color={colors.primary} />
      </View>
    );
  }

  return <SyncAuthContext.Provider value={value}>{children}</SyncAuthContext.Provider>;
}

export function useSyncAuth() {
  const context = useContext(SyncAuthContext);
  if (!context) {
    throw new Error('useSyncAuth must be used inside SyncAuthProvider.');
  }
  return context;
}

const styles = StyleSheet.create({
  boot: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  errorTitle: {
    fontSize: 18,
    fontWeight: '700',
    textAlign: 'center',
    marginBottom: 12,
  },
  errorText: {
    fontSize: 15,
    lineHeight: 21,
    textAlign: 'center',
  },
  errorDetail: {
    fontSize: 12,
    opacity: 0.6,
    textAlign: 'center',
    marginTop: 16,
  },
});
