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

/**
 * Záloha dat, offline balíčky a adresa serveru.
 *
 * Synchronizace se neřídí - běží sama. Dřív tu byla volba mezi automatickým
 * a manuálním režimem a dvě tlačítka „Push" a „Pull", doslova popsaná jako
 * „spouštíte sami, jako v Gitu". To je pojmosloví pro vývojáře; lezec chce
 * vědět jen jednu věc, totiž jestli má data v bezpečí.
 *
 * URL serveru je schovaná za bottom sheet, protože ji běžný uživatel nikdy
 * nemění.
 */
export function SyncSettingsScreen() {
  const { colors } = useAppTheme();
  const styles = useThemedStyles(createStyles);
  const toast = useToast();
  const [refreshing, setRefreshing] = useState(false);
  const [authenticated, setAuthenticated] = useState(false);
  const [saving, setSaving] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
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
      const account = await refreshSyncSession();
      setAuthenticated(account.isAuthenticated);
      setServerUrl(account.config.server_url || DEFAULT_SYNC_SERVER_URL);
      setLastSyncedAt(account.config.last_synced_at);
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

  /**
   * Ruční uložení. Dělá totéž co automatická synchronizace, jen hned -
   * odeslání i stažení dohromady, protože to uživatel nerozlišuje.
   */
  const handleSaveNow = useCallback(async () => {
    setSaving(true);
    try {
      const summary = await performManualPush();
      const pulled = await performManualPull();
      setLastSyncedAt(pulled.lastSyncedAt ?? summary.lastSyncedAt);
      toast.show({ title: 'Uloženo', variant: 'success' });
    } catch (error) {
      toast.show({
        title: 'Uložení se nepovedlo',
        message: 'Zkuste to, až bude signál. Data zůstávají v telefonu.',
        variant: 'error',
      });
    } finally {
      setSaving(false);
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
      {/*
        Jeden srozumitelný stav místo režimu a dvou tlačítek. Uživatele
        nezajímá, co se odeslalo a co stáhlo - zajímá ho, jestli o data
        nepřijde.
      */}
      <SectionLabel>Záloha dat</SectionLabel>
      <ListGroup>
        <ListRow
          icon={authenticated ? 'cloud' : 'warning'}
          title={authenticated ? 'Data se zálohují' : 'Data se nezálohují'}
          subtitle={
            authenticated
              ? lastSyncedAt
                ? `Naposledy uloženo ${formatTimestamp(lastSyncedAt)}`
                : 'Uloží se při první příležitosti'
              : 'Bez přihlášení zůstávají data jen v telefonu'
          }
          hideChevron
        />
        {authenticated ? (
          <ListRow
            icon="sync"
            title={saving ? 'Ukládám…' : 'Uložit teď'}
            subtitle="Jinak se data uloží sama, jakmile je signál"
            onPress={saving ? undefined : handleSaveNow}
            hideChevron
          />
        ) : null}
      </ListGroup>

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
