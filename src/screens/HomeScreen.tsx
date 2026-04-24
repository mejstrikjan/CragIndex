import React, { useState, useCallback, useMemo } from 'react';
import { Alert, View, Text, SectionList, TextInput, StyleSheet, TouchableOpacity, ScrollView, RefreshControl } from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { ClimbingRoute, FilterState, SortState } from '../types';
import { getFilteredRoutes, updateRoute } from '../database/routeRepository';
import { getAllAreas } from '../database/areaRepository';
import { RouteCard } from '../components/RouteCard';
import { FilterSortBar } from '../components/FilterSortBar';
import { EmptyState } from '../components/EmptyState';
import type { RootStackParamList } from '../navigation/AppNavigator';
import { AppColors, useAppTheme, useThemedStyles } from '../theme';
import { formatStoredDate } from '../utils/date';

const DEFAULT_FILTER: FilterState = {
  types: [],
  gradeMin: '',
  gradeMax: '',
  gradeSystem: 'French',
  minRating: 0,
  statuses: [],
  favoritesOnly: false,
};

const DEFAULT_SORT: SortState = {
  field: 'updated_at',
  direction: 'desc',
};

type RouteSection = {
  title: string;
  areaId: string | null;
  totalCount: number;
  data: ClimbingRoute[];
};

