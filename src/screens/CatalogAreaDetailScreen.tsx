import React, { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import {
  fetchWatchedCatalogAreaIds,
  unwatchPublicCatalogArea,
  watchPublicCatalogArea,
} from '../services/syncService';
import { refreshSyncSession } from '../database/syncRepository';
import type { RootStackParamList } from '../navigation/AppNavigator';
import { AppColors, useThemedStyles } from '../theme';
import { radius, spacing, typography } from '../theme/tokens';
import { formatRouteCount } from '../utils/plural';
import { describeRouteType } from '../utils/routeType';
import { Screen, SectionHint, SectionLabel } from '../components/Screen';
import {
  downloadAreaPackage,
  estimateAreaPackage,
  formatByteSize,
  getAreaPackage,
  removeAreaPackage,
  type OfflineAreaPackage,
  type OfflinePackageEstimate,
  type OfflinePackageProgress,
} from '../services/offlinePackageService';
import { Button } from '../components/Button';
import { PhotoGallery } from '../components/PhotoGallery';
import { useToast } from '../ui/toast';

/**
 * Detail oblasti z katalogu.
 *
 * Vznikl kvůli komunitním fotkám — ty potřebují místo, kde se k oblasti dá
 * dostat jinak než přes jednotlivou cestu. Zároveň je to lepší domov pro
 * přepínač sledování než řádek v seznamu, kde se dal přepnout omylem.
 */
export function CatalogAreaDetailScreen() {
  const styles = useThemedStyles(createStyles);
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { params } = useRoute<RouteProp<RootStackParamList, 'CatalogAreaDetail'>>();
  const toast = useToast();

  const { area } = params;
  const [watched, setWatched] = useState(params.watched);
  const [updating, setUpdating] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [authenticated, setAuthenticated] = useState(false);

  const [offlinePackage, setOfflinePackage] = useState<OfflineAreaPackage | null>(null);
  const [estimate, setEstimate] = useState<OfflinePackageEstimate | null>(null);
  const [downloading, setDownloading] = useState(false);
  const [progress, setProgress] = useState<OfflinePackageProgress | null>(null);
  const [removing, setRemoving] = useState(false);

  useEffect(() => {
    navigation.setOptions({ title: area.name });
  }, [area.name, navigation]);

  useEffect(() => {
    refreshSyncSession()
      .then((account) => setAuthenticated(account.isAuthenticated))
      .catch(() => setAuthenticated(false));
  }, []);

  /**
   * Stav balíčku a odhad jeho velikosti.
   *
   * Odhad je ze serveru, takže offline prostě nebude - stažený balíček se ale
   * pozná z lokální evidence i bez signálu.
   */
  const loadOfflineState = useCallback(async () => {
    setOfflinePackage(await getAreaPackage(area.id).catch(() => null));
    setEstimate(await estimateAreaPackage(area.id).catch(() => null));
  }, [area.id]);

  useEffect(() => {
    void loadOfflineState();
  }, [loadOfflineState]);

  const handleDownloadPackage = useCallback(async () => {
    setDownloading(true);
    setProgress({ phase: 'routes', completed: 0, total: 1 });
    try {
      const result = await downloadAreaPackage(area.id, { onProgress: setProgress });
      await loadOfflineState();
      toast.show({
        title: 'Oblast je offline',
        message:
          `Stáhli jsme ${result.routeCount} ${pluralizeRoutes(result.routeCount)} a ${result.photoCount} ` +
          `${pluralizePhotos(result.photoCount)} (${formatByteSize(result.byteSize)}).` +
          (result.failedPhotoCount > 0
            ? ` ${result.failedPhotoCount} fotek se nepovedlo stáhnout, zkuste to znovu později.`
            : ''),
        variant: result.failedPhotoCount > 0 ? 'info' : 'success',
        durationMs: 5200,
      });
    } catch (error) {
      toast.show({
        title: 'Stahování se nepovedlo',
        message: error instanceof Error ? error.message : 'Neznámá chyba.',
        variant: 'error',
        durationMs: 5200,
      });
    } finally {
      setDownloading(false);
      setProgress(null);
    }
  }, [area.id, loadOfflineState, toast]);

  const handleRemovePackage = useCallback(async () => {
    setRemoving(true);
    try {
      await removeAreaPackage(area.id);
      await loadOfflineState();
      toast.show({
        title: 'Balíček smazaný',
        message: 'Fotky oblasti jsme z telefonu odstranili. Data cest zůstávají v katalogu.',
        variant: 'info',
      });
    } catch (error) {
      toast.show({
        title: 'Mazání se nepovedlo',
        message: error instanceof Error ? error.message : 'Neznámá chyba.',
        variant: 'error',
      });
    } finally {
      setRemoving(false);
    }
  }, [area.id, loadOfflineState, toast]);

  const handleRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      const watchedIds = await fetchWatchedCatalogAreaIds();
      setWatched(watchedIds.includes(area.id));
      await loadOfflineState();
    } catch {
      // Stav sledování je jen doplněk, kvůli němu nemá smysl hlásit chybu.
    } finally {
      setRefreshing(false);
    }
  }, [area.id, loadOfflineState]);

  const handleToggleWatch = useCallback(async () => {
    if (!authenticated) {
      toast.show({
        title: 'Sledování je zamčené',
        message: 'Pro sledování oblasti se nejdřív přihlaste ke svému sync účtu v profilu.',
        variant: 'info',
        durationMs: 4200,
      });
      return;
    }

    setUpdating(true);
    try {
      if (watched) {
        await unwatchPublicCatalogArea(area.id);
        setWatched(false);
      } else {
        await watchPublicCatalogArea(area.id);
        setWatched(true);
      }
    } catch (error) {
      toast.show({
        title: 'Sledování se nepovedlo uložit',
        message: String(error),
        variant: 'error',
        durationMs: 5200,
      });
    } finally {
      setUpdating(false);
    }
  }, [area.id, authenticated, toast, watched]);

  return (
    <Screen onRefresh={handleRefresh} refreshing={refreshing}>
      <View style={styles.card}>
        <Text style={styles.areaName}>{area.name}</Text>
        <Text style={styles.areaMeta}>
          {`${describeRouteType(area.type)} · ${formatRouteCount(area.routeCount)}`}
        </Text>
        <Button
          title={watched ? 'Přestat sledovat' : 'Sledovat oblast'}
          variant={watched ? 'secondary' : 'primary'}
          onPress={handleToggleWatch}
          loading={updating}
          fullWidth
          style={styles.watchButton}
        />
      </View>

      <SectionLabel>Offline balíček</SectionLabel>
      <View style={styles.card}>
        <Text style={styles.offlineTitle}>
          {offlinePackage ? 'Oblast je stažená' : 'Mít oblast po ruce bez signálu'}
        </Text>
        <Text style={styles.areaMeta}>{describeOfflineState(offlinePackage, estimate)}</Text>

        {downloading && progress ? (
          <>
            <View style={styles.progressTrack}>
              <View
                style={[
                  styles.progressFill,
                  { width: `${Math.round(calculateProgressRatio(progress) * 100)}%` },
                ]}
              />
            </View>
            <Text style={styles.areaMeta}>{describeProgress(progress)}</Text>
          </>
        ) : null}

        <Button
          title={offlinePackage ? 'Stáhnout znovu' : 'Stáhnout offline balíček'}
          onPress={handleDownloadPackage}
          loading={downloading}
          disabled={downloading || removing}
          fullWidth
          style={styles.watchButton}
        />
        {offlinePackage ? (
          <Button
            title="Smazat balíček"
            onPress={handleRemovePackage}
            variant="secondary"
            loading={removing}
            disabled={downloading || removing}
            fullWidth
            style={styles.offlineSecondaryButton}
          />
        ) : null}
      </View>

      <PhotoGallery targetKind="area" targetId={area.id} label="Fotky oblasti" />

      <SectionLabel>Jak to funguje</SectionLabel>
      <SectionHint>
        Fotky u oblasti jsou společné — co nahrajete, uvidí všichni ostatní. Před odesláním se
        zmenší, takže ani na datech, ani v katalogu nezaberou zbytečně místo. Svoje fotky můžete
        kdykoli smazat.
      </SectionHint>
      <SectionHint>
        Offline balíček předstáhne data cest a fotky téhle oblasti do telefonu. Pod skalami pak
        appka nepotřebuje signál; stahujte ho radši na wifi. Smazáním zmizí jen stažené fotky,
        vaše vlastní data ani katalog se nemažou.
      </SectionHint>
    </Screen>
  );
}

