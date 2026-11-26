import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  RefreshControl,
  SectionList,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { getLocalCatalogRouteIds } from '../database/syncRepository';
import { PublicCatalogFilters } from '../services/syncService';
import {
  addCatalogRefreshListener,
  loadCatalogMetadata,
  loadCatalogWithCache,
  refreshCatalog,
} from '../services/catalogService';
import type { RootStackParamList } from '../navigation/AppNavigator';
import { PublicCatalogAreaSummary, PublicRouteBundle } from '../types';
import { AppColors, useAppTheme, useThemedStyles } from '../theme';
import { radius, spacing, typography } from '../theme/tokens';
import { SegmentedControl } from '../components/Chip';
import { FilterBar, FilterBarChip } from '../components/FilterBar';
import {
  CatalogFilterSheet,
  CatalogUiFilters,
  DEFAULT_CATALOG_FILTERS,
  countCatalogFilters,
} from '../components/CatalogFilterSheet';
import { EmptyState } from '../components/EmptyState';
import { Icon } from '../components/Icon';
import { SkeletonCatalogList } from '../components/Skeleton';
import { useToast } from '../ui/toast';
import {
  buildCatalogFilterChips,
  countMatchingCatalogItems,
  formatCommunityRatingMeta,
  groupCatalogByArea,
} from '../utils/catalog';

/** Jedna sekce seznamu odpovídá místu (skála > sektor) v rámci oblasti. */
interface CatalogSection {
  key: string;
  areaKey: string;
  areaLabel: string;
  locationLabel: string;
  /** První sekce oblasti kreslí i hlavičku oblasti. */
  isFirstOfArea: boolean;
  areaTotalCount: number;
  data: PublicRouteBundle[];
}

/**
 * Seznam veřejného katalogu.
 *
 * Rework: zmizel šestiřádkový úvodní odstavec a pás metadat (server, účet,
 * režim, cache), filtry se přesunuly do bottom sheetu a karta cesty ukazuje
 * jen to, podle čeho se vybírá. Hodnocení, historie, komentáře a nahlášení
 * problému žijí v detailu cesty (`RouteDetailScreen`), takže v seznamu nejsou
 * desítky rozbalovacích panelů.
 */