export function HomeScreen() {
  const { colors } = useAppTheme();
  const styles = useThemedStyles(createStyles);
  const [routes, setRoutes] = useState<ClimbingRoute[]>([]);
  const [areaNames, setAreaNames] = useState<Record<string, string>>({});
  const [expandedSections, setExpandedSections] = useState<Record<string, boolean>>({});
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<FilterState>(DEFAULT_FILTER);
  const [sort, setSort] = useState<SortState>(DEFAULT_SORT);
  const [refreshing, setRefreshing] = useState(false);
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();

  const loadRoutes = useCallback(async () => {
    const [data, areas] = await Promise.all([getFilteredRoutes(search, filter, sort), getAllAreas()]);
    setAreaNames(
      Object.fromEntries(areas.map((area) => [area.id, area.name]))
    );
    setRoutes(data);
    setExpandedSections((current) => {
      const next = { ...current };
      const seen = new Set<string>();
      data.forEach((route) => {
        const sectionKey = route.area_id ?? 'unassigned';
        if (!seen.has(sectionKey)) {
          seen.add(sectionKey);
          if (next[sectionKey] === undefined) {
            next[sectionKey] = true;
          }
        }
      });
      return next;
    });
  }, [search, filter, sort]);

  const toggleSection = useCallback((sectionKey: string) => {
    setExpandedSections((current) => ({ ...current, [sectionKey]: !(current[sectionKey] ?? true) }));
  }, []);

  const recentRoutes = useMemo(
    () =>
      [...routes]
        .filter((route) => route.last_ascent_date)
        .sort((left, right) => (right.last_ascent_date ?? '').localeCompare(left.last_ascent_date ?? ''))
        .slice(0, 8),
    [routes]
  );

  const sectionSource = useMemo(
    () => buildSections(routes, areaNames, expandedSections),
    [routes, areaNames, expandedSections]
  );

  const handleToggleFavorite = useCallback(async (route: ClimbingRoute) => {
    try {
      await updateRoute(route.id, { favorite: !route.favorite });
      await loadRoutes();
    } catch (error) {
      Alert.alert('Chyba', `Nepodařilo se uložit oblíbenou cestu: ${error}`);
    }
  }, [loadRoutes]);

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

  return (
    <View style={styles.container}>
      <View style={styles.searchContainer}>
        <TextInput
          style={styles.searchInput}
          placeholder="Hledat cesty, oblasti a místa..."
          placeholderTextColor={colors.textMuted}
          value={search}
          onChangeText={setSearch}
          onSubmitEditing={loadRoutes}
          returnKeyType="search"
        />
      </View>
      <FilterSortBar
        filter={filter}
        sort={sort}
        onFilterChange={(f) => setFilter(f)}
        onSortChange={(s) => setSort(s)}
      />
      <SectionList
        sections={sectionSource}
        keyExtractor={(item) => item.id}
        renderSectionHeader={({ section }) => {
          const sectionKey = section.areaId ?? 'unassigned';
          const expanded = expandedSections[sectionKey] ?? true;
          return (
            <TouchableOpacity style={styles.sectionHeader} onPress={() => toggleSection(sectionKey)}>
              <View>
                <Text style={styles.sectionTitle}>
                  {expanded ? '▾' : '▸'} {section.title}
                </Text>
                <Text style={styles.sectionMeta}>{section.totalCount} cest</Text>
              </View>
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
              <View style={styles.recentHeader}>
                <Text style={styles.recentTitle}>Naposledy lezené</Text>
                <Text style={styles.recentMeta}>{recentRoutes.length} rychlých návratů</Text>
              </View>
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
                  >
                    <View style={styles.recentCardHeader}>
                      <Text style={styles.recentCardName} numberOfLines={1}>
                        {route.favorite ? '★ ' : ''}
                        {route.name}
                      </Text>
                      <Text style={styles.recentCardGrade}>{route.grade || '?'}</Text>
                    </View>
                    <Text style={styles.recentCardArea} numberOfLines={1}>
                      {route.area_id ? areaNames[route.area_id] ?? 'Neznámá oblast' : 'Bez oblasti'}
                    </Text>
                    <Text style={styles.recentCardDate}>
                      Naposledy {route.last_ascent_date ? formatStoredDate(route.last_ascent_date) : 'nedávno'}
                    </Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>
            </View>
          ) : null
        }
        ListEmptyComponent={
          <EmptyState
            icon="🧗"
            title="Žádné cesty"
            description="Přidejte svou první cestu a začněte zaznamenávat výstupy"
            actionTitle="Přidat cestu"
            onAction={() => navigation.navigate('AddRoute')}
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
        stickySectionHeadersEnabled={false}
        contentContainerStyle={routes.length === 0 ? styles.emptyList : styles.list}
      />
      <TouchableOpacity
        style={styles.fab}
        onPress={() => navigation.navigate('AddRoute')}
      >
        <Text style={styles.fabText}>+</Text>
      </TouchableOpacity>
    </View>
  );
}

function createStyles(colors: AppColors) {
  return StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  searchContainer: { padding: 16, paddingBottom: 8 },
  searchInput: {
    backgroundColor: colors.surface, borderRadius: 16, paddingHorizontal: 18,
    paddingVertical: 14, fontSize: 16, shadowColor: colors.cardShadow,
    shadowOffset: { width: 0, height: 3 }, shadowOpacity: 0.12,
    shadowRadius: 8, elevation: 3,
    borderWidth: 1, borderColor: colors.border, color: colors.text,
  },
  list: { paddingBottom: 80 },
  recentPanel: {
    marginHorizontal: 16,
    marginTop: 8,
    marginBottom: 8,
    padding: 16,
    borderRadius: 20,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    shadowColor: colors.cardShadow,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.1,
    shadowRadius: 12,
    elevation: 3,
  },
  recentHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'baseline',
    marginBottom: 10,
  },
  recentTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: colors.text,
  },
  recentMeta: {
    fontSize: 12,
    color: colors.textMuted,
  },
  recentList: {
    gap: 10,
    paddingRight: 4,
  },
  recentCard: {
    width: 220,
    padding: 14,
    borderRadius: 16,
    backgroundColor: colors.surfaceMuted,
    borderWidth: 1,
    borderColor: colors.border,
    shadowColor: colors.cardShadow,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.08,
    shadowRadius: 6,
    elevation: 2,
  },
  recentCardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
  },
  recentCardName: {
    flex: 1,
    fontSize: 15,
    fontWeight: '700',
    color: colors.text,
  },
  recentCardGrade: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.primaryDark,
  },
  recentCardArea: {
    marginTop: 6,
    fontSize: 12,
    color: colors.textMuted,
  },
  recentCardDate: {
    marginTop: 10,
    fontSize: 12,
    fontWeight: '600',
    color: colors.primaryDark,
  },
  sectionHeader: {
    marginHorizontal: 16,
    marginTop: 10,
    marginBottom: 4,
    paddingHorizontal: 16,
    paddingVertical: 14,
    backgroundColor: colors.surfaceMuted,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    shadowColor: colors.cardShadow,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.06,
    shadowRadius: 4,
    elevation: 1,
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: colors.text,
  },
  sectionMeta: {
    fontSize: 12,
    color: colors.textMuted,
    marginTop: 2,
  },
  emptyList: { flexGrow: 1 },
  empty: { flex: 1, justifyContent: 'center', alignItems: 'center', paddingTop: 100 },
  emptyIcon: { fontSize: 48, marginBottom: 12 },
  emptyText: { fontSize: 18, fontWeight: '600', color: colors.textMuted },
  emptySubtext: { fontSize: 14, color: colors.textMuted, marginTop: 4 },
  fab: {
    position: 'absolute', bottom: 24, right: 24,
    width: 60, height: 60, borderRadius: 30,
    backgroundColor: colors.primary, justifyContent: 'center',
    alignItems: 'center', elevation: 8,
    shadowColor: colors.primary, shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.35, shadowRadius: 8,
  },
  fabText: { color: colors.textOnDark, fontSize: 32, fontWeight: '300', marginTop: -2 },
  });
}

function buildSections(
  routes: ClimbingRoute[],
  areaNames: Record<string, string>,
  expandedSections: Record<string, boolean>
): RouteSection[] {
  const sections = new Map<string, RouteSection>();

  routes.forEach((route) => {
    const sectionKey = route.area_id ?? 'unassigned';
    const title =
      route.area_id
        ? areaNames[route.area_id] ?? 'Neznámá oblast'
        : 'Bez oblasti';

    if (!sections.has(sectionKey)) {
      sections.set(sectionKey, {
        title,
        areaId: route.area_id,
        totalCount: 0,
        data: [],
      });
    }

    const section = sections.get(sectionKey)!;
    section.totalCount += 1;

    if (expandedSections[sectionKey] ?? true) {
      section.data.push(route);
    }
  });

  return Array.from(sections.values());
}
