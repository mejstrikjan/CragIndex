import React, { useState, useCallback, useEffect, useMemo, useRef } from 'react';
import {
  Alert,
  View,
  Text,
  SectionList,
  TextInput,
  StyleSheet,
  TouchableOpacity,
  RefreshControl,
} from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { ClimbingRoute, FilterState, SortState } from '../types';
import { getFilteredRoutes, updateRoute } from '../database/routeRepository';
import { getAllAreas } from '../database/areaRepository';
import { getAllSectors } from '../database/sectorRepository';
import { getAllCrags } from '../database/cragRepository';
import { RouteCard } from '../components/RouteCard';
import { RouteFilterSheet } from '../components/RouteFilterSheet';
import { FilterBar } from '../components/FilterBar';
import { EmptyState } from '../components/EmptyState';
import { Icon } from '../components/Icon';
import type { RootStackParamList } from '../navigation/AppNavigator';
import { AppColors, useAppTheme, useThemedStyles } from '../theme';
import { elevation, spacing, typography } from '../theme/tokens';
import { formatRouteCount } from '../utils/plural';
import {
  DEFAULT_ROUTE_FILTER,
  DEFAULT_ROUTE_SORT,
  buildRouteFilterChips,
  countActiveRouteFilters,
  describeRouteSort,
  resolveAreaIds,
  resolveAscentFilter,
} from '../utils/routeFilters';
import {
  applySessionAreaContext,
  dismissSessionAreaContext,
  getSessionAreaContext,
  isSessionAreaContextDismissed,
  type SessionAreaContext,
} from '../services/sessionContextService';

type RouteSection = {
  title: string;
  areaId: string | null;
  totalCount: number;
  data: ClimbingRoute[];
};

/**
 * Seznam vlastních cest seskupený podle oblastí.
 *
 * Hledání a filtry jsou v jednom kompaktním pásu (filtry se otevírají v bottom
 * sheetu místo trvale rozbaleného panelu), doplněném přepínači „Skrýt
 * vylezené“ a „Jen oblíbené“ na jedno klepnutí. Nad seznamem schválně nic
 * dalšího není — obrazovka je seznam cest, ne rozcestník.
 */