export function RouteCatalogScreen() {
  const { colors } = useAppTheme();
  const styles = useThemedStyles(createStyles);
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const toast = useToast();

  const [searchText, setSearchText] = useState('');
  const [appliedFilters, setAppliedFilters] = useState<CatalogUiFilters>(DEFAULT_CATALOG_FILTERS);
  const [filterSheetVisible, setFilterSheetVisible] = useState(false);
  // Odhad výsledků pro rozpracovaný stav, počítaný nad načtenými cestami.
  const [draftResultCount, setDraftResultCount] = useState<number | null>(null);
  const [items, setItems] = useState<PublicRouteBundle[]>([]);
  const [localCatalogIds, setLocalCatalogIds] = useState<Set<string>>(new Set());
  const [accountConfigured, setAccountConfigured] = useState(false);
  const [availableAreas, setAvailableAreas] = useState<PublicCatalogAreaSummary[]>([]);
  const [watchedAreaIds, setWatchedAreaIds] = useState<string[]>([]);
  const [catalogScopeMode, setCatalogScopeMode] = useState<'auto' | 'all' | 'watchlist'>('auto');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [backgroundRefreshing, setBackgroundRefreshing] = useState(false);
  const [collapsedAreas, setCollapsedAreas] = useState<Record<string, boolean>>({});

  const effectiveCatalogScope = useMemo<'all' | 'watchlist'>(() => {
    if (!accountConfigured) {
      return 'all';
    }
    if (catalogScopeMode === 'all') {
      return 'all';
    }
    if (catalogScopeMode === 'watchlist') {
      return 'watchlist';
    }
    return watchedAreaIds.length > 0 ? 'watchlist' : 'all';
  }, [accountConfigured, catalogScopeMode, watchedAreaIds.length]);

  const serverFilters = useMemo<PublicCatalogFilters>(
    () => ({
      queryText: appliedFilters.queryText.trim() || undefined,
      type: appliedFilters.type || null,
      gradeSystem: appliedFilters.gradeSystem || null,
      scope: effectiveCatalogScope,
      hasDescription: appliedFilters.hasDescription ? true : null,
    }),
    [
      appliedFilters.gradeSystem,
      appliedFilters.hasDescription,
      appliedFilters.queryText,
      appliedFilters.type,
      effectiveCatalogScope,
    ]
  );

  const visibleItems = useMemo(
    () =>
      appliedFilters.undownloadedOnly
        ? items.filter((bundle) => !localCatalogIds.has(bundle.id))
        : items,
    [appliedFilters.undownloadedOnly, items, localCatalogIds]
  );

  const groupedAreas = useMemo(() => groupCatalogByArea(visibleItems), [visibleItems]);

  // SectionList chce plochý seznam sekcí, tak se dvojúrovňové seskupení
  // (oblast > místo) rozloží na sekce místa a hlavička oblasti se vykreslí
  // u první sekce dané oblasti.
  const sections = useMemo<CatalogSection[]>(() => {
    const result: CatalogSection[] = [];

    groupedAreas.forEach((area) => {
      const collapsed = collapsedAreas[area.key] === true;
      area.locations.forEach((location, index) => {
        result.push({
          key: location.key,
          areaKey: area.key,
          areaLabel: area.label,
          locationLabel: location.label,
          isFirstOfArea: index === 0,
          areaTotalCount: area.totalCount,
          data: collapsed ? [] : location.items,
        });
      });
    });

    return result;
  }, [collapsedAreas, groupedAreas]);

  const activeFilterCount = useMemo(() => countCatalogFilters(appliedFilters), [appliedFilters]);

  const filterChips = useMemo(
    () =>
      buildCatalogFilterChips(appliedFilters).map((chip): FilterBarChip => ({
        key: chip.key,
        label: chip.label,
        onRemove: () => setAppliedFilters((current) => chip.clear(current)),
      })),
    [appliedFilters]
  );

  const loadCatalog = useCallback(
    async (forceRefresh = false) => {
      setLoading(true);
      try {
        const [metadata, routeIds] = await Promise.all([loadCatalogMetadata(), getLocalCatalogRouteIds()]);

        setAccountConfigured(metadata.isAuthenticated);
        setAvailableAreas(metadata.areas);
        setWatchedAreaIds(metadata.watchedAreaIds);
        setLocalCatalogIds(routeIds);

        if (forceRefresh) {
          const refreshResult = await refreshCatalog(serverFilters, true);
          setItems(refreshResult.items);
        } else {
          const catalogResult = await loadCatalogWithCache(serverFilters, metadata.watchedAreaIds);
          setItems(catalogResult.items);
          setBackgroundRefreshing(catalogResult.isRefreshing);
        }
      } catch (error) {
        toast.show({
          title: 'Katalog není dostupný',
          message: String(error),
          variant: 'error',
          durationMs: 5200,
        });
      } finally {
        setLoading(false);
      }
    },
    [serverFilters, toast]
  );

  useEffect(() => {
    return addCatalogRefreshListener((result) => {
      setItems(result.items);
      setBackgroundRefreshing(false);

      if (result.wasIncremental && (result.added > 0 || result.updated > 0 || result.deleted > 0)) {
        toast.show({
          title: 'Katalog aktualizován',
          message: `Přidáno: ${result.added}, upraveno: ${result.updated}, odstraněno: ${result.deleted}`,
          variant: 'info',
          durationMs: 3000,
        });
      }
    });
  }, [toast]);

  useFocusEffect(
    useCallback(() => {
      loadCatalog();
    }, [loadCatalog])
  );

  const handleRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await loadCatalog(true);
    } finally {
      setRefreshing(false);
    }
  }, [loadCatalog]);

  const handleSubmitSearch = useCallback(() => {
    setAppliedFilters((current) => ({ ...current, queryText: searchText }));
  }, [searchText]);

  /**
   * Hledání v katalogu běží na serveru, takže se potvrzuje klávesou. Vymazání
   * pole je ale výjimka — tam uživatel čeká, že se seznam uvolní hned.
   */
  const handleSearchChange = useCallback((value: string) => {
    setSearchText(value);
    if (!value.trim()) {
      setAppliedFilters((current) =>
        current.queryText ? { ...current, queryText: '' } : current
      );
    }
  }, []);

  const handleOpenFilters = useCallback(() => {
    setDraftResultCount(visibleItems.length);
    setFilterSheetVisible(true);
  }, [visibleItems.length]);

  /** Odhad počtu výsledků bez dotazu na server. */
  const handleDraftChange = useCallback(
    (draft: CatalogUiFilters) => {
      setDraftResultCount(countMatchingCatalogItems(items, draft, localCatalogIds));
    },
    [items, localCatalogIds]
  );

  const handleApplyFilters = useCallback(
    (draft: CatalogUiFilters) => {
      setAppliedFilters({ ...draft, queryText: searchText });
      setFilterSheetVisible(false);
    },
    [searchText]
  );

  const handleResetFilters = useCallback(() => {
    setSearchText('');
    setAppliedFilters(DEFAULT_CATALOG_FILTERS);
  }, []);

  const toggleArea = useCallback((areaKey: string) => {
    setCollapsedAreas((current) => ({ ...current, [areaKey]: !current[areaKey] }));
  }, []);

  const handleOpenRoute = useCallback(
    (bundle: PublicRouteBundle) => {
      // Detail cesty je jeden pro vlastní i katalogovou cestu. Záznam se
      // předává s sebou, aby se po otevření nečekalo na síť; obrazovka si
      // pak dohledá, jestli ji uživatel nemá i u sebe.
      navigation.navigate('RouteDetail', { catalogRouteId: bundle.id, bundle });
    },
    [navigation]
  );

  return (
    <View style={styles.container}>
      <FilterBar
        search={{
          value: searchText,
          placeholder: 'Hledat v katalogu...',
          onChange: handleSearchChange,
          onSubmit: handleSubmitSearch,
        }}
        activeCount={activeFilterCount}
        onOpenFilters={handleOpenFilters}
        chips={filterChips}
        onClearAll={handleResetFilters}
        statusText={backgroundRefreshing ? 'Aktualizuji katalog na pozadí...' : null}
      />

      {accountConfigured ? (
        <View style={styles.scopeRow}>
          <SegmentedControl
            options={[
              { value: 'all', label: 'Všechny oblasti' },
              { value: 'watchlist', label: 'Moje oblasti' },
            ]}
            value={effectiveCatalogScope}
            onChange={(value) => setCatalogScopeMode(value)}
          />
        </View>
      ) : null}

      {loading && items.length === 0 ? (
        <View style={styles.skeletonWrap}>
          <SkeletonCatalogList />
        </View>
      ) : (
        <SectionList
          sections={sections}
          keyExtractor={(item) => item.id}
          stickySectionHeadersEnabled={false}
          contentContainerStyle={sections.length === 0 ? styles.emptyContent : styles.listContent}
          renderSectionHeader={({ section }) => {
            const collapsed = collapsedAreas[section.areaKey] === true;
            return (
              <View>
                {section.isFirstOfArea ? (
                  <TouchableOpacity
                    style={styles.areaHeader}
                    onPress={() => toggleArea(section.areaKey)}
                    activeOpacity={0.7}
                  >
                    <View style={styles.areaHeaderCopy}>
                      <Text style={styles.areaTitle} numberOfLines={1}>
                        {section.areaLabel}
                      </Text>
                      <Text style={styles.areaMeta}>{section.areaTotalCount} cest</Text>
                    </View>
                    <Icon
                      name="chevron"
                      size={16}
                      color={colors.textMuted}
                      style={collapsed ? undefined : styles.chevronOpen}
                    />
                  </TouchableOpacity>
                ) : null}
                {!collapsed ? <Text style={styles.locationTitle}>{section.locationLabel}</Text> : null}
              </View>
            );
          }}
          renderItem={({ item }) => (
            <CatalogRouteRow
              bundle={item}
              downloaded={localCatalogIds.has(item.id)}
              onPress={() => handleOpenRoute(item)}
              styles={styles}
            />
          )}
          ListEmptyComponent={
            <EmptyState
              icon="catalog"
              title="Katalog je prázdný"
              description={
                activeFilterCount > 0
                  ? 'Žádná veřejná cesta neodpovídá filtrům. Zkuste je uvolnit.'
                  : 'Zatím tu nejsou žádné veřejné cesty. Zkuste načtení obnovit.'
              }
              actionTitle={activeFilterCount > 0 ? 'Resetovat filtry' : undefined}
              onAction={activeFilterCount > 0 ? handleResetFilters : undefined}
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
        />
      )}

      {accountConfigured ? (
        <TouchableOpacity
          style={styles.fab}
          onPress={() => navigation.navigate('CatalogAreas', { areas: availableAreas, watchedAreaIds })}
          accessibilityRole="button"
          accessibilityLabel="Sledované oblasti"
          activeOpacity={0.85}
        >
          <Icon name="eye" size={22} color={colors.textOnDark} />
        </TouchableOpacity>
      ) : null}

      <CatalogFilterSheet
        visible={filterSheetVisible}
        filter={appliedFilters}
        resultCount={draftResultCount}
        onDraftChange={handleDraftChange}
        onApply={handleApplyFilters}
        onClose={() => setFilterSheetVisible(false)}
      />
    </View>
  );
}

