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

  useEffect(() => {
    navigation.setOptions({ title: area.name });
  }, [area.name, navigation]);

  useEffect(() => {
    refreshSyncSession()
      .then((account) => setAuthenticated(account.isAuthenticated))
      .catch(() => setAuthenticated(false));
  }, []);

  const handleRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      const watchedIds = await fetchWatchedCatalogAreaIds();
      setWatched(watchedIds.includes(area.id));
    } catch {
      // Stav sledování je jen doplněk, kvůli němu nemá smysl hlásit chybu.
    } finally {
      setRefreshing(false);
    }
  }, [area.id]);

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

      <PhotoGallery targetKind="area" targetId={area.id} label="Fotky oblasti" />

      <SectionLabel>Jak to funguje</SectionLabel>
      <SectionHint>
        Fotky u oblasti jsou společné — co nahrajete, uvidí všichni ostatní. Před odesláním se
        zmenší, takže ani na datech, ani v katalogu nezaberou zbytečně místo. Svoje fotky můžete
        kdykoli smazat.
      </SectionHint>
    </Screen>
  );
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
  });
}
