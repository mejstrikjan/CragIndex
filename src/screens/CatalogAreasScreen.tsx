import React, { useCallback, useMemo, useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';
import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { loadCatalogMetadata } from '../services/catalogService';
import { unwatchPublicCatalogArea, watchPublicCatalogArea } from '../services/syncService';
import type { RootStackParamList } from '../navigation/AppNavigator';
import { PublicCatalogAreaSummary } from '../types';
import { AppColors, useAppTheme, useThemedStyles } from '../theme';
import { radius, spacing, typography } from '../theme/tokens';
import { formatAreaCount, formatRouteCount } from '../utils/plural';
import { describeRouteType } from '../utils/routeType';
import { areaIconThumbUri } from '../utils/areaIcon';
import { Screen, SectionHint, SectionLabel } from '../components/Screen';
import { ListGroup, ListRow } from '../components/ListRow';
import { Icon } from '../components/Icon';
import { useToast } from '../ui/toast';

/** Kolik nesledovaných oblastí se nabídne bez hledání a kolik s ním. */
const SUGGESTION_LIMIT = 16;
const SEARCH_RESULT_LIMIT = 24;

/**
 * Správa sledovaných oblastí katalogu.
 *
 * Dřív to byl panel s vlastním hledáním uprostřed katalogu, hned pod
 * filtry. Jako vlastní stránka má místo na celý seznam a katalog zůstal
 * jen seznamem cest.
 */
export function CatalogAreasScreen() {
  const { colors } = useAppTheme();
  const styles = useThemedStyles(createStyles);
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { params } = useRoute<RouteProp<RootStackParamList, 'CatalogAreas'>>();
  const toast = useToast();

  const [areas, setAreas] = useState<PublicCatalogAreaSummary[]>(params.areas);
  const [watchedAreaIds, setWatchedAreaIds] = useState<string[]>(params.watchedAreaIds);
  const [searchQuery, setSearchQuery] = useState('');
  const [updatingAreaId, setUpdatingAreaId] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const watchedAreaSet = useMemo(() => new Set(watchedAreaIds), [watchedAreaIds]);

  const watchedAreas = useMemo(
    () => areas.filter((area) => watchedAreaSet.has(area.id)),
    [areas, watchedAreaSet]
  );

  const availableAreas = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return areas
      .filter((area) => !watchedAreaSet.has(area.id))
      .filter((area) => !query || area.name.toLowerCase().includes(query))
      .slice(0, query ? SEARCH_RESULT_LIMIT : SUGGESTION_LIMIT);
  }, [areas, searchQuery, watchedAreaSet]);

  const handleRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      const metadata = await loadCatalogMetadata();
      setAreas(metadata.areas);
      setWatchedAreaIds(metadata.watchedAreaIds);
    } catch (error) {
      toast.show({ title: 'Oblasti se nepovedlo načíst', message: String(error), variant: 'error' });
    } finally {
      setRefreshing(false);
    }
  }, [toast]);

  const handleToggleArea = useCallback(
    async (area: PublicCatalogAreaSummary) => {
      setUpdatingAreaId(area.id);
      try {
        if (watchedAreaSet.has(area.id)) {
          await unwatchPublicCatalogArea(area.id);
          setWatchedAreaIds((current) => current.filter((item) => item !== area.id));
        } else {
          await watchPublicCatalogArea(area.id);
          setWatchedAreaIds((current) => Array.from(new Set([...current, area.id])));
        }
      } catch (error) {
        toast.show({
          title: 'Oblasti se nepovedlo uložit',
          message: String(error),
          variant: 'error',
          durationMs: 5200,
        });
      } finally {
        setUpdatingAreaId(null);
      }
    },
    [toast, watchedAreaSet]
  );

  return (
    <Screen onRefresh={handleRefresh} refreshing={refreshing}>
      <SectionHint>
        Sledované oblasti určují, co se načítá v režimu „Moje oblasti“ a o čem dostáváte
        notifikace. Klepnutím na sledovanou oblast se dostanete na její detail s fotkami.
      </SectionHint>

      <SectionLabel>{`Sleduji (${watchedAreas.length})`}</SectionLabel>
      {watchedAreas.length > 0 ? (
        <ListGroup>
          {watchedAreas.map((area) => (
            <ListRow
              key={area.id}
              icon="eye"
              imageUri={areaIconThumbUri(area.previewUri)}
              title={area.name}
              subtitle={`${describeRouteType(area.type)} · ${formatRouteCount(area.routeCount)}`}
              value="Sleduji"
              onPress={() => navigation.navigate('CatalogAreaDetail', { area, watched: true })}
            />
          ))}
        </ListGroup>
      ) : (
        <SectionHint>Zatím nesledujete žádnou oblast. Vyberte si je níže.</SectionHint>
      )}

      <SectionLabel>Přidat oblast</SectionLabel>
      <View style={styles.searchField}>
        <Icon name="search" size={18} color={colors.textMuted} />
        <TextInput
          style={styles.searchInput}
          placeholder="Hledat oblast..."
          placeholderTextColor={colors.textMuted}
          value={searchQuery}
          onChangeText={setSearchQuery}
          autoCapitalize="none"
        />
      </View>

      {availableAreas.length > 0 ? (
        <ListGroup>
          {availableAreas.map((area) => (
            <ListRow
              key={area.id}
              icon="pin"
              imageUri={areaIconThumbUri(area.previewUri)}
              title={area.name}
              subtitle={`${describeRouteType(area.type)} · ${formatRouteCount(area.routeCount)}`}
              value={updatingAreaId === area.id ? 'Ukládám...' : '+ Sledovat'}
              onPress={() => handleToggleArea(area)}
              disabled={updatingAreaId !== null}
              hideChevron
            />
          ))}
        </ListGroup>
      ) : (
        <SectionHint>
          {searchQuery.trim()
            ? 'Hledání neodpovídá žádná další oblast.'
            : 'Všechny dostupné oblasti už sledujete.'}
        </SectionHint>
      )}

      {!searchQuery.trim() && areas.length > watchedAreas.length + SUGGESTION_LIMIT ? (
        <Text style={styles.moreHint}>
          Zobrazeno {SUGGESTION_LIMIT} z {formatAreaCount(areas.length - watchedAreas.length)}. Zbytek
          najdete hledáním.
        </Text>
      ) : null}
    </Screen>
  );
}

function createStyles(colors: AppColors) {
  return StyleSheet.create({
    searchField: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      backgroundColor: colors.surface,
      borderRadius: radius.control,
      borderWidth: 1,
      borderColor: colors.border,
      paddingHorizontal: spacing.md,
    },
    searchInput: {
      flex: 1,
      paddingVertical: spacing.md,
      fontSize: 15,
      color: colors.text,
    },
    moreHint: {
      ...typography.caption,
      color: colors.textMuted,
      marginHorizontal: spacing.xs,
      marginTop: -spacing.sm,
    },
  });
}
