import React, { useCallback, useEffect, useState } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import { refreshSyncSession } from '../../database/syncRepository';
import {
  addSyncListener,
  syncImmediately,
} from '../../services/autoSyncService';
import { Screen, SectionHint, SectionLabel } from '../../components/Screen';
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
 * Záloha dat a offline balíčky.
 *
 * Synchronizace se neřídí - běží sama. Dřív tu byla volba mezi automatickým
 * a manuálním režimem a dvě tlačítka „Push" a „Pull", doslova popsaná jako
 * „spouštíte sami, jako v Gitu". To je pojmosloví pro vývojáře; lezec chce
 * vědět jen jednu věc, totiž jestli má data v bezpečí.
 *
 * Adresa serveru tu nastavit nejde, je daná sestavením aplikace.
 */
export function SyncSettingsScreen() {
  const toast = useToast();
  const [refreshing, setRefreshing] = useState(false);
  const [authenticated, setAuthenticated] = useState(false);
  const [saving, setSaving] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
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
      setLastSyncedAt(account.config.last_synced_at);
    } catch (error) {
      toast.show({ title: 'Chyba', message: String(error), variant: 'error' });
    }
  }, [toast]);

  useEffect(() => {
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
   * Uložení hned. Dělá totéž co synchronizace na pozadí, jen nečeká na
   * další příležitost.
   */
  const handleSaveNow = useCallback(async () => {
    setSaving(true);
    try {
      const summary = await syncImmediately();
      setLastSyncedAt(summary.lastSyncedAt);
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
    </Screen>
  );
}
