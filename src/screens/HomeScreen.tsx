import React, { useState, useCallback, useEffect, useMemo, useRef } from 'react';
import {
  Alert,
  View,
  Text,
  SectionList,
  TextInput,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  RefreshControl,
} from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { ClimbingRoute, FilterState, SortState } from '../types';
import { getFilteredRoutes, updateRoute } from '../database/routeRepository';
import { getAllAreas } from '../database/areaRepository';
import { RouteCard } from '../components/RouteCard';
import { RouteFilterSheet } from '../components/RouteFilterSheet';
import { FilterBar } from '../components/FilterBar';
import { EmptyState } from '../components/EmptyState';
import { Icon } from '../components/Icon';
import type { RootStackParamList } from '../navigation/AppNavigator';
import { AppColors, useAppTheme, useThemedStyles } from '../theme';
import { elevation, radius, spacing, typography } from '../theme/tokens';
import { formatStoredDate } from '../utils/date';
import { formatRouteCount } from '../utils/plural';
import {
  DEFAULT_ROUTE_FILTER,
  DEFAULT_ROUTE_SORT,
  buildRouteFilterChips,
  countActiveRouteFilters,
  describeRouteSort,
} from '../utils/routeFilters';

type RouteSection = {
  title: string;
  areaId: string | null;
  totalCount: number;
  data: ClimbingRoute[];
};

/**
 * Seznam vlastních cest seskupený podle oblastí.
 *
 * Rework: hledání a filtry jsou v jednom kompaktním pásu (filtry se otevírají
 * v bottom sheetu místo trvale rozbaleného panelu) a pás "Naposledy lezené"
 * se zobrazí jen když opravdu něco má.
 */
