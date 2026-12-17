import { areaIconThumbUri } from '../utils/areaIcon';
import React, { useCallback, useMemo, useState } from 'react';
import {
  RefreshControl,
  SectionList,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { useFocusOrMountEffect } from '../navigation/useFocusOrMountEffect';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { ClimbingRoute } from '../types';
import { getAreaOverviewList, type AreaOverviewEntry } from '../database/areaRepository';
import { searchRoutes } from '../database/routeRepository';
import {
  describeNearestArea,
  findNearestAreas,
  type NearestArea,
} from '../services/nearestAreaService';
import { useAreaMode } from '../context/AreaModeContext';
import { ListGroup, ListRow } from '../components/ListRow';
import { EmptyState } from '../components/EmptyState';
import { Icon } from '../components/Icon';
import type { RootStackParamList } from '../navigation/AppNavigator';
import { AppColors, useAppTheme, useThemedStyles } from '../theme';
import { elevation, radius, spacing, typography } from '../theme/tokens';
import { formatRouteCount } from '../utils/plural';

interface AreaRow {
  area: AreaOverviewEntry;
  /** Popisek vzdálenosti, když oblast přišla z nabídky nejbližších. */
  distanceLabel: string | null;
}

/**
 * Jedna položka seznamu. Sjednocený typ, protože seznam míchá oblasti
 * s nalezenými cestami - SectionList má jeden typ položky pro všechny sekce.
 */
type AreaListItem =
  | { kind: 'area'; row: AreaRow }
  | { kind: 'route'; route: ClimbingRoute };

interface AreaListSection {
  key: string;
  title: string;
  data: AreaListItem[];
}

/**
 * Domovská obrazovka: oblasti, ne cesty.
 *
 * Tohle je jádro přestavby navigace. Dřív aplikace startovala seznamem všech
 * cest napříč republikou a oblast byla jen hlavička sekce - lezec pod skalou
 * tedy začínal tím, že odfiltrovával svět. Teď začíná tím, kde je: nejbližší
 * oblasti nahoře, klepnutí přepne aplikaci do režimu té oblasti.
 *
 * Hledání zůstává jediná zkratka na konkrétní cestu napříč oblastmi - bez něj
 * by se po zrušení globálního seznamu cest nedaly najít vůbec.
 */
export function AreasScreen() {
  const { colors } = useAppTheme();
  const styles = useThemedStyles(createStyles);
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { enterArea } = useAreaMode();

  const [areas, setAreas] = useState<AreaOverviewEntry[]>([]);
  const [nearest, setNearest] = useState<NearestArea[]>([]);
  const [locating, setLocating] = useState(false);
  const [locationHint, setLocationHint] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [matchingRoutes, setMatchingRoutes] = useState<ClimbingRoute[]>([]);
  const [refreshing, setRefreshing] = useState(false);

  const loadAreas = useCallback(async () => {
    const entries = await getAreaOverviewList();
    setAreas(entries);
  }, []);

  /**
   * Nejbližší oblasti podle GPS.
   *
   * Spouští se výhradně z klepnutí uživatele. Poloha se nečte při startu
   * aplikace ani při příchodu na obrazovku: systémový dotaz na polohu hned po
   * spuštění je obtěžující a čtení GPS na pozadí stojí baterii, která je pod
   * skalami to poslední, co lze obětovat.
   */
  const locate = useCallback(async () => {
    setLocating(true);
    try {
      const result = await findNearestAreas(5);
      setNearest(result.items);
      // I úspěch si zaslouží větu. Bez ní to vypadá, že se nic nestalo -
      // uživatel klepne, chvíli to hledá a pak zůstane obrazovka beze změny.
      if (result.status === 'ok') {
        setLocationHint(
          result.items.length > 0
            ? `Nalezeno ${result.items.length} oblastí v okolí`
            : 'V okolí nic není. Vyberte oblast ze seznamu.'
        );
      } else {
        setLocationHint(result.message);
      }
    } finally {
      setLocating(false);
    }
  }, []);

  const loadRouteMatches = useCallback(async (query: string) => {
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setMatchingRoutes([]);
      return;
    }
    try {
      setMatchingRoutes(await searchRoutes(trimmed));
    } catch {
      setMatchingRoutes([]);
    }
  }, []);

  useFocusOrMountEffect(
    useCallback(() => {
      void loadAreas();
    }, [loadAreas])
  );

  const handleRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await loadAreas();
    } finally {
      setRefreshing(false);
    }
  }, [loadAreas]);

  const handleSearchChange = useCallback(
    (value: string) => {
      setSearch(value);
      void loadRouteMatches(value);
    },
    [loadRouteMatches]
  );

  const handleOpenArea = useCallback(
    async (entry: AreaOverviewEntry) => {
      await enterArea({ id: entry.area.id, name: entry.area.name });
    },
    [enterArea]
  );

  const sections = useMemo<AreaListSection[]>(() => {
    const query = search.trim().toLowerCase();
    const byId = new Map(areas.map((entry) => [entry.area.id, entry]));

    const matchesQuery = (entry: AreaOverviewEntry) =>
      !query || entry.area.name.toLowerCase().includes(query);

    const nearestRows: AreaRow[] = [];
    nearest.forEach((item) => {
      const entry = byId.get(item.area.id);
      if (entry && matchesQuery(entry)) {
        nearestRows.push({ area: entry, distanceLabel: describeNearestArea(item) });
      }
    });

    const nearestIds = new Set(nearestRows.map((row) => row.area.area.id));
    const allRows: AreaRow[] = areas
      .filter(matchesQuery)
      // Nejbližší oblasti se nedublují - jsou už ve své sekci nahoře.
      .filter((entry) => !nearestIds.has(entry.area.id))
      .map((entry) => ({ area: entry, distanceLabel: null }));

    const result: AreaListSection[] = [];
    if (nearestRows.length > 0) {
      result.push({
        key: 'nearest',
        title: 'Nejblíž',
        data: nearestRows.map((row) => ({ kind: 'area' as const, row })),
      });
    }
    if (allRows.length > 0) {
      result.push({
        key: 'all',
        title: nearestRows.length > 0 ? 'Ostatní oblasti' : 'Oblasti',
        data: allRows.map((row) => ({ kind: 'area' as const, row })),
      });
    }
    if (matchingRoutes.length > 0) {
      result.push({
        key: 'routes',
        title: 'Nalezené cesty',
        data: matchingRoutes.map((route) => ({ kind: 'route' as const, route })),
      });
    }
    return result;
  }, [areas, matchingRoutes, nearest, search]);

  return (
    <View style={styles.container}>
      <View style={styles.searchBar}>
        <View style={styles.searchField}>
          <Icon name="search" size={18} color={colors.textMuted} />
          <TextInput
            style={styles.searchInput}
            placeholder="Hledat oblast nebo cestu..."
            placeholderTextColor={colors.textMuted}
            value={search}
            onChangeText={handleSearchChange}
            returnKeyType="search"
          />
          {search ? (
            <TouchableOpacity
              onPress={() => handleSearchChange('')}
              hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
              activeOpacity={0.6}
              accessibilityRole="button"
              accessibilityLabel="Smazat hledaný text"
            >
              <Icon name="close" size={14} color={colors.textMuted} />
            </TouchableOpacity>
          ) : null}
        </View>
      </View>

      <SectionList
        sections={sections}
        keyExtractor={(item, index) =>
          item.kind === 'area' ? `area-${item.row.area.area.id}` : `route-${item.route.id}-${index}`
        }
        stickySectionHeadersEnabled={false}
        renderSectionHeader={({ section }) => (
          <Text style={styles.sectionTitle}>{section.title.toUpperCase()}</Text>
        )}
        renderItem={({ item }) => {
          if (item.kind === 'route') {
            return (
              <View style={styles.rowWrap}>
                <ListGroup>
                  <ListRow
                    icon="routes"
                    title={item.route.name}
                    subtitle={item.route.grade || undefined}
                    onPress={() => navigation.navigate('RouteDetail', { routeId: item.route.id })}
                  />
                </ListGroup>
              </View>
            );
          }

          return (
            <View style={styles.rowWrap}>
              <ListGroup>
                <ListRow
                  icon="pin"
                  imageUri={areaIconThumbUri(item.row.area.area.preview_uri)}
                  title={item.row.area.area.name}
                  subtitle={buildAreaSubtitle(item.row)}
                  onPress={() => void handleOpenArea(item.row.area)}
                />
              </ListGroup>
            </View>
          );
        }}
        ListHeaderComponent={
          <View style={styles.rowWrap}>
            <ListGroup>
              <ListRow
                icon="target"
                title={locating ? 'Hledám polohu...' : 'Jsem tady'}
                subtitle={
                  locationHint ??
                  (nearest.length > 0
                    ? 'Hledat nejbližší oblasti znovu'
                    : 'Najde nejbližší oblasti podle polohy')
                }
                onPress={locating ? undefined : () => void locate()}
                hideChevron
              />
              <ListRow
                icon="catalog"
                title="Veřejný katalog"
                subtitle="Oblasti a cesty, které ještě nemáte u sebe"
                onPress={() => navigation.navigate('RouteCatalog')}
              />
            </ListGroup>
          </View>
        }
        ListEmptyComponent={
          <EmptyState
            icon="pin"
            title={search ? 'Nic nenalezeno' : 'Žádné oblasti'}
            description={
              search
                ? 'Žádná oblast ani cesta neodpovídá hledání.'
                : 'Založte oblast, ve které lezete, a pak v ní cesty.'
            }
            actionTitle={search ? 'Zrušit hledání' : 'Nová oblast'}
            onAction={
              search ? () => handleSearchChange('') : () => navigation.navigate('AddArea')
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
        contentContainerStyle={sections.length === 0 ? styles.emptyList : styles.list}
      />

      <TouchableOpacity
        style={styles.fab}
        onPress={() => navigation.navigate('AddArea')}
        activeOpacity={0.85}
        accessibilityRole="button"
        accessibilityLabel="Nová oblast"
      >
        <Icon name="plus" size={24} color={colors.textOnDark} />
      </TouchableOpacity>
    </View>
  );
}

/** Popisek oblasti: vzdálenost, počet cest a kolik z nich je vylezeno. */
function buildAreaSubtitle(row: AreaRow): string {
  const parts: string[] = [];
  if (row.distanceLabel) {
    parts.push(row.distanceLabel);
  }

  const { routeCount, climbedCount } = row.area;
  if (routeCount === 0) {
    parts.push('Zatím bez cest');
  } else {
    parts.push(`${formatRouteCount(routeCount)} · ${climbedCount} vylezeno`);
  }

  return parts.join(' · ');
}

function createStyles(colors: AppColors) {
  return StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: colors.background,
    },
    searchBar: {
      paddingHorizontal: spacing.lg,
      paddingTop: spacing.md,
      paddingBottom: spacing.md,
      borderBottomWidth: 1,
      borderBottomColor: colors.border,
      backgroundColor: colors.background,
    },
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
    list: {
      paddingBottom: spacing.xxl + 56,
    },
    emptyList: {
      flexGrow: 1,
    },
    sectionTitle: {
      ...typography.overline,
      color: colors.textMuted,
      marginHorizontal: spacing.lg,
      marginTop: spacing.lg,
      marginBottom: spacing.sm,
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
