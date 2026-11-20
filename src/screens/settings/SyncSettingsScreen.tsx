import React, { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { DEFAULT_SYNC_SERVER_URL } from '../../config/sync';
import { refreshSyncSession, saveSyncServerUrl } from '../../database/syncRepository';
import { getSyncMode, saveSyncMode, SyncMode } from '../../database/preferencesRepository';
import {
  addSyncListener,
  initAutoSync,
  performManualPull,
  performManualPush,
  setSyncModeAndRestart,
} from '../../services/autoSyncService';
import { AppColors, useAppTheme, useThemedStyles } from '../../theme';
import { radius, spacing, typography } from '../../theme/tokens';
import { Screen, SectionHint, SectionLabel } from '../../components/Screen';
import { BottomSheet } from '../../components/BottomSheet';
import { Button } from '../../components/Button';
import { Icon } from '../../components/Icon';
import { ListGroup, ListRow } from '../../components/ListRow';
import {
  formatByteSize,
  listAreaPackages,
  removeAreaPackage,
  type OfflineAreaPackage,
} from '../../services/offlinePackageService';
import { useToast } from '../../ui/toast';
import { formatTimestamp } from '../../utils/activity';

const SYNC_MODES: Array<{ value: SyncMode; label: string; description: string; recommended: boolean }> = [
  {
    value: 'auto',
    label: 'Automatická',
    description: 'Data se synchronizují průběžně na pozadí.',
    recommended: true,
  },
  {
    value: 'manual',
    label: 'Manuální',
    description: 'Push a pull spouštíte sami, jako v Gitu.',
    recommended: false,
  },
];

/**
 * Režim synchronizace, manuální push/pull a adresa serveru.
 *
 * URL serveru je schovaná za bottom sheet, protože ji běžný uživatel nikdy
 * nemění; dřív zabírala kartu uprostřed nastavení.
 */
export function SyncSettingsScreen() {
  const { colors } = useAppTheme();
  const styles = useThemedStyles(createStyles);
  const toast = useToast();
  const [refreshing, setRefreshing] = useState(false);
  const [authenticated, setAuthenticated] = useState(false);
  const [syncMode, setSyncMode] = useState<SyncMode>('auto');
  const [updatingMode, setUpdatingMode] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [pushing, setPushing] = useState(false);
  const [pulling, setPulling] = useState(false);
  const [serverUrl, setServerUrl] = useState(DEFAULT_SYNC_SERVER_URL);
  const [serverSheetVisible, setServerSheetVisible] = useState(false);
  const [serverDraft, setServerDraft] = useState(DEFAULT_SYNC_SERVER_URL);
  const [savingServer, setSavingServer] = useState(false);
  const [offlinePackages, setOfflinePackages] = useState<OfflineAreaPackage[]>([]);
  const [removingAreaId, setRemovingAreaId] = useState<string | null>(null);

  const handleRemovePackage = useCallback(
    async (item: OfflineAreaPackage) => {
      setRemovingAreaId(item.areaId);
      try {
        await removeAreaPackage(item.areaId);
        setOfflinePackages(await listAreaPackages());
        toast.show({
          title: 'Balíček smazaný',
          message: `Stažené fotky oblasti ${item.areaName} jsme z telefonu odstranili.`,
          variant: 'info',
        });
      } catch (error) {
        toast.show({
          title: 'Mazání se nepovedlo',
          message: error instanceof Error ? error.message : 'Neznámá chyba.',
          variant: 'error',
        });
      } finally {
        setRemovingAreaId(null);
      }
    },
    [toast]
  );

  const loadData = useCallback(async () => {
    // Offline balíčky jsou čistě lokální, takže se načtou i bez signálu -
    // proto mimo try/catch, který hlásí chyby ze serveru.
    setOfflinePackages(await listAreaPackages().catch(() => []));

    try {
      const [account, mode] = await Promise.all([refreshSyncSession(), getSyncMode()]);
      setAuthenticated(account.isAuthenticated);
      setServerUrl(account.config.server_url || DEFAULT_SYNC_SERVER_URL);
      setLastSyncedAt(account.config.last_synced_at);
      setSyncMode(mode);
    } catch (error) {
      toast.show({ title: 'Chyba', message: String(error), variant: 'error' });
    }
  }, [toast]);

  useEffect(() => {
    initAutoSync();

    return addSyncListener((summary) => {
      if (summary) {
        setLastSyncedAt(summary.lastSyncedAt);
      }
    });
  }, []);

  useFocusEffect(
    useCallback(() => {
      loadData();
    }, [loadData])
  );

  const handleRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await loadData();
    } finally {
      setRefreshing(false);
    }
  }, [loadData]);

  const handleModeChange = useCallback(
    async (mode: SyncMode) => {
      if (mode === syncMode) {
        return;
      }

      setUpdatingMode(true);
      try {
        await saveSyncMode(mode);
        await setSyncModeAndRestart(mode);
        setSyncMode(mode);
        toast.show({
          title: 'Režim synchronizace',
          message:
            mode === 'auto'
              ? 'Data se budou synchronizovat průběžně na pozadí.'
              : 'Synchronizaci teď spouštíte tlačítky Push a Pull.',
          variant: 'success',
        });
      } catch (error) {
        toast.show({ title: 'Změna režimu selhala', message: String(error), variant: 'error' });
      } finally {
        setUpdatingMode(false);
      }
    },
    [syncMode, toast]
  );

  const handlePush = useCallback(async () => {
    setPushing(true);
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
      setPushing(false);
    }
  }, [toast]);

  const handlePull = useCallback(async () => {
    setPulling(true);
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
      setPulling(false);
    }
  }, [toast]);

  const handleSaveServer = useCallback(async () => {
    setSavingServer(true);
    try {
      const account = await saveSyncServerUrl(serverDraft);
      setServerUrl(account.config.server_url);
      setLastSyncedAt(account.config.last_synced_at);
      setAuthenticated(account.isAuthenticated);
      setServerSheetVisible(false);
      toast.show({ title: 'Server uložený', message: 'URL sync serveru byla uložená.', variant: 'success' });
    } catch (error) {
      toast.show({ title: 'Uložení selhalo', message: String(error), variant: 'error' });
    } finally {
      setSavingServer(false);
    }
  }, [serverDraft, toast]);

  const openServerSheet = useCallback(() => {
    setServerDraft(serverUrl);
    setServerSheetVisible(true);
  }, [serverUrl]);

  return (
    <Screen onRefresh={handleRefresh} refreshing={refreshing}>
      <SectionLabel>Režim</SectionLabel>
      <View style={styles.options}>
        {SYNC_MODES.map((option) => {
          const active = syncMode === option.value;
          return (
            <TouchableOpacity
              key={option.value}
              style={[styles.option, active && styles.optionActive]}
              onPress={() => handleModeChange(option.value)}
              disabled={updatingMode}
              activeOpacity={0.8}
            >
              <View style={styles.optionCopy}>
                <View style={styles.optionTitleRow}>
                  <Text style={styles.optionLabel}>{option.label}</Text>
                  {option.recommended ? (
                    <View style={styles.recommendedBadge}>
                      <Text style={styles.recommendedText}>Doporučeno</Text>
                    </View>
                  ) : null}
                </View>
                <Text style={styles.optionHint}>{option.description}</Text>
              </View>
              <View style={[styles.radio, active && styles.radioActive]}>
                {active ? <Icon name="check" size={12} color={colors.textOnDark} /> : null}
              </View>
            </TouchableOpacity>
          );
        })}
      </View>

      {syncMode === 'manual' ? (
        <>
          <SectionLabel>Manuální synchronizace</SectionLabel>
          <View style={styles.syncButtons}>
            <Button
              title={pushing ? 'Odesílám...' : 'Push'}
              onPress={handlePush}
              loading={pushing}
              disabled={!authenticated || pulling}
              style={styles.syncButton}
            />
            <Button
              title={pulling ? 'Stahuji...' : 'Pull'}
              onPress={handlePull}
              variant="secondary"
              loading={pulling}
              disabled={!authenticated || pushing}
              style={styles.syncButton}
            />
          </View>
          {!authenticated ? (
            <SectionHint>Synchronizace vyžaduje přihlášený sync účet.</SectionHint>
          ) : null}
        </>
      ) : null}

      <SectionLabel>Offline balíčky</SectionLabel>
      {offlinePackages.length === 0 ? (
        <SectionHint>
          Žádná oblast není stažená. Balíček se stahuje v detailu oblasti v katalogu — pak appka
          pod skalami nepotřebuje signál.
        </SectionHint>
      ) : (
        <>
          <ListGroup>
            {offlinePackages.map((item) => (
              <ListRow
                key={item.areaId}
                icon="download"
                title={item.areaName}
                subtitle={`${item.routeCount} cest · ${item.photoCount} fotek · ${formatByteSize(item.byteSize)}`}
                value={removingAreaId === item.areaId ? 'Mažu…' : 'Smazat'}
                onPress={() => handleRemovePackage(item)}
                destructive
                hideChevron
              />
            ))}
          </ListGroup>
          <SectionHint>
            {`Celkem ${formatByteSize(
              offlinePackages.reduce((total, item) => total + item.byteSize, 0)
            )} ve stažených fotkách. Smazání balíčku nemaže vaše data ani katalog.`}
          </SectionHint>
        </>
      )}

      <SectionLabel>Server</SectionLabel>
      <ListGroup>
        <ListRow
          title="Poslední synchronizace"
          value={lastSyncedAt ? formatTimestamp(lastSyncedAt) : 'nikdy'}
          hideChevron
        />
        <ListRow
          icon="settings"
          title="Adresa serveru"
          subtitle={serverUrl}
          onPress={openServerSheet}
        />
      </ListGroup>

      <BottomSheet
        visible={serverSheetVisible}
        title="Adresa serveru"
        subtitle="Měňte jen pokud víte, co děláte. Změna odhlásí stávající session."
        onClose={() => setServerSheetVisible(false)}
        footer={
          <>
            <Button
              title="Zrušit"
              onPress={() => setServerSheetVisible(false)}
              variant="secondary"
              style={styles.footerButton}
            />
            <Button
              title={savingServer ? 'Ukládám...' : 'Uložit'}
              onPress={handleSaveServer}
              loading={savingServer}
              style={styles.footerButton}
            />
          </>
        }
      >
        <View>
          <Text style={styles.inputLabel}>URL serveru</Text>
          <TextInput
            style={styles.input}
            value={serverDraft}
            onChangeText={setServerDraft}
            placeholder={DEFAULT_SYNC_SERVER_URL}
            placeholderTextColor={colors.textMuted}
            autoCapitalize="none"
            keyboardType="url"
          />
        </View>
      </BottomSheet>
    </Screen>
  );
}

