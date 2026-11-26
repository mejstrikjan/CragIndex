import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, RefreshControl, StyleSheet, TouchableOpacity, View } from 'react-native';
import { FlatList } from 'react-native';
import { useFocusEffect, useNavigation, useRoute } from '@react-navigation/native';
import type { NativeStackNavigationProp, NativeStackScreenProps } from '@react-navigation/native-stack';
import { ClimbingRoute, FilterState, PublicRouteBundle, SortState } from '../types';
import { getFilteredRoutes, updateRoute, type RouteScope } from '../database/routeRepository';
import { getLocalCatalogRouteIds } from '../database/syncRepository';
import { getCachedCatalogItemsByAreaIds } from '../database/catalogCacheRepository';
import { fetchPublicRouteCatalogWithMeta } from '../services/syncService';
import { RouteCard } from '../components/RouteCard';
import { RouteFilterSheet } from '../components/RouteFilterSheet';
import { FilterBar } from '../components/FilterBar';
import { SegmentedControl } from '../components/Chip';
import { ListGroup, ListRow } from '../components/ListRow';
import { EmptyState } from '../components/EmptyState';
import { Icon } from '../components/Icon';
import type { RootStackParamList } from '../navigation/AppNavigator';
import { AppColors, useAppTheme, useThemedStyles } from '../theme';
import { elevation, spacing } from '../theme/tokens';
import {
  DEFAULT_ROUTE_FILTER,
  DEFAULT_ROUTE_SORT,
  buildRouteFilterChips,
  countActiveRouteFilters,
  describeRouteSort,
  resolveAscentFilter,
} from '../utils/routeFilters';

type Props = NativeStackScreenProps<RootStackParamList, 'RouteList'>;
type ListScope = 'mine' | 'public';

/**
 * Seznam cest v oblasti nebo v sektoru.
 *
 * Nahradil dvě obrazovky: záložku se všemi cestami a záložku katalogu. Byly to
 * vizuální dvojčata (stejný seskupený seznam, stejná lišta, dva nezávislé
 * filtrační modely, dva panely) a lišily se jen zdrojem dat - jedna ukazovala
 * vlastní cesty, druhá cizí. Tady je to jeden seznam a přepínač „Moje /
 * Veřejné", takže stažení cizí cesty k sobě je krok v rámci jednoho místa, ne
 * přechod mezi dvěma světy.
 *
 * Oblast a sektor sem nepřicházejí jako filtr, ale jako parametr navigace -
 * uživatel se sem dostal přes rozcestník oblasti, takže se nemá čím
 * prokousávat. Z panelu filtrů proto zmizely sekce Oblast a Sektor; byly to
 * nejzanořenější dvě podmínky z celých patnácti.
 */
