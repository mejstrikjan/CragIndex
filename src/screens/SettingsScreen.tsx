import React, { useState, useCallback, useEffect } from 'react';
import { ScrollView, View, Text, StyleSheet, TouchableOpacity, TextInput, RefreshControl, Linking } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import Constants from 'expo-constants';
import { useSyncAuth } from '../auth/SyncAuthContext';
import { DEFAULT_SYNC_SERVER_URL, normalizeServerUrl } from '../config/sync';
import {
  changeSyncPassword,
  refreshSyncSession,
  logoutSyncAccount,
  saveSyncServerUrl,
} from '../database/syncRepository';
import { getSyncMode, saveSyncMode, SyncMode } from '../database/preferencesRepository';
import {
  initAutoSync,
  setSyncModeAndRestart,
  performManualPush,
  performManualPull,
  addSyncListener,
} from '../services/autoSyncService';
import { AppColors, ThemePreference, useAppTheme, useThemedStyles } from '../theme';
import { useToast } from '../ui/toast';

const APP_VERSION = Constants.expoConfig?.version || '1.0.0';

export function SettingsScreen() {
  const { colors, themePreference, setThemePreference } = useAppTheme();
  const { reloadAuthState } = useSyncAuth();
  const styles = useThemedStyles(createStyles);
  const toast = useToast();
  const [refreshing, setRefreshing] = useState(false);

  const [syncUsername, setSyncUsername] = useState('');
  const [syncEmail, setSyncEmail] = useState('');
  const [syncServerUrl, setSyncServerUrl] = useState(DEFAULT_SYNC_SERVER_URL);
  const [syncCurrentPassword, setSyncCurrentPassword] = useState('');
  const [syncNewPassword, setSyncNewPassword] = useState('');
  const [syncAccountId, setSyncAccountId] = useState<string | null>(null);
  const [syncAuthenticated, setSyncAuthenticated] = useState(false);
  const [syncVerificationStatus, setSyncVerificationStatus] = useState<'unverified' | 'verified'>('unverified');
  const [syncVerifiedAt, setSyncVerifiedAt] = useState<string | null>(null);
  const [syncSessionExpiresAt, setSyncSessionExpiresAt] = useState<string | null>(null);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [savingServerUrl, setSavingServerUrl] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [changingPassword, setChangingPassword] = useState(false);
  const [updatingTheme, setUpdatingTheme] = useState(false);
  const [currentSyncMode, setCurrentSyncMode] = useState<SyncMode>('auto');
  const [updatingSyncMode, setUpdatingSyncMode] = useState(false);
  const [pushingNow, setPushingNow] = useState(false);
  const [pullingNow, setPullingNow] = useState(false);

  const loadSettingsData = useCallback(async () => {
    try {
      const [account, syncModeValue] = await Promise.all([
        refreshSyncSession(),
        getSyncMode(),
      ]);
      setSyncUsername(account.profile?.username ?? '');
      setSyncEmail(account.profile?.email ?? '');
      setSyncServerUrl(account.config.server_url || DEFAULT_SYNC_SERVER_URL);
      setSyncAccountId(account.profile?.id ?? null);
      setSyncAuthenticated(account.isAuthenticated);
      setSyncVerificationStatus(account.profile?.verification_status === 'verified' ? 'verified' : 'unverified');
      setSyncVerifiedAt(account.profile?.verified_at ?? null);
      setSyncSessionExpiresAt(account.config.auth_expires_at);
      setLastSyncedAt(account.config.last_synced_at);
      setCurrentSyncMode(syncModeValue);
    } catch (error) {
      toast.show({ title: 'Chyba', message: String(error), variant: 'error' });
    }
  }, [toast]);

  useEffect(() => {
    initAutoSync();

    const unsubscribe = addSyncListener((summary, error) => {
      if (summary) {
        setLastSyncedAt(summary.lastSyncedAt);
      }
    });

    return unsubscribe;
  }, []);

  useFocusEffect(
    useCallback(() => {
      loadSettingsData();
    }, [loadSettingsData])
  );

  const handleRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await loadSettingsData();
    } finally {
      setRefreshing(false);
    }
  }, [loadSettingsData]);

  const handleSaveSyncServer = useCallback(async () => {
    setSavingServerUrl(true);
    try {
      const account = await saveSyncServerUrl(syncServerUrl);
      setSyncServerUrl(account.config.server_url);
      setSyncAccountId(account.profile?.id ?? null);
      setSyncAuthenticated(account.isAuthenticated);
      setSyncVerificationStatus(account.profile?.verification_status === 'verified' ? 'verified' : 'unverified');
      setSyncVerifiedAt(account.profile?.verified_at ?? null);
      setSyncSessionExpiresAt(account.config.auth_expires_at);
      setLastSyncedAt(account.config.last_synced_at);
      toast.show({ title: 'Server uložený', message: 'URL sync serveru byla uložená.', variant: 'success' });
    } catch (error) {
      toast.show({ title: 'Uložení selhalo', message: String(error), variant: 'error' });
    } finally {
      setSavingServerUrl(false);
    }
  }, [syncServerUrl, toast]);

  const handleLogoutSyncAccount = useCallback(async () => {
    setLoggingOut(true);
    try {
      const account = await logoutSyncAccount();
      setSyncAuthenticated(account.isAuthenticated);
      setSyncSessionExpiresAt(account.config.auth_expires_at);
      await reloadAuthState();
      toast.show({
        title: 'Odhlášeno',
        message: 'Lokální data zůstala v zařízení, ale sync a zveřejňování jsou teď uzamčené.',
        variant: 'info',
      });
    } catch (error) {
      toast.show({ title: 'Odhlášení selhalo', message: String(error), variant: 'error' });
    } finally {
      setLoggingOut(false);
    }
  }, [reloadAuthState, toast]);

  const handleThemeChange = useCallback(async (nextTheme: ThemePreference) => {
    if (nextTheme === themePreference) {
      return;
    }

    setUpdatingTheme(true);
    try {
      await setThemePreference(nextTheme);
    } catch (error) {
      toast.show({ title: 'Vzhled', message: String(error), variant: 'error' });
    } finally {
      setUpdatingTheme(false);
    }
  }, [setThemePreference, themePreference, toast]);

  const handleChangeSyncPassword = useCallback(async () => {
    setChangingPassword(true);
    try {
      await changeSyncPassword(syncCurrentPassword, syncNewPassword);
      setSyncCurrentPassword('');
      setSyncNewPassword('');
      await reloadAuthState();
      toast.show({
        title: 'Heslo změněné',
        message: 'Pro jistotu jste byli odhlášení. Přihlaste se prosím novým heslem.',
        variant: 'success',
        durationMs: 4200,
      });
    } catch (error) {
      toast.show({ title: 'Změna hesla selhala', message: String(error), variant: 'error', durationMs: 5200 });
    } finally {
      setChangingPassword(false);
    }
  }, [reloadAuthState, syncCurrentPassword, syncNewPassword, toast]);

  const handleSyncModeChange = useCallback(async (mode: SyncMode) => {
    if (mode === currentSyncMode) {
      return;
    }

    setUpdatingSyncMode(true);
    try {
      await saveSyncMode(mode);
      await setSyncModeAndRestart(mode);
      setCurrentSyncMode(mode);
      toast.show({
        title: 'Režim synchronizace',
        message: mode === 'auto' 
          ? 'Automatická synchronizace aktivována. Data se budou synchronizovat průběžně.'
          : 'Manuální synchronizace aktivována. Použijte Push/Pull pro synchronizaci.',
        variant: 'success',
      });
    } catch (error) {
      toast.show({ title: 'Změna režimu selhala', message: String(error), variant: 'error' });
    } finally {
      setUpdatingSyncMode(false);
    }
  }, [currentSyncMode, toast]);

  const handlePush = useCallback(async () => {
    setPushingNow(true);
    try {
      const summary = await performManualPush();
      setLastSyncedAt(summary.lastSyncedAt);
      toast.show({
        title: 'Push dokončen',
        message: `Odesláno ${summary.pushed} změn na server.`,
        variant: 'success',
      });
    } catch (error) {
      toast.show({ title: 'Push selhal', message: String(error), variant: 'error' });
    } finally {
      setPushingNow(false);
    }
  }, [toast]);

  const handlePull = useCallback(async () => {
    setPullingNow(true);
    try {
      const summary = await performManualPull();
      setLastSyncedAt(summary.lastSyncedAt);
      toast.show({
        title: 'Pull dokončen',
        message: `Staženo ${summary.upserted} změn ze serveru.`,
        variant: 'success',
      });
    } catch (error) {
      toast.show({ title: 'Pull selhal', message: String(error), variant: 'error' });
    } finally {
      setPullingNow(false);
    }
  }, [toast]);

  const handleOpenDeleteAccountPage = useCallback(async () => {
    try {
      const baseUrl = normalizeServerUrl(syncServerUrl || DEFAULT_SYNC_SERVER_URL);
      await Linking.openURL(`${baseUrl}/delete-account`);
    } catch (error) {
      toast.show({ title: 'Odkaz', message: `Nepodařilo se otevřít stránku: ${String(error)}`, variant: 'error' });
    }
  }, [syncServerUrl, toast]);

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.content}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={handleRefresh}
          colors={[colors.primary]}
          tintColor={colors.primary}
          progressBackgroundColor={colors.surface}
        />
      }
    >
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Vzhled aplikace</Text>
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Barevný režim</Text>
          <Text style={styles.cardSubtitle}>
            Přepněte aplikaci mezi světlým a tmavým režimem.
          </Text>
          <View style={styles.themeOptions}>
            {([
              { value: 'light', label: 'Světlý', icon: '☀️' },
              { value: 'dark', label: 'Tmavý', icon: '🌙' },
            ] as const).map((option) => {
              const active = themePreference === option.value;
              return (
                <TouchableOpacity
                  key={option.value}
                  style={[styles.themeChip, active && styles.themeChipActive]}
                  onPress={() => handleThemeChange(option.value)}
                  disabled={updatingTheme}
                  activeOpacity={0.86}
                >
                  <Text style={styles.themeChipIcon}>{option.icon}</Text>
                  <Text style={[styles.themeChipText, active && styles.themeChipTextActive]}>
                    {option.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
          {updatingTheme && <Text style={styles.statusText}>Ukládám vzhled...</Text>}
        </View>
      </View>

      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Sync účet</Text>
        <View style={styles.card}>
          <View style={styles.accountInfo}>
            <View style={styles.accountAvatar}>
              <Text style={styles.accountAvatarText}>
                {syncUsername ? syncUsername.charAt(0).toUpperCase() : '?'}
              </Text>
            </View>
            <View style={styles.accountDetails}>
              <Text style={styles.accountName}>{syncUsername || 'Nepřihlášen'}</Text>
              <Text style={styles.accountEmail}>{syncEmail || 'Bez e-mailu'}</Text>
              <View style={[
                styles.statusBadge,
                syncAuthenticated ? styles.statusBadgeSuccess : styles.statusBadgeWarning
              ]}>
                <Text style={[
                  styles.statusBadgeText,
                  syncAuthenticated ? styles.statusBadgeTextSuccess : styles.statusBadgeTextWarning
                ]}>
                  {syncAuthenticated ? 'Přihlášen' : 'Nepřihlášen'}
                </Text>
              </View>
            </View>
          </View>

          {syncAuthenticated && (
            <View style={styles.accountMeta}>
              <Text style={styles.metaText}>
                Publisher: {syncVerificationStatus === 'verified' ? 'ověřený' : 'čeká na ověření'}
              </Text>
              {syncSessionExpiresAt && (
                <Text style={styles.metaText}>
                  Session do: {formatTimestamp(syncSessionExpiresAt)}
                </Text>
              )}
              <Text style={styles.metaText}>
                Poslední sync: {lastSyncedAt ? formatTimestamp(lastSyncedAt) : 'nikdy'}
              </Text>
            </View>
          )}

          <View style={styles.buttonRow}>
            <TouchableOpacity
              style={[styles.secondaryButton, (!syncAuthenticated || loggingOut) && styles.buttonDisabled]}
              onPress={handleLogoutSyncAccount}
              disabled={!syncAuthenticated || loggingOut}
            >
              <Text style={styles.secondaryButtonText}>
                {loggingOut ? 'Odhlašuji...' : 'Odhlásit'}
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>

      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Režim synchronizace</Text>
        <View style={styles.card}>
          <Text style={styles.cardSubtitle}>
            Vyberte, jak chcete synchronizovat data mezi zařízením a serverem.
          </Text>

          <View style={styles.syncModeOptions}>
            {([
              { 
                value: 'auto' as const, 
                label: 'Automatická', 
                icon: '🔄', 
                description: 'Doporučeno. Data se synchronizují automaticky na pozadí.',
                recommended: true,
              },
              { 
                value: 'manual' as const, 
                label: 'Manuální', 
                icon: '👆', 
                description: 'Push/Pull jako Git. Plná kontrola nad synchronizací.',
                recommended: false,
              },
            ]).map((option) => {
              const active = currentSyncMode === option.value;
              return (
                <TouchableOpacity
                  key={option.value}
                  style={[styles.syncModeCard, active && styles.syncModeCardActive]}
                  onPress={() => handleSyncModeChange(option.value)}
                  disabled={updatingSyncMode}
                  activeOpacity={0.86}
                >
                  <View style={styles.syncModeHeader}>
                    <Text style={styles.syncModeIcon}>{option.icon}</Text>
                    <Text style={[styles.syncModeLabel, active && styles.syncModeLabelActive]}>
                      {option.label}
                    </Text>
                    {option.recommended && (
                      <View style={styles.recommendedBadge}>
                        <Text style={styles.recommendedText}>Doporučeno</Text>
                      </View>
                    )}
                  </View>
                  <Text style={[styles.syncModeDescription, active && styles.syncModeDescriptionActive]}>
                    {option.description}
                  </Text>
                  {active && (
                    <View style={styles.activeIndicator}>
                      <Text style={styles.activeIndicatorText}>✓</Text>
                    </View>
                  )}
                </TouchableOpacity>
              );
            })}
          </View>

          {updatingSyncMode && <Text style={styles.statusText}>Měním režim synchronizace...</Text>}

          {currentSyncMode === 'manual' && syncAuthenticated && (
            <View style={styles.manualSyncActions}>
              <Text style={styles.manualSyncTitle}>Manuální synchronizace</Text>
              <View style={styles.buttonRow}>
                <TouchableOpacity
                  style={[styles.pushButton, pushingNow && styles.buttonDisabled]}
                  onPress={handlePush}
                  disabled={pushingNow || pullingNow}
                >
                  <Text style={styles.pushButtonIcon}>⬆️</Text>
                  <Text style={styles.pushButtonText}>
                    {pushingNow ? 'Odesílám...' : 'Push'}
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.pullButton, pullingNow && styles.buttonDisabled]}
                  onPress={handlePull}
                  disabled={pushingNow || pullingNow}
                >
                  <Text style={styles.pullButtonIcon}>⬇️</Text>
                  <Text style={styles.pullButtonText}>
                    {pullingNow ? 'Stahuji...' : 'Pull'}
                  </Text>
                </TouchableOpacity>
              </View>
            </View>
          )}
        </View>
      </View>

      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Změna hesla</Text>
        <View style={styles.card}>
          <Text style={styles.inputLabel}>Současné heslo</Text>
          <TextInput
            style={styles.input}
            value={syncCurrentPassword}
            onChangeText={setSyncCurrentPassword}
            placeholder="Zadejte současné heslo"
            placeholderTextColor={colors.textMuted}
            secureTextEntry
            autoCapitalize="none"
          />
          <Text style={styles.inputLabel}>Nové heslo</Text>
          <TextInput
            style={styles.input}
            value={syncNewPassword}
            onChangeText={setSyncNewPassword}
            placeholder="Zadejte nové heslo"
            placeholderTextColor={colors.textMuted}
            secureTextEntry
            autoCapitalize="none"
          />
          <TouchableOpacity
            style={[styles.primaryButton, (!syncAuthenticated || changingPassword) && styles.buttonDisabled]}
            onPress={handleChangeSyncPassword}
            disabled={!syncAuthenticated || changingPassword}
          >
            <Text style={styles.primaryButtonText}>
              {changingPassword ? 'Měním heslo...' : 'Změnit heslo'}
            </Text>
          </TouchableOpacity>
        </View>
      </View>

      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Sync server</Text>
        <View style={styles.card}>
          <Text style={styles.cardSubtitle}>
            URL serveru pro synchronizaci dat. Změňte pouze pokud víte, co děláte.
          </Text>
          <Text style={styles.inputLabel}>URL serveru</Text>
          <TextInput
            style={styles.input}
            value={syncServerUrl}
            onChangeText={setSyncServerUrl}
            placeholder={DEFAULT_SYNC_SERVER_URL}
            placeholderTextColor={colors.textMuted}
            autoCapitalize="none"
            keyboardType="url"
          />
          <TouchableOpacity
            style={[styles.secondaryButton, savingServerUrl && styles.buttonDisabled]}
            onPress={handleSaveSyncServer}
            disabled={savingServerUrl}
          >
            <Text style={styles.secondaryButtonText}>
              {savingServerUrl ? 'Ukládám...' : 'Uložit server'}
            </Text>
          </TouchableOpacity>
        </View>
      </View>

      <View style={styles.section}>
        <Text style={styles.sectionTitle}>O aplikaci</Text>
        <View style={styles.card}>
          <Text style={styles.appName}>OpenClimb</Text>
          <Text style={styles.appVersion}>Verze {APP_VERSION}</Text>
          <Text style={styles.cardSubtitle}>
            Otevřená aplikace pro lezce. Zaznamenávejte výstupy, sdílejte cesty a objevujte nová místa.
          </Text>
        </View>
      </View>

      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Účet</Text>
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Odstranit účet</Text>
          <Text style={styles.cardSubtitle}>
            Otevře veřejnou stránku, kde můžete nevratně odstranit svůj sync účet a serverová data.
          </Text>
          <TouchableOpacity style={styles.dangerButton} onPress={handleOpenDeleteAccountPage} activeOpacity={0.86}>
            <Text style={styles.dangerButtonText}>Odstranit účet</Text>
          </TouchableOpacity>
        </View>
      </View>
    </ScrollView>
  );
}

function formatTimestamp(value: string): string {
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? value : parsed.toLocaleString('cs-CZ');
}

function createStyles(colors: AppColors) {
  return StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: colors.background,
    },
    content: {
      padding: 16,
      paddingBottom: 40,
    },
    section: {
      marginBottom: 24,
    },
    sectionTitle: {
      fontSize: 13,
      fontWeight: '700',
      color: colors.textMuted,
      textTransform: 'uppercase',
      letterSpacing: 0.5,
      marginBottom: 12,
      marginLeft: 4,
    },
    card: {
      backgroundColor: colors.surface,
      borderRadius: 20,
      padding: 18,
      borderWidth: 1,
      borderColor: colors.border,
      shadowColor: colors.cardShadow,
      shadowOffset: { width: 0, height: 4 },
      shadowOpacity: 0.12,
      shadowRadius: 12,
      elevation: 4,
    },
    cardTitle: {
      fontSize: 17,
      fontWeight: '800',
      color: colors.text,
      marginBottom: 4,
    },
    cardSubtitle: {
      fontSize: 14,
      color: colors.textMuted,
      lineHeight: 20,
      marginBottom: 16,
    },
    themeOptions: {
      flexDirection: 'row',
      gap: 12,
    },
    themeChip: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
      borderRadius: 14,
      paddingVertical: 14,
      backgroundColor: colors.surfaceMuted,
      borderWidth: 1,
      borderColor: colors.border,
    },
    themeChipActive: {
      backgroundColor: colors.primary,
      borderColor: colors.primary,
    },
    themeChipIcon: {
      fontSize: 18,
    },
    themeChipText: {
      fontSize: 14,
      fontWeight: '700',
      color: colors.text,
    },
    themeChipTextActive: {
      color: colors.textOnDark,
    },
    accountInfo: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 14,
      marginBottom: 16,
    },
    accountAvatar: {
      width: 56,
      height: 56,
      borderRadius: 28,
      backgroundColor: colors.primarySoft,
      alignItems: 'center',
      justifyContent: 'center',
      borderWidth: 2,
      borderColor: colors.primary,
    },
    accountAvatarText: {
      fontSize: 22,
      fontWeight: '800',
      color: colors.primary,
    },
    accountDetails: {
      flex: 1,
    },
    accountName: {
      fontSize: 18,
      fontWeight: '800',
      color: colors.text,
    },
    accountEmail: {
      fontSize: 14,
      color: colors.textMuted,
      marginTop: 2,
    },
    statusBadge: {
      alignSelf: 'flex-start',
      marginTop: 8,
      paddingHorizontal: 10,
      paddingVertical: 4,
      borderRadius: 8,
    },
    statusBadgeSuccess: {
      backgroundColor: colors.primarySoft,
    },
    statusBadgeWarning: {
      backgroundColor: colors.surfaceMuted,
    },
    statusBadgeText: {
      fontSize: 12,
      fontWeight: '700',
    },
    statusBadgeTextSuccess: {
      color: colors.primary,
    },
    statusBadgeTextWarning: {
      color: colors.textMuted,
    },
    accountMeta: {
      backgroundColor: colors.surfaceMuted,
      borderRadius: 12,
      padding: 12,
      marginBottom: 16,
      gap: 4,
    },
    metaText: {
      fontSize: 13,
      color: colors.textMuted,
    },
    buttonRow: {
      flexDirection: 'row',
      gap: 12,
    },
    primaryButton: {
      flex: 1,
      borderRadius: 14,
      paddingVertical: 14,
      backgroundColor: colors.primary,
      alignItems: 'center',
      shadowColor: colors.primary,
      shadowOffset: { width: 0, height: 3 },
      shadowOpacity: 0.25,
      shadowRadius: 6,
      elevation: 3,
    },
    primaryButtonText: {
      fontSize: 14,
      fontWeight: '700',
      color: colors.textOnDark,
    },
    secondaryButton: {
      flex: 1,
      borderRadius: 14,
      paddingVertical: 14,
      backgroundColor: colors.surfaceMuted,
      borderWidth: 1,
      borderColor: colors.border,
      alignItems: 'center',
    },
    secondaryButtonText: {
      fontSize: 14,
      fontWeight: '700',
      color: colors.text,
    },
    buttonDisabled: {
      opacity: 0.5,
    },
    inputLabel: {
      fontSize: 13,
      fontWeight: '700',
      color: colors.text,
      marginBottom: 8,
    },
    input: {
      backgroundColor: colors.surfaceMuted,
      borderRadius: 12,
      paddingHorizontal: 14,
      paddingVertical: 12,
      borderWidth: 1,
      borderColor: colors.border,
      color: colors.text,
      fontSize: 15,
      marginBottom: 16,
    },
    statusText: {
      marginTop: 12,
      fontSize: 13,
      color: colors.primary,
      fontWeight: '600',
    },
    appName: {
      fontSize: 22,
      fontWeight: '800',
      color: colors.text,
      marginBottom: 4,
    },
    appVersion: {
      fontSize: 14,
      color: colors.primary,
      fontWeight: '600',
      marginBottom: 12,
    },
    syncModeOptions: {
      gap: 12,
      marginBottom: 8,
    },
    syncModeCard: {
      backgroundColor: colors.surfaceMuted,
      borderRadius: 16,
      padding: 16,
      borderWidth: 2,
      borderColor: colors.border,
      position: 'relative',
    },
    syncModeCardActive: {
      backgroundColor: colors.primarySoft,
      borderColor: colors.primary,
    },
    syncModeHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      marginBottom: 6,
    },
    syncModeIcon: {
      fontSize: 20,
    },
    syncModeLabel: {
      fontSize: 16,
      fontWeight: '700',
      color: colors.text,
    },
    syncModeLabelActive: {
      color: colors.primary,
    },
    syncModeDescription: {
      fontSize: 13,
      color: colors.textMuted,
      lineHeight: 18,
      marginLeft: 30,
    },
    syncModeDescriptionActive: {
      color: colors.text,
    },
    recommendedBadge: {
      backgroundColor: colors.primary,
      paddingHorizontal: 8,
      paddingVertical: 3,
      borderRadius: 6,
    },
    recommendedText: {
      fontSize: 10,
      fontWeight: '700',
      color: colors.textOnDark,
      textTransform: 'uppercase',
      letterSpacing: 0.3,
    },
    activeIndicator: {
      position: 'absolute',
      top: 16,
      right: 16,
      width: 24,
      height: 24,
      borderRadius: 12,
      backgroundColor: colors.primary,
      alignItems: 'center',
      justifyContent: 'center',
    },
    activeIndicatorText: {
      color: colors.textOnDark,
      fontSize: 14,
      fontWeight: '700',
    },
    manualSyncActions: {
      marginTop: 16,
      paddingTop: 16,
      borderTopWidth: 1,
      borderTopColor: colors.border,
    },
    manualSyncTitle: {
      fontSize: 14,
      fontWeight: '700',
      color: colors.text,
      marginBottom: 12,
    },
    pushButton: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
      borderRadius: 14,
      paddingVertical: 14,
      backgroundColor: colors.primary,
      shadowColor: colors.primary,
      shadowOffset: { width: 0, height: 3 },
      shadowOpacity: 0.25,
      shadowRadius: 6,
      elevation: 3,
    },
    pushButtonIcon: {
      fontSize: 16,
    },
    pushButtonText: {
      fontSize: 14,
      fontWeight: '700',
      color: colors.textOnDark,
    },
    pullButton: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
      borderRadius: 14,
      paddingVertical: 14,
      backgroundColor: colors.surfaceMuted,
      borderWidth: 1,
      borderColor: colors.border,
    },
    pullButtonIcon: {
      fontSize: 16,
    },
    pullButtonText: {
      fontSize: 14,
      fontWeight: '700',
      color: colors.text,
    },
    dangerButton: {
      borderRadius: 14,
      paddingVertical: 14,
      backgroundColor: colors.danger,
      alignItems: 'center',
      shadowColor: colors.danger,
      shadowOffset: { width: 0, height: 3 },
      shadowOpacity: 0.22,
      shadowRadius: 6,
      elevation: 3,
    },
    dangerButtonText: {
      fontSize: 14,
      fontWeight: '800',
      color: colors.textOnDark,
    },
  });
}