function createStyles(colors: AppColors) {
  return StyleSheet.create({
    options: {
      gap: spacing.md,
    },
    option: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      backgroundColor: colors.surface,
      borderRadius: radius.card,
      borderWidth: 1,
      borderColor: colors.border,
      padding: spacing.lg,
    },
    optionActive: {
      borderColor: colors.primary,
      backgroundColor: colors.primarySoft,
    },
    optionCopy: {
      flex: 1,
    },
    optionTitleRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
    },
    optionLabel: {
      ...typography.rowTitle,
      color: colors.text,
    },
    optionHint: {
      ...typography.caption,
      color: colors.textMuted,
      marginTop: 2,
      lineHeight: 18,
    },
    recommendedBadge: {
      paddingHorizontal: spacing.sm,
      paddingVertical: 2,
      borderRadius: radius.pill,
      backgroundColor: colors.primary,
    },
    recommendedText: {
      fontSize: 10,
      fontWeight: '800',
      color: colors.textOnDark,
    },
    radio: {
      width: 22,
      height: 22,
      borderRadius: 11,
      borderWidth: 1.5,
      borderColor: colors.border,
      alignItems: 'center',
      justifyContent: 'center',
    },
    radioActive: {
      backgroundColor: colors.primary,
      borderColor: colors.primary,
    },
    syncButtons: {
      flexDirection: 'row',
      gap: spacing.md,
    },
    syncButton: {
      flex: 1,
    },
    footerButton: {
      flex: 1,
    },
    inputLabel: {
      ...typography.caption,
      fontWeight: '700',
      color: colors.text,
      marginBottom: spacing.sm,
    },
    input: {
      backgroundColor: colors.surfaceMuted,
      borderRadius: radius.control,
      borderWidth: 1,
      borderColor: colors.border,
      paddingHorizontal: spacing.lg,
      paddingVertical: spacing.md,
      fontSize: 15,
      color: colors.text,
    },
  });
}