/**
 * Kompaktní řádek katalogu. Ukazuje jen to, podle čeho se cesta vybírá;
 * zbytek je v detailu.
 */
function CatalogRouteRow({
  bundle,
  downloaded,
  onPress,
  styles,
}: {
  bundle: PublicRouteBundle;
  downloaded: boolean;
  onPress: () => void;
  styles: ReturnType<typeof createStyles>;
}) {
  const retired = bundle.route.route_status === 'retired';
  const ratingMeta = formatCommunityRatingMeta(
    bundle.rating_summary.average_rating,
    bundle.rating_summary.rating_count
  );

  return (
    <TouchableOpacity style={styles.routeCard} onPress={onPress} activeOpacity={0.7}>
      <View style={styles.routeCardMain}>
        <Text style={styles.routeName} numberOfLines={1}>
          {bundle.route.name}
        </Text>
        <Text style={styles.routeMeta} numberOfLines={1}>
          {bundle.route.type} · {ratingMeta}
        </Text>
        <View style={styles.routeTagRow}>
          {!downloaded ? (
            <View style={[styles.tag, styles.tagFresh]}>
              <Text style={[styles.tagText, styles.tagTextFresh]}>Nové pro vás</Text>
            </View>
          ) : null}
          {retired ? (
            <View style={[styles.tag, styles.tagRetired]}>
              <Text style={[styles.tagText, styles.tagTextRetired]}>Retired</Text>
            </View>
          ) : null}
        </View>
      </View>
      <View style={styles.routeCardSide}>
        <View style={styles.gradeBadge}>
          <Text style={styles.gradeText}>{bundle.route.grade || '?'}</Text>
        </View>
      </View>
    </TouchableOpacity>
  );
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
    skeletonWrap: {
      paddingHorizontal: spacing.lg,
      paddingTop: spacing.lg,
    },
    listContent: {
      paddingHorizontal: spacing.lg,
      paddingTop: spacing.md,
      paddingBottom: spacing.xxl + 56,
    },
    emptyContent: {
      flexGrow: 1,
    },
    areaHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      marginTop: spacing.lg,
      marginBottom: spacing.sm,
    },
    areaHeaderCopy: {
      flex: 1,
    },
    areaTitle: {
      ...typography.cardTitle,
      color: colors.text,
    },
    areaMeta: {
      ...typography.caption,
      color: colors.textMuted,
      marginTop: 1,
    },
    chevronOpen: {
      transform: [{ rotate: '90deg' }],
    },
    locationTitle: {
      ...typography.overline,
      color: colors.textMuted,
      textTransform: 'uppercase',
      marginTop: spacing.sm,
      marginBottom: spacing.sm,
    },
    routeCard: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      backgroundColor: colors.surface,
      borderRadius: radius.control,
      borderWidth: 1,
      borderColor: colors.border,
      padding: spacing.md,
      marginBottom: spacing.sm,
    },
    routeCardMain: {
      flex: 1,
    },
    routeCardSide: {
      alignItems: 'flex-end',
    },
    routeName: {
      ...typography.rowTitle,
      color: colors.text,
    },
    routeMeta: {
      ...typography.caption,
      color: colors.textMuted,
      marginTop: 2,
      textTransform: 'capitalize',
    },
    routeTagRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: spacing.xs,
      marginTop: spacing.sm,
    },
    tag: {
      paddingHorizontal: spacing.sm,
      paddingVertical: 2,
      borderRadius: radius.pill,
      borderWidth: 1,
    },
    tagFresh: {
      backgroundColor: colors.primarySoft,
      borderColor: colors.primarySoft,
    },
    tagRetired: {
      backgroundColor: colors.surfaceMuted,
      borderColor: colors.border,
    },
    tagText: {
      fontSize: 11,
      fontWeight: '700',
    },
    tagTextFresh: {
      color: colors.primary,
    },
    tagTextRetired: {
      color: colors.textMuted,
    },
    gradeBadge: {
      minWidth: 44,
      alignItems: 'center',
      backgroundColor: colors.primary,
      paddingHorizontal: spacing.sm,
      paddingVertical: spacing.xs + 2,
      borderRadius: radius.control,
    },
    gradeText: {
      ...typography.caption,
      fontWeight: '800',
      color: colors.textOnDark,
    },
    fab: {
      position: 'absolute',
      bottom: spacing.xl,
      right: spacing.xl,
      width: 52,
      height: 52,
      borderRadius: 26,
      backgroundColor: colors.primary,
      alignItems: 'center',
      justifyContent: 'center',
      shadowColor: colors.primary,
      shadowOffset: { width: 0, height: 3 },
      shadowOpacity: 0.3,
      shadowRadius: 8,
      elevation: 6,
    },
  });
}