export function HomeScreen() {
  const { colors } = useAppTheme();
  const styles = useThemedStyles(createStyles);
  const [routes, setRoutes] = useState<ClimbingRoute[]>([]);
  const [areaNames, setAreaNames] = useState<Record<string, string>>({});
  const [areaOptions, setAreaOptions] = useState<Array<{ id: string; name: string }>>([]);
  const [sessionAreaContext, setSessionAreaContext] = useState<SessionAreaContext | null>(null);
  // Oblast, kterou do filtru nasadil kontext. Podle ní se pozná, že omezení
  // patří session, a dá se po jejím ukončení samo pustit.
  const contextAppliedAreaId = useRef<string | null>(null);
  const [sectorOptions, setSectorOptions] = useState<
    Array<{ id: string; name: string; parentName: string | null }>
  >([]);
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
    const [data, areas, sectors, crags] = await Promise.all([
      getFilteredRoutes(search, filter, sort),
      getAllAreas(),
      getAllSectors(),
      getAllCrags(),
    ]);

    setAreaNames(Object.fromEntries(areas.map((area) => [area.id, area.name])));
    setAreaOptions(
      areas
        .map((area) => ({ id: area.id, name: area.name }))
        .sort((a, b) => a.name.localeCompare(b.name, 'cs'))
    );

    // Sektory se napříč skalami jmenují stejně ("Stěna A"), takže k nim patří
    // i jméno nadřazené skály nebo oblasti, aby šly v nabídce rozeznat.
    const parentNames: Record<string, string> = {
      ...Object.fromEntries(areas.map((area) => [area.id, area.name])),
      ...Object.fromEntries(crags.map((crag) => [crag.id, crag.name])),
    };
    setSectorOptions(
      sectors
        .map((sector) => ({
          id: sector.id,
          name: sector.name,
          parentName:
            (sector.crag_id ? parentNames[sector.crag_id] : null) ??
            (sector.area_id ? parentNames[sector.area_id] : null) ??
            null,
        }))
        .sort((a, b) => a.name.localeCompare(b.name, 'cs'))
    );

    setRoutes(data);
  }, [search, filter, sort]);

  const toggleSection = useCallback((sectionKey: string) => {
    setCollapsedSections((current) => ({ ...current, [sectionKey]: !current[sectionKey] }));
  }, []);

  const sections = useMemo(
    () => buildSections(routes, areaNames, collapsedSections),
    [routes, areaNames, collapsedSections]
  );

  const activeFilterCount = useMemo(() => countActiveRouteFilters(filter), [filter]);

  const hideClimbed = resolveAscentFilter(filter) === 'unclimbed';

  const handleToggleHideClimbed = useCallback(() => {
    setFilter((current) => ({
      ...current,
      ascentState: resolveAscentFilter(current) === 'unclimbed' ? 'all' : 'unclimbed',
    }));
  }, []);

  const filterChips = useMemo(() => {
    const chips = buildRouteFilterChips(
      filter,
      Object.fromEntries(sectorOptions.map((option) => [option.id, option.name])),
      areaNames
    )
      // Co má svůj přepínač v liště, nedubluje se ještě jako štítek. Platí to
      // ale jen pro stav, který ten přepínač umí ukázat — „Vylezené“ se
      // zapíná jen v panelu, takže štítek je jediné, co na něj upozorní.
      .filter((chip) => !(chip.key === 'ascentState' && hideClimbed))
      .filter((chip) => chip.key !== 'favorites')
      .map((chip) => ({
        key: chip.key,
        label: chip.label,
        onRemove: () => {
          setFilter((current) => chip.clear(current));
          // Odebrání oblasti ze štítků je zrušení kontextu. Bez zapamatování
          // by se vrátil při dalším příchodu na obrazovku.
          if (sessionAreaContext && chip.key === `area-${sessionAreaContext.areaId}`) {
            contextAppliedAreaId.current = null;
            void dismissSessionAreaContext(sessionAreaContext.sessionId);
          }
        },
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
  }, [areaNames, filter, hideClimbed, sectorOptions, sessionAreaContext, sort]);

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

  /**
   * Oblast běžící session jako kontext seznamu.
   *
   * Nasazuje se při příchodu na obrazovku, ne jen při startu aplikace -
   * session se spouští v deníku a uživatel se sem vrací až potom.
   *
   * Dvě věci mají přednost před kontextem: ručně vybrané oblasti ve filtru
   * a dřívější zrušení omezení u téhle session.
   */
  const syncSessionAreaContext = useCallback(async () => {
    const context = await getSessionAreaContext();
    setSessionAreaContext(context);

    // Session skončila (nebo se přepnula na jinou oblast): omezení, které
    // nasadil kontext, se pustí samo. Je to kontext, ne filtr, který by měl
    // přežít to, k čemu patřil. Ručně vybrané oblasti zůstávají.
    const appliedAreaId = contextAppliedAreaId.current;
    if (appliedAreaId && appliedAreaId !== context?.areaId) {
      contextAppliedAreaId.current = null;
      setFilter((current) => {
        const areaIds = resolveAreaIds(current);
        return areaIds.length === 1 && areaIds[0] === appliedAreaId
          ? { ...current, areaIds: [] }
          : current;
      });
    }

    if (!context || (await isSessionAreaContextDismissed(context.sessionId))) {
      return;
    }

    // Vlastní výběr oblastí má přednost, proto se kontext nasazuje jen do
    // prázdného pole - a až po zjištění, že zrušený není, aby seznam
    // nezablikal omezením, které hned zmizí.
    setFilter((current) => {
      if (resolveAreaIds(current).length > 0) {
        return current;
      }
      contextAppliedAreaId.current = context.areaId;
      return applySessionAreaContext(current, context);
    });
  }, []);

  useFocusEffect(
    useCallback(() => {
      loadRoutes();
      void syncSessionAreaContext();
    }, [loadRoutes, syncSessionAreaContext])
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
    contextAppliedAreaId.current = null;
    if (sessionAreaContext) {
      void dismissSessionAreaContext(sessionAreaContext.sessionId);
    }
  }, [sessionAreaContext]);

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

  const contextActive =
    sessionAreaContext !== null && resolveAreaIds(filter).includes(sessionAreaContext.areaId);

  const handleToggleContext = useCallback(() => {
    if (!sessionAreaContext) {
      return;
    }

    if (contextActive) {
      contextAppliedAreaId.current = null;
      setFilter((current) => ({
        ...current,
        areaIds: resolveAreaIds(current).filter((item) => item !== sessionAreaContext.areaId),
      }));
      void dismissSessionAreaContext(sessionAreaContext.sessionId);
      return;
    }

    contextAppliedAreaId.current = sessionAreaContext.areaId;
    setFilter((current) => applySessionAreaContext(current, sessionAreaContext));
  }, [contextActive, sessionAreaContext]);

  return (
    <View style={styles.container}>
      {sessionAreaContext ? (
        <TouchableOpacity
          style={[styles.contextBanner, contextActive && styles.contextBannerActive]}
          onPress={handleToggleContext}
          activeOpacity={0.8}
          accessibilityRole="button"
          accessibilityState={{ selected: contextActive }}
          accessibilityHint={
            contextActive ? 'Zruší omezení na oblast session' : 'Omezí seznam na oblast session'
          }
        >
          <Icon name="routes" size={18} color={contextActive ? colors.primary : colors.textMuted} />
          <View style={styles.contextCopy}>
            <Text style={styles.contextTitle} numberOfLines={1}>
              {contextActive
                ? `Jste v oblasti ${sessionAreaContext.areaName}`
                : `Session běží v oblasti ${sessionAreaContext.areaName}`}
            </Text>
            <Text style={styles.contextMeta} numberOfLines={1}>
              {contextActive ? 'Seznam je omezený · zrušit' : 'Omezit seznam na tuhle oblast'}
            </Text>
          </View>
        </TouchableOpacity>
      ) : null}

      <FilterBar
        search={{
          value: search,
          placeholder: 'Hledat cesty a oblasti...',
          onChange: setSearch,
          onSubmit: loadRoutes,
        }}
        activeCount={activeFilterCount}
        onOpenFilters={handleOpenFilters}
        toggles={[
          {
            key: 'hideClimbed',
            label: 'Skrýt vylezené',
            icon: 'check',
            active: hideClimbed,
            onToggle: handleToggleHideClimbed,
          },
          {
            key: 'favoritesOnly',
            label: 'Jen oblíbené',
            icon: 'star',
            active: filter.favoritesOnly,
            onToggle: () =>
              setFilter((current) => ({ ...current, favoritesOnly: !current.favoritesOnly })),
          },
        ]}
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
        areaOptions={areaOptions}
        sectorOptions={sectorOptions}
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
    contextBanner: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      marginHorizontal: spacing.lg,
      marginTop: spacing.sm,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.sm,
      borderRadius: 14,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surface,
    },
    contextBannerActive: {
      borderColor: colors.primary,
      backgroundColor: colors.primarySoft,
    },
    contextCopy: {
      flex: 1,
    },
    contextTitle: {
      ...typography.caption,
      fontWeight: '800',
      color: colors.text,
    },
    contextMeta: {
      fontSize: 11,
      color: colors.textMuted,
      marginTop: 1,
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