export function RouteListScreen() {
  const { colors } = useAppTheme();
  const styles = useThemedStyles(createStyles);
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { params } = useRoute<Props['route']>();
  const { areaId, areaName, sectorId, sectorName, cragId } = params;

  // Sektor je zadaný, když přišlo jeho jméno. `sectorId === null` je bucket
  // „Bez sektoru" z rozcestníku, string je konkrétní sektor.
  const isSectorList = sectorName !== undefined;
  const scope = useMemo<RouteScope>(() => {
    if (!isSectorList) {
      return { areaId };
    }
    return sectorId ? { sectorId } : { areaId, withoutSector: true };
  }, [areaId, isSectorList, sectorId]);

  const [listScope, setListScope] = useState<ListScope>('mine');
  const [routes, setRoutes] = useState<ClimbingRoute[]>([]);
  const [publicRoutes, setPublicRoutes] = useState<PublicRouteBundle[]>([]);
  const [downloadedIds, setDownloadedIds] = useState<Set<string>>(new Set());
  const [publicLoading, setPublicLoading] = useState(false);
  const [publicHint, setPublicHint] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<FilterState>(DEFAULT_ROUTE_FILTER);
  const [sort, setSort] = useState<SortState>(DEFAULT_ROUTE_SORT);
  const [filterSheetVisible, setFilterSheetVisible] = useState(false);
  const [draftResultCount, setDraftResultCount] = useState<number | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const draftCountTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (draftCountTimer.current) {
        clearTimeout(draftCountTimer.current);
      }
    },
    []
  );

  useEffect(() => {
    navigation.setOptions({ title: sectorName ?? areaName });
  }, [areaName, navigation, sectorName]);

  const loadMine = useCallback(async () => {
    setRoutes(await getFilteredRoutes(search, filter, sort, scope));
  }, [filter, scope, search, sort]);

  /**
   * Veřejné cesty v téhle oblasti.
   *
   * Nejdřív z lokální cache, aby pod skalami bez signálu nebyl prázdný seznam,
   * a pak se zkusí server. Omezení na oblast používá serverový filtr
   * `areaIds`, který existoval, ale katalog ho nikdy nepoužil - proto se v něm
   * nedalo filtrovat podle oblasti, i když to server umí.
   */
  const loadPublic = useCallback(async () => {
    setPublicLoading(true);
    try {
      const [cached, localIds] = await Promise.all([
        getCachedCatalogItemsByAreaIds([areaId]),
        getLocalCatalogRouteIds(),
      ]);
      setPublicRoutes(cached);
      setDownloadedIds(localIds);
      setPublicHint(null);

      try {
        const result = await fetchPublicRouteCatalogWithMeta({ areaIds: [areaId] });
        setPublicRoutes(result.items);
      } catch {
        setPublicHint(
          cached.length > 0
            ? 'Bez signálu - zobrazeno z offline balíčku.'
            : 'Veřejné cesty se nepodařilo načíst. Zkuste to, až bude signál.'
        );
      }
    } finally {
      setPublicLoading(false);
    }
  }, [areaId]);

  useFocusEffect(
    useCallback(() => {
      void loadMine();
    }, [loadMine])
  );

  useEffect(() => {
    if (listScope === 'public') {
      void loadPublic();
    }
  }, [listScope, loadPublic]);

  const handleRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await (listScope === 'mine' ? loadMine() : loadPublic());
    } finally {
      setRefreshing(false);
    }
  }, [listScope, loadMine, loadPublic]);

  const handleToggleFavorite = useCallback(
    async (route: ClimbingRoute) => {
      try {
        await updateRoute(route.id, { favorite: !route.favorite });
        await loadMine();
      } catch (error) {
        Alert.alert('Chyba', `Nepodařilo se uložit oblíbenou cestu: ${error}`);
      }
    },
    [loadMine]
  );

  const activeFilterCount = useMemo(() => countActiveRouteFilters(filter), [filter]);
  const hideClimbed = resolveAscentFilter(filter) === 'unclimbed';

  const filterChips = useMemo(() => {
    const chips = buildRouteFilterChips(filter, {}, {})
      // Co má přepínač v liště, nedubluje se jako štítek.
      .filter((chip) => !(chip.key === 'ascentState' && hideClimbed))
      .filter((chip) => chip.key !== 'favorites')
      .map((chip) => ({
        key: chip.key,
        label: chip.label,
        onRemove: () => setFilter((current) => chip.clear(current)),
      }));

    const sortIsDefault =
      sort.field === DEFAULT_ROUTE_SORT.field && sort.direction === DEFAULT_ROUTE_SORT.direction;
    if (!sortIsDefault) {
      chips.push({
        key: 'sort',
        label: describeRouteSort(sort),
        onRemove: () => setSort(DEFAULT_ROUTE_SORT),
      });
    }

    return chips;
  }, [filter, hideClimbed, sort]);

  const handleDraftChange = useCallback(
    (draftFilter: FilterState, draftSort: SortState) => {
      if (draftCountTimer.current) {
        clearTimeout(draftCountTimer.current);
      }
      draftCountTimer.current = setTimeout(async () => {
        try {
          const preview = await getFilteredRoutes(search, draftFilter, draftSort, scope);
          setDraftResultCount(preview.length);
        } catch {
          setDraftResultCount(null);
        }
      }, 200);
    },
    [scope, search]
  );

  const handleResetFilters = useCallback(() => {
    // Na rozdíl od původního seznamu maže „Zrušit vše" i hledaný text. Bez
    // toho zůstal prázdný seznam bez viditelného důvodu, protože hledání
    // nebylo štítek.
    setSearch('');
    setFilter(DEFAULT_ROUTE_FILTER);
    setSort(DEFAULT_ROUTE_SORT);
  }, []);

  // Nová cesta dostane celou známou hierarchii. Sektor pod skálou bez
  // předané skály by ve výběru lokace nesouhlasil - nabídka sektorů se staví
  // podle vybrané skály.
  const addRouteParams = useMemo(
    () => ({
      areaId,
      cragId: cragId ?? undefined,
      sectorId: sectorId ?? undefined,
    }),
    [areaId, cragId, sectorId]
  );

  const publicList = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) {
      return publicRoutes;
    }
    return publicRoutes.filter((bundle) => bundle.route.name.toLowerCase().includes(query));
  }, [publicRoutes, search]);

  return (
    <View style={styles.container}>
      <View style={styles.scopeRow}>
        <SegmentedControl<ListScope>
          options={[
            { value: 'mine', label: 'Moje' },
            { value: 'public', label: 'Veřejné' },
          ]}
          value={listScope}
          onChange={setListScope}
        />
      </View>

      <FilterBar
        search={{
          value: search,
          placeholder: isSectorList ? 'Hledat v sektoru...' : 'Hledat v oblasti...',
          onChange: setSearch,
          onSubmit: listScope === 'mine' ? loadMine : undefined,
        }}
        activeCount={listScope === 'mine' ? activeFilterCount : 0}
        onOpenFilters={() => {
          setDraftResultCount(routes.length);
          setFilterSheetVisible(true);
        }}
        toggles={
          listScope === 'mine'
            ? [
                {
                  key: 'hideClimbed',
                  label: 'Skrýt vylezené',
                  icon: 'check',
                  active: hideClimbed,
                  onToggle: () =>
                    setFilter((current) => ({
                      ...current,
                      ascentState: resolveAscentFilter(current) === 'unclimbed' ? 'all' : 'unclimbed',
                    })),
                },
                {
                  key: 'favoritesOnly',
                  label: 'Jen oblíbené',
                  icon: 'star',
                  active: filter.favoritesOnly,
                  onToggle: () =>
                    setFilter((current) => ({ ...current, favoritesOnly: !current.favoritesOnly })),
                },
              ]
            : undefined
        }
        chips={listScope === 'mine' ? filterChips : []}
        onClearAll={handleResetFilters}
        statusText={listScope === 'public' ? (publicLoading ? 'Načítám veřejné cesty...' : publicHint) : null}
      />

      {listScope === 'mine' ? (
        <FlatList
          data={routes}
          keyExtractor={(item) => item.id}
          renderItem={({ item }) => (
            <RouteCard
              route={item}
              onPress={() => navigation.navigate('RouteDetail', { routeId: item.id })}
              onAddAscent={() => navigation.navigate('AddAscent', { routeId: item.id })}
              onToggleFavorite={() => handleToggleFavorite(item)}
            />
          )}
          ListEmptyComponent={
            <EmptyState
              icon="routes"
              title={activeFilterCount > 0 || search ? 'Nic nenalezeno' : 'Zatím žádné cesty'}
              description={
                activeFilterCount > 0 || search
                  ? 'Žádná cesta neodpovídá hledání nebo filtrům.'
                  : 'Založte první cestu, nebo se podívejte do veřejných.'
              }
              actionTitle={activeFilterCount > 0 || search ? 'Zrušit filtry' : 'Nová cesta'}
              onAction={
                activeFilterCount > 0 || search
                  ? handleResetFilters
                  : () => navigation.navigate('AddRoute', addRouteParams)
              }
            />
          }
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={handleRefresh}
              colors={[colors.primary]}
              tintColor={colors.primary}
              progressBackgroundColor={colors.surface}
            />
          }
          contentContainerStyle={routes.length === 0 ? styles.emptyList : styles.list}
        />
      ) : (
        <FlatList
          data={publicList}
          keyExtractor={(item) => item.id}
          renderItem={({ item }) => {
            const downloaded = downloadedIds.has(item.id);
            return (
              <View style={styles.rowWrap}>
                <ListGroup>
                  <ListRow
                    icon="catalog"
                    title={item.route.name}
                    subtitle={buildPublicSubtitle(item, downloaded)}
                    value={item.route.grade || undefined}
                    // Stejná obrazovka jako u vlastní cesty. Přepínač
                    // Moje / Veřejné dřív vedl na dvě různě vypadající
                    // místa, i když to byla tatáž cesta.
                    onPress={() =>
                      navigation.navigate('RouteDetail', { catalogRouteId: item.id, bundle: item })
                    }
                  />
                </ListGroup>
              </View>
            );
          }}
          ListEmptyComponent={
            <EmptyState
              icon="catalog"
              title={publicLoading ? 'Načítám...' : 'Žádné veřejné cesty'}
              description={
                publicHint ??
                'V katalogu pro tuhle oblast nic není. Svoje cesty můžete zveřejnit z jejich detailu.'
              }
            />
          }
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={handleRefresh}
              colors={[colors.primary]}
              tintColor={colors.primary}
              progressBackgroundColor={colors.surface}
            />
          }
          contentContainerStyle={publicList.length === 0 ? styles.emptyList : styles.list}
        />
      )}

      <TouchableOpacity
        style={styles.fab}
        onPress={() => navigation.navigate('AddRoute', addRouteParams)}
        activeOpacity={0.85}
        accessibilityRole="button"
        accessibilityLabel="Nová cesta"
      >
        <Icon name="plus" size={24} color={colors.textOnDark} />
      </TouchableOpacity>

      <RouteFilterSheet
        visible={filterSheetVisible}
        filter={filter}
        sort={sort}
        resultCount={draftResultCount}
        // Prázdné nabídky schválně: oblast a sektor určuje navigace, takže se
        // tyhle dvě sekce v panelu vůbec nevykreslí.
        areaOptions={[]}
        sectorOptions={[]}
        onDraftChange={handleDraftChange}
        onApply={(nextFilter, nextSort) => {
          setFilter(nextFilter);
          setSort(nextSort);
          setFilterSheetVisible(false);
        }}
        onClose={() => setFilterSheetVisible(false)}
      />
    </View>
  );
}