/** Jedna věta o stavu balíčku: co je stažené, nebo co by se stáhlo. */
function describeOfflineState(
  offlinePackage: OfflineAreaPackage | null,
  estimate: OfflinePackageEstimate | null
): string {
  if (offlinePackage) {
    const parts = [
      `${offlinePackage.routeCount} ${pluralizeRoutes(offlinePackage.routeCount)}`,
      `${offlinePackage.photoCount} ${pluralizePhotos(offlinePackage.photoCount)}`,
      formatByteSize(offlinePackage.byteSize),
    ];
    return `${parts.join(' · ')} · stáhnuto ${new Date(offlinePackage.downloadedAt).toLocaleDateString('cs-CZ')}`;
  }

  if (estimate) {
    return estimate.photoCount === 0
      ? `${estimate.routeCount} ${pluralizeRoutes(estimate.routeCount)}, oblast zatím nemá žádné fotky`
      : `Ke stažení: ${estimate.routeCount} ${pluralizeRoutes(estimate.routeCount)} a ${estimate.photoCount} ${pluralizePhotos(
          estimate.photoCount
        )} (${formatByteSize(estimate.byteSize)})`;
  }

  return 'Velikost balíčku zjistíme, až bude signál.';
}

function describeProgress(progress: OfflinePackageProgress): string {
  if (progress.phase === 'routes') {
    return 'Stahuju data cest…';
  }
  if (progress.phase === 'done') {
    return 'Hotovo';
  }
  return progress.total === 0
    ? 'Oblast nemá žádné fotky'
    : `Fotky ${progress.completed} z ${progress.total}`;
}

