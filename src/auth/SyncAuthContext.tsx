import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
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

  const reloadAuthState = useCallback(async () => {
    const localAccount = await getSyncAccount();
    setAccount(localAccount);

    try {
      const refreshed = await refreshSyncSession();
      setAccount(refreshed);
    } catch {
      // Keep locally stored login state when the device is offline or the server is temporarily unreachable.
      setAccount(localAccount);
    } finally {
      setIsBootstrapping(false);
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
  },
});