/** Popisek veřejné cesty: typ, hodnocení a jestli ji uživatel už má u sebe. */
function buildPublicSubtitle(bundle: PublicRouteBundle, downloaded: boolean): string {
  const parts: string[] = [];
  if (bundle.route.type) {
    parts.push(bundle.route.type);
  }
  const votes = bundle.rating_summary?.rating_count ?? 0;
  const average = bundle.rating_summary?.average_rating;
  if (votes > 0 && average) {
    parts.push(`${average.toFixed(1)}/5`);
  }
  parts.push(downloaded ? 'Mám u sebe' : 'Nové pro mě');
  return parts.join(' · ');
}

function createStyles(colors: AppColors) {
  return StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: colors.background,
    },
    scopeRow: {
      paddingHorizontal: spacing.lg,
      paddingTop: spacing.md,
    },
    list: {
      paddingBottom: spacing.xxl + 56,
    },
    emptyList: {
      flexGrow: 1,
    },
    rowWrap: {
      paddingHorizontal: spacing.lg,
      paddingBottom: spacing.sm,
    },
    fab: {
      position: 'absolute',
      bottom: spacing.xl,
      right: spacing.xl,
      width: 56,
      height: 56,
      borderRadius: 28,
      backgroundColor: colors.primary,
      alignItems: 'center',
      justifyContent: 'center',
      ...elevation(colors.primary, 'floating'),
    },
  });
}