function calculateProgressRatio(progress: OfflinePackageProgress): number {
  if (progress.phase === 'done') {
    return 1;
  }
  if (progress.total <= 0) {
    return progress.phase === 'routes' ? 0.1 : 1;
  }
  // Data cest jsou první desetina, fotky zbytek - jinak by ukazatel skočil
  // na 100 % hned po prvním requestu.
  const photoRatio = progress.completed / progress.total;
  return progress.phase === 'routes' ? 0.1 * photoRatio : 0.1 + 0.9 * photoRatio;
}

function pluralizeRoutes(count: number): string {
  if (count === 1) {
    return 'cestu';
  }
  return count >= 2 && count <= 4 ? 'cesty' : 'cest';
}

function pluralizePhotos(count: number): string {
  if (count === 1) {
    return 'fotku';
  }
  return count >= 2 && count <= 4 ? 'fotky' : 'fotek';
}

function createStyles(colors: AppColors) {
  return StyleSheet.create({
    card: {
      backgroundColor: colors.surface,
      borderRadius: radius.card,
      borderWidth: 1,
      borderColor: colors.border,
      padding: spacing.lg,
      gap: spacing.xs,
    },
    areaName: {
      ...typography.cardTitle,
      color: colors.text,
    },
    areaMeta: {
      ...typography.caption,
      color: colors.textMuted,
    },
    watchButton: {
      marginTop: spacing.md,
    },
    offlineTitle: {
      ...typography.rowTitle,
      color: colors.text,
    },
    offlineSecondaryButton: {
      marginTop: spacing.sm,
    },
    progressTrack: {
      height: 6,
      borderRadius: 3,
      backgroundColor: colors.surfaceMuted,
      overflow: 'hidden',
      marginTop: spacing.md,
    },
    progressFill: {
      height: 6,
      borderRadius: 3,
      backgroundColor: colors.primary,
    },
  });
}