export function HomeScreen() {
  const { colors } = useAppTheme();
  const styles = useThemedStyles(createStyles);
  const [routes, setRoutes] = useState<ClimbingRoute[]>([]);
  const [areaNames, setAreaNames] = useState<Record<string, string>>({});
  const [collapsedSections, setCollapsedSections] = useState<Record<string, boolean>>({});
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<FilterState>(DEFAULT_ROUTE_FILTER);
  const [sort, setSort] = useState<SortState>(DEFAULT_ROUTE_SORT);
  const [filterSheetVisible, setFilterSheetVisible] = useState(false);
  // Počet výsledků pro rozpracovaný stav v panelu filtrů.
  const [draftResultCount, setDraftResultCount] = useState<number | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const draftCountTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (draftCountTimer.current) {
        clearTimeout(draftCountTimer.current);
      }
    },
    []
  );

  const loadRoutes = useCallback(async () => {
    const [data, areas] = await Promise.all([getFilteredRoutes(search, filter, sort), getAllAreas()]);
    setAreaNames(Object.fromEntries(areas.map((area) => [area.id, area.name])));
    setRoutes(data);
  }, [search, filter, sort]);

  const toggleSection = useCallback((sectionKey: string) => {
    setCollapsedSections((current) => ({ ...current, [sectionKey]: !current[sectionKey] }));
  }, []);

  const recentRoutes = useMemo(
    () =>
      [...routes]
        .filter((route) => route.last_ascent_date)
        .sort((left, right) => (right.last_ascent_date ?? '').localeCompare(left.last_ascent_date ?? ''))
        .slice(0, 8),
    [routes]
  );

  const sections = useMemo(
    () => buildSections(routes, areaNames, collapsedSections),
    [routes, areaNames, collapsedSections]
  );

  const activeFilterCount = useMemo(() => countActiveRouteFilters(filter), [filter]);

  const filterChips = useMemo(() => {
    const chips = buildRouteFilterChips(filter).map((chip) => ({
      key: chip.key,
      label: chip.label,
      onRemove: () => setFilter((current) => chip.clear(current)),
    }));

    // Řazení se dá z lišty vrátit na výchozí, ale nepočítá se do filtrů.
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
  }, [filter, sort]);

  const handleToggleFavorite = useCallback(
    async (route: ClimbingRoute) => {
      try {
        await updateRoute(route.id, { favorite: !route.favorite });
        await loadRoutes();
      } catch (error) {
        Alert.alert('Chyba', `Nepodařilo se uložit oblíbenou cestu: ${error}`);
      }
    },
    [loadRoutes]
  );

  useFocusEffect(
    useCallback(() => {
      loadRoutes();
    }, [loadRoutes])
  );

  const handleRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await loadRoutes();
    } finally {
      setRefreshing(false);
    }
  }, [loadRoutes]);

  const handleResetFilters = useCallback(() => {
    setFilter(DEFAULT_ROUTE_FILTER);
    setSort(DEFAULT_ROUTE_SORT);
  }, []);

  /**
   * Spočítá, kolik cest by rozpracovaný filtr vrátil. Dotaz je proti lokální
   * SQLite, takže je rychlý, ale i tak se posune o 200 ms za posledním
   * pohybem posuvníku.
   */
  const handleDraftChange = useCallback(
    (draftFilter: FilterState, draftSort: SortState) => {
      if (draftCountTimer.current) {
        clearTimeout(draftCountTimer.current);
      }

      draftCountTimer.current = setTimeout(async () => {
        try {
          const preview = await getFilteredRoutes(search, draftFilter, draftSort);
          setDraftResultCount(preview.length);
        } catch {
          setDraftResultCount(null);
        }
      }, 200);
    },
    [search]
  );

  const handleOpenFilters = useCallback(() => {
    setDraftResultCount(routes.length);
    setFilterSheetVisible(true);
  }, [routes.length]);

  const handleApplyFilters = useCallback((nextFilter: FilterState, nextSort: SortState) => {
    setFilter(nextFilter);
    setSort(nextSort);
    setFilterSheetVisible(false);
  }, []);

  return (
    <View style={styles.container}>
      <FilterBar
        search={{
          value: search,
          placeholder: 'Hledat cesty a oblasti...',
          onChange: setSearch,
          onSubmit: loadRoutes,
        }}
        activeCount={activeFilterCount}
        onOpenFilters={handleOpenFilters}
        chips={filterChips}
        onClearAll={handleResetFilters}
      />

      <SectionList
        sections={sections}
        keyExtractor={(item) => item.id}
        stickySectionHeadersEnabled={false}
        renderSectionHeader={({ section }) => {
          const sectionKey = section.areaId ?? 'unassigned';
          const collapsed = collapsedSections[sectionKey] === true;
          return (
            <TouchableOpacity
              style={styles.sectionHeader}
              onPress={() => toggleSection(sectionKey)}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityState={{ expanded: !collapsed }}
              accessibilityLabel={`${section.title}, ${formatRouteCount(section.totalCount)}`}
              accessibilityHint={collapsed ? 'Rozbalí seznam cest' : 'Sbalí seznam cest'}
            >
              <View style={styles.sectionHeaderCopy}>
                <Text style={styles.sectionTitle} numberOfLines={1}>
                  {section.title}
                </Text>
                <Text style={styles.sectionMeta}>{formatRouteCount(section.totalCount)}</Text>
              </View>
              <Icon
                name="chevron"
                size={16}
                color={colors.textMuted}
                style={collapsed ? undefined : styles.chevronOpen}
              />
            </TouchableOpacity>
          );
        }}
        renderItem={({ item }) => (
          <RouteCard
            route={item}
            onPress={() => navigation.navigate('RouteDetail', { routeId: item.id })}
            onAddAscent={() => navigation.navigate('AddAscent', { routeId: item.id })}
            onToggleFavorite={() => handleToggleFavorite(item)}
          />
        )}
        ListHeaderComponent={
          recentRoutes.length > 0 ? (
            <View style={styles.recentPanel}>
              <Text style={styles.recentTitle}>Naposledy lezené</Text>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.recentList}
              >
                {recentRoutes.map((route) => (
                  <TouchableOpacity
                    key={route.id}
                    style={styles.recentCard}
                    onPress={() => navigation.navigate('RouteDetail', { routeId: route.id })}
                    activeOpacity={0.75}
                  >
                    <View style={styles.recentCardHeader}>
                      <Text style={styles.recentCardName} numberOfLines={1}>
                        {route.name}
                      </Text>
                      <Text style={styles.recentCardGrade}>{route.grade || '?'}</Text>
                    </View>
                    <Text style={styles.recentCardArea} numberOfLines={1}>
                      {route.area_id ? areaNames[route.area_id] ?? 'Neznámá oblast' : 'Bez oblasti'}
                    </Text>
                    <Text style={styles.recentCardDate}>
                      {route.last_ascent_date ? formatStoredDate(route.last_ascent_date) : 'nedávno'}
                    </Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>
            </View>
          ) : null
        }
        ListEmptyComponent={
          <EmptyState
            icon="routes"
            title={activeFilterCount > 0 || search ? 'Nic nenalezeno' : 'Žádné cesty'}
            description={
              activeFilterCount > 0 || search
                ? 'Žádná cesta neodpovídá hledání nebo filtrům.'
                : 'Přidejte svou první cestu a začněte zaznamenávat výstupy.'
            }
            actionTitle={activeFilterCount > 0 || search ? 'Zrušit filtry' : 'Přidat cestu'}
            onAction={
              activeFilterCount > 0 || search
                ? () => {
                    setSearch('');
                    handleResetFilters();
                  }
                : () => navigation.navigate('AddRoute')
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

      <TouchableOpacity
        style={styles.fab}
        onPress={() => navigation.navigate('AddRoute')}
        activeOpacity={0.85}
        accessibilityRole="button"
        accessibilityLabel="Přidat cestu"
      >
        <Icon name="plus" size={24} color={colors.textOnDark} />
      </TouchableOpacity>

      <RouteFilterSheet
        visible={filterSheetVisible}
        filter={filter}
        sort={sort}
        resultCount={draftResultCount}
        onDraftChange={handleDraftChange}
        onApply={handleApplyFilters}
        onClose={() => setFilterSheetVisible(false)}
      />
    </View>
  );
}

function createStyles(colors: AppColors) {
  return StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: colors.background,
    },
    list: {
      paddingBottom: spacing.xxl + 56,
    },
    emptyList: {
      flexGrow: 1,
    },
    recentPanel: {
      paddingTop: spacing.lg,
      paddingBottom: spacing.sm,
    },
    recentTitle: {
      ...typography.overline,
      color: colors.textMuted,
      textTransform: 'uppercase',
      marginHorizontal: spacing.lg,
      marginBottom: spacing.md,
    },
    recentList: {
      paddingHorizontal: spacing.lg,
      gap: spacing.md,
    },
    recentCard: {
      width: 180,
      padding: spacing.md,
      borderRadius: radius.control,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
    },
    recentCardHeader: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      gap: spacing.sm,
    },
    recentCardName: {
      ...typography.rowTitle,
      color: colors.text,
      flex: 1,
    },
    recentCardGrade: {
      ...typography.caption,
      fontWeight: '800',
      color: colors.primary,
    },
    recentCardArea: {
      ...typography.caption,
      color: colors.textMuted,
      marginTop: spacing.xs,
    },
    recentCardDate: {
      fontSize: 11,
      color: colors.textMuted,
      marginTop: spacing.sm,
    },
    sectionHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      marginHorizontal: spacing.lg,
      marginTop: spacing.lg,
      marginBottom: spacing.xs,
    },
    sectionHeaderCopy: {
      flex: 1,
    },
    sectionTitle: {
      ...typography.cardTitle,
      color: colors.text,
    },
    sectionMeta: {
      ...typography.caption,
      color: colors.textMuted,
      marginTop: 1,
    },
    chevronOpen: {
      transform: [{ rotate: '90deg' }],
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

function buildSections(
  routes: ClimbingRoute[],
  areaNames: Record<string, string>,
  collapsedSections: Record<string, boolean>
): RouteSection[] {
  const sections = new Map<string, RouteSection>();

  routes.forEach((route) => {
    const sectionKey = route.area_id ?? 'unassigned';
    const title = route.area_id ? areaNames[route.area_id] ?? 'Neznámá oblast' : 'Bez oblasti';

    if (!sections.has(sectionKey)) {
      sections.set(sectionKey, { title, areaId: route.area_id, totalCount: 0, data: [] });
    }

    const section = sections.get(sectionKey)!;
    section.totalCount += 1;

    // Sbalená sekce si drží počet, ale položky do seznamu nedává.
    if (collapsedSections[sectionKey] !== true) {
      section.data.push(route);
    }
  });

  return Array.from(sections.values());
}
