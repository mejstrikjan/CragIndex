import { areaIconThumbUri } from '../utils/areaIcon';
import React, { useState, useCallback, useMemo } from 'react';
import {
  Alert,
  FlatList,
  LayoutChangeEvent,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Area, ClimbingRoute, ROUTE_TYPE_OPTIONS, RouteType } from '../types';
import { getAllRoutes } from '../database/routeRepository';
import { getAllAreas, updateArea } from '../database/areaRepository';
import { useAreaMode } from '../context/AreaModeContext';
import { AreaChip } from '../components/AreaChip';
import { MapyWebView } from '../components/MapyWebView';
import { BottomSheet } from '../components/BottomSheet';
import { Chip } from '../components/Chip';
import type { FilterBarChip } from '../components/FilterBar';
import { Icon } from '../components/Icon';
import type { RootStackParamList } from '../navigation/AppNavigator';
import { AppColors, useAppTheme, useThemedStyles } from '../theme';
import { elevation, radius, spacing, typography } from '../theme/tokens';
import { formatAreaCount, formatAreaCountAccusative, formatRouteCount } from '../utils/plural';

type Region = {
  latitude: number;
  longitude: number;
  latitudeDelta: number;
  longitudeDelta: number;
};

const DEFAULT_REGION: Region = {
  latitude: 49.8175,
  longitude: 15.473,
  latitudeDelta: 2.7,
  longitudeDelta: 2.7,
};

/**
 * Mapa oblastí.
 *
 * Rework: mapa byla dřív 300px vysoké okno uvnitř scrollu, pod kterým ještě
 * následoval panel s bezpečnostní poznámkou ke API klíči a "rychlý přehled".
 * Teď je mapa celá obrazovka a ovládání se nad ní vznáší — filtry v bottom
 * sheetu, oblasti jako plovoucí pás u spodní hrany.
 */
export function MapScreen() {
  const { colors } = useAppTheme();
  const styles = useThemedStyles(createStyles);
  const insets = useSafeAreaInsets();
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { enterArea, session } = useAreaMode();

  /**
   * Klepnutí na oblast na mapě otevře její rozcestník, ne editační formulář.
   *
   * Dřív vedl marker i štítek rovnou na „Upravit oblast", takže jediná věc,
   * kterou šlo s oblastí na mapě udělat, bylo přejmenovat ji. Úpravy jsou
   * teď o úroveň hlouběji v rozcestníku, kde je čeká ten, kdo je hledá.
   *
   * Na rozcestník se musí přejít výslovně. Mapa je i v sadě záložek režimu
   * oblasti, takže přestavba lišty po vstupu do oblasti nechala uživatele
   * stát na mapě a nebylo poznat, že se přepnul do jiné oblasti.
   */
  const handleOpenArea = useCallback(
    async (area: { id: string; name: string }) => {
      await enterArea({ id: area.id, name: area.name });
      navigation.navigate('MainTabs', { screen: 'AreaHub' });
    },
    [enterArea, navigation]
  );

  const [routes, setRoutes] = useState<ClimbingRoute[]>([]);
  const [areas, setAreas] = useState<Area[]>([]);
  const [selectedTypes, setSelectedTypes] = useState<RouteType[]>([]);
  const [onlyWithPreview, setOnlyWithPreview] = useState(false);
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [filterSheetVisible, setFilterSheetVisible] = useState(false);
  const [areaStripVisible, setAreaStripVisible] = useState(true);
  // MapyWebView chce výšku číslem, takže si plochu změříme.
  const [mapHeight, setMapHeight] = useState(0);

  useFocusEffect(
    useCallback(() => {
      Promise.all([getAllRoutes(), getAllAreas()]).then(([loadedRoutes, loadedAreas]) => {
        setRoutes(loadedRoutes);
        setAreas(loadedAreas);
      });
    }, [])
  );

  const routesByAreaId = useMemo(() => {
    const countMap = new Map<string, number>();
    routes.forEach((route) => {
      if (route.area_id) {
        countMap.set(route.area_id, (countMap.get(route.area_id) ?? 0) + 1);
      }
    });
    return countMap;
  }, [routes]);

  const filteredAreas = useMemo(() => {
    return areas.filter((area) => {
      if (onlyWithPreview && !area.preview_uri) {
        return false;
      }
      if (favoritesOnly && !area.favorite) {
        return false;
      }
      if (selectedTypes.length === 0) {
        return true;
      }
      return selectedTypes.includes(area.type);
    });
  }, [areas, favoritesOnly, onlyWithPreview, selectedTypes]);

  const areasWithLocation = useMemo(
    () => filteredAreas.filter((area) => area.latitude !== null && area.longitude !== null),
    [filteredAreas]
  );

  const mapRegion = useMemo<Region>(() => {
    if (areasWithLocation.length === 0) {
      return DEFAULT_REGION;
    }

    return {
      latitude: areasWithLocation[0].latitude ?? DEFAULT_REGION.latitude,
      longitude: areasWithLocation[0].longitude ?? DEFAULT_REGION.longitude,
      latitudeDelta: 1.2,
      longitudeDelta: 1.2,
    };
  }, [areasWithLocation]);

  const areaMarkers = useMemo(
    () =>
      areasWithLocation.map((area) => ({
        id: area.id,
        title: area.name,
        latitude: area.latitude!,
        longitude: area.longitude!,
        subtitle: formatRouteCount(routesByAreaId.get(area.id) ?? 0),
        actionLabel: 'Otevřít detail oblasti',
        previewUri: areaIconThumbUri(area.preview_uri),
        iconName: ROUTE_TYPE_OPTIONS.find((option) => option.value === area.type)?.icon ?? 'boulder',
      })),
    [areasWithLocation, routesByAreaId]
  );

  const activeFilterCount =
    selectedTypes.length + (onlyWithPreview ? 1 : 0) + (favoritesOnly ? 1 : 0);

  const filterChips = useMemo<FilterBarChip[]>(() => {
    const chips: FilterBarChip[] = selectedTypes.map((type) => ({
      key: `type-${type}`,
      label: ROUTE_TYPE_OPTIONS.find((option) => option.value === type)?.label ?? type,
      onRemove: () => setSelectedTypes((current) => current.filter((item) => item !== type)),
    }));

    if (onlyWithPreview) {
      chips.push({
        key: 'preview',
        label: 'S ikonou',
        onRemove: () => setOnlyWithPreview(false),
      });
    }
    if (favoritesOnly) {
      chips.push({
        key: 'favorites',
        label: 'Oblíbené',
        onRemove: () => setFavoritesOnly(false),
      });
    }

    return chips;
  }, [favoritesOnly, onlyWithPreview, selectedTypes]);

  const handleToggleFavorite = useCallback(async (area: Area) => {
    try {
      await updateArea(area.id, { favorite: !area.favorite });
      const nextAreas = await getAllAreas();
      setAreas(nextAreas);
    } catch (error) {
      Alert.alert('Oblast', `Nepodařilo se uložit oblíbenou oblast: ${error}`);
    }
  }, []);

  const handleMapLayout = useCallback((event: LayoutChangeEvent) => {
    setMapHeight(event.nativeEvent.layout.height);
  }, []);

  const handleResetFilters = useCallback(() => {
    setSelectedTypes([]);
    setOnlyWithPreview(false);
    setFavoritesOnly(false);
  }, []);

  return (
    <View style={styles.container}>
      <View style={styles.mapLayer} onLayout={handleMapLayout}>
        {mapHeight > 0 ? (
          <MapyWebView
            mode="browse"
            height={mapHeight}
            centerLatitude={mapRegion.latitude}
            centerLongitude={mapRegion.longitude}
            zoom={areasWithLocation.length === 0 ? 7 : 10}
            markers={areaMarkers}
            emptyStateTitle="Chybí Mapy.com API klíč"
            emptyStateText="Uložte klíč do .env.local jako EXPO_PUBLIC_MAPY_API_KEY. Klíč nedávejte do repozitáře a v Mapy.com ho omezte na User-Agent a jen na potřebné služby."
            onMarkerPress={(areaId) => {
              const area = areas.find((item) => item.id === areaId);
              if (area) {
                void handleOpenArea(area);
              }
            }}
            onMapError={(message) => Alert.alert('Mapa oblastí', message)}
          />
        ) : null}
      </View>

      <View
        style={[
          styles.topBar,
          // Mapa je pod stavovým řádkem schválně, ale když nad ní stojí pás
          // session, horní zóna už je vybraná a přičíst ji znovu by kartu
          // odsunulo doprostřed obrazovky.
          { paddingTop: (session ? 0 : insets.top) + spacing.sm },
        ]}
      >
        <View style={styles.topBarCard}>
          <View style={styles.topBarCopy}>
            <Text style={styles.topBarTitle}>Lezecké oblasti</Text>
            <Text style={styles.topBarMeta} numberOfLines={1}>
              {formatAreaCount(filteredAreas.length)} · {areasWithLocation.length} s polohou
            </Text>
          </View>
          <TouchableOpacity
            style={[styles.iconButton, activeFilterCount > 0 && styles.iconButtonActive]}
            onPress={() => setFilterSheetVisible(true)}
            activeOpacity={0.8}
            accessibilityRole="button"
            accessibilityLabel={
              activeFilterCount > 0 ? `Filtry oblastí, aktivních: ${activeFilterCount}` : 'Filtry oblastí'
            }
          >
            <Icon
              name="filter"
              size={18}
              color={activeFilterCount > 0 ? colors.textOnDark : colors.text}
            />
            {activeFilterCount > 0 ? (
              <Text style={styles.iconButtonCount}>{activeFilterCount}</Text>
            ) : null}
          </TouchableOpacity>
        </View>

        {/* Aktivní filtry se vznášejí nad mapou, aby šly zrušit bez
            otevírání panelu. */}
        {filterChips.length > 0 ? (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.chipRow}
          >
            {filterChips.map((chip) => (
              <Chip key={chip.key} label={chip.label} active onRemove={chip.onRemove} />
            ))}
            {filterChips.length > 1 ? (
              <TouchableOpacity
                style={styles.clearAll}
                onPress={handleResetFilters}
                activeOpacity={0.7}
              >
                <Text style={styles.clearAllText}>Zrušit vše</Text>
              </TouchableOpacity>
            ) : null}
          </ScrollView>
        ) : null}
      </View>

      {areasWithLocation.length === 0 ? (
        <View style={styles.mapNotice} pointerEvents="none">
          <Text style={styles.mapNoticeTitle}>Mapa je zatím prázdná</Text>
          <Text style={styles.mapNoticeText}>
            Otevřete oblast a klepnutím do mapy jí nastavte souřadnice.
          </Text>
        </View>
      ) : null}

      <View style={[styles.bottomBar, { paddingBottom: spacing.lg }]}>
        {areaStripVisible && filteredAreas.length > 0 ? (
          <FlatList
            horizontal
            data={filteredAreas}
            keyExtractor={(item) => item.id}
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.areaList}
            renderItem={({ item }) => (
              <AreaChip
                area={item}
                routeCount={routesByAreaId.get(item.id) ?? 0}
                onPress={() => void handleOpenArea(item)}
                onToggleFavorite={() => handleToggleFavorite(item)}
              />
            )}
          />
        ) : null}

        <View style={styles.bottomActions}>
          <TouchableOpacity
            style={styles.ghostButton}
            onPress={() => setAreaStripVisible((current) => !current)}
            activeOpacity={0.8}
          >
            <Text style={styles.ghostButtonText}>
              {areaStripVisible ? 'Skrýt oblasti' : `Zobrazit oblasti (${filteredAreas.length})`}
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.addButton}
            onPress={() => navigation.navigate('AddArea')}
            activeOpacity={0.85}
          >
            <Icon name="plus" size={18} color={colors.textOnDark} />
            <Text style={styles.addButtonText}>Oblast</Text>
          </TouchableOpacity>
        </View>
      </View>

      <BottomSheet
        visible={filterSheetVisible}
        title="Filtry oblastí"
        onClose={() => setFilterSheetVisible(false)}
        footer={
          <>
            <TouchableOpacity
              style={styles.sheetSecondary}
              onPress={handleResetFilters}
              activeOpacity={0.8}
            >
              <Text style={styles.sheetSecondaryText}>Resetovat</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.sheetPrimary}
              onPress={() => setFilterSheetVisible(false)}
              activeOpacity={0.8}
            >
              <Text style={styles.sheetPrimaryText}>
                {filteredAreas.length === 0
                  ? 'Žádná oblast neodpovídá'
                  : `Zobrazit ${formatAreaCountAccusative(filteredAreas.length)}`}
              </Text>
            </TouchableOpacity>
          </>
        }
      >
        <View>
          <Text style={styles.groupLabel}>Typ oblasti</Text>
          <View style={styles.typeGrid}>
            {ROUTE_TYPE_OPTIONS.map((option) => {
              const type = option.value as RouteType;
              const active = selectedTypes.includes(type);
              return (
                <TouchableOpacity
                  key={type}
                  style={[styles.typeCard, active && styles.typeCardActive]}
                  onPress={() =>
                    setSelectedTypes((current) =>
                      current.includes(type)
                        ? current.filter((item) => item !== type)
                        : [...current, type]
                    )
                  }
                  activeOpacity={0.8}
                >
                  <Icon
                    name={option.icon}
                    size={22}
                    color={active ? colors.textOnDark : colors.primary}
                  />
                  <Text style={[styles.typeCardLabel, active && styles.typeCardLabelActive]}>
                    {option.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </View>

        <View style={styles.switchGroup}>
          <View style={styles.switchRow}>
            <Text style={styles.switchLabel}>Jen oblasti s ikonou</Text>
            <Switch
              value={onlyWithPreview}
              onValueChange={setOnlyWithPreview}
              trackColor={{ false: colors.border, true: colors.primary }}
              thumbColor={colors.surface}
            />
          </View>
          <View style={styles.switchRow}>
            <Text style={styles.switchLabel}>Jen oblíbené oblasti</Text>
            <Switch
              value={favoritesOnly}
              onValueChange={setFavoritesOnly}
              trackColor={{ false: colors.border, true: colors.primary }}
              thumbColor={colors.surface}
            />
          </View>
        </View>
      </BottomSheet>
    </View>
  );
}

function createStyles(colors: AppColors) {
  return StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: colors.background,
    },
    mapLayer: {
      ...StyleSheet.absoluteFillObject,
    },
    topBar: {
      paddingHorizontal: spacing.lg,
    },
    topBarCard: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      backgroundColor: colors.surface,
      borderRadius: radius.card,
      borderWidth: 1,
      borderColor: colors.border,
      paddingVertical: spacing.md,
      paddingHorizontal: spacing.lg,
      ...elevation(colors.cardShadow, 'floating'),
    },
    topBarCopy: {
      flex: 1,
    },
    topBarTitle: {
      ...typography.cardTitle,
      color: colors.text,
    },
    topBarMeta: {
      ...typography.caption,
      color: colors.textMuted,
      marginTop: 1,
    },
    iconButton: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.xs,
      height: 38,
      paddingHorizontal: spacing.md,
      borderRadius: radius.control,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surfaceMuted,
    },
    iconButtonActive: {
      backgroundColor: colors.primary,
      borderColor: colors.primary,
    },
    iconButtonCount: {
      ...typography.caption,
      fontWeight: '800',
      color: colors.textOnDark,
    },
    chipRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      paddingTop: spacing.md,
      paddingRight: spacing.lg,
    },
    clearAll: {
      paddingHorizontal: spacing.sm,
      paddingVertical: spacing.sm,
    },
    clearAllText: {
      ...typography.caption,
      fontWeight: '700',
      color: colors.primary,
    },
    typeGrid: {
      flexDirection: 'row',
      gap: spacing.sm,
    },
    typeCard: {
      flex: 1,
      alignItems: 'center',
      gap: spacing.xs,
      paddingVertical: spacing.md,
      borderRadius: radius.control,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surfaceMuted,
    },
    typeCardActive: {
      backgroundColor: colors.primary,
      borderColor: colors.primary,
    },
    typeCardLabel: {
      ...typography.caption,
      fontWeight: '700',
      color: colors.text,
    },
    typeCardLabelActive: {
      color: colors.textOnDark,
    },
    mapNotice: {
      position: 'absolute',
      left: spacing.lg,
      right: spacing.lg,
      top: '42%',
      backgroundColor: colors.surface,
      borderRadius: radius.card,
      borderWidth: 1,
      borderColor: colors.border,
      padding: spacing.lg,
      ...elevation(colors.cardShadow, 'floating'),
    },
    mapNoticeTitle: {
      ...typography.cardTitle,
      color: colors.text,
      textAlign: 'center',
    },
    mapNoticeText: {
      ...typography.caption,
      color: colors.textMuted,
      textAlign: 'center',
      marginTop: spacing.xs,
      lineHeight: 19,
    },
    bottomBar: {
      position: 'absolute',
      left: 0,
      right: 0,
      bottom: 0,
      gap: spacing.md,
    },
    areaList: {
      paddingHorizontal: spacing.lg,
      gap: spacing.md,
    },
    bottomActions: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      paddingHorizontal: spacing.lg,
    },
    ghostButton: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      paddingVertical: spacing.md,
      borderRadius: radius.control,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surface,
      ...elevation(colors.cardShadow, 'floating'),
    },
    ghostButtonText: {
      ...typography.caption,
      fontWeight: '700',
      color: colors.text,
    },
    addButton: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      paddingVertical: spacing.md,
      paddingHorizontal: spacing.lg,
      borderRadius: radius.control,
      backgroundColor: colors.primary,
      ...elevation(colors.primary, 'floating'),
    },
    addButtonText: {
      ...typography.caption,
      fontWeight: '800',
      color: colors.textOnDark,
    },
    groupLabel: {
      ...typography.overline,
      color: colors.textMuted,
      textTransform: 'uppercase',
      marginBottom: spacing.md,
    },
    switchGroup: {
      gap: spacing.lg,
    },
    switchRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.md,
    },
    switchLabel: {
      ...typography.rowTitle,
      color: colors.text,
      flex: 1,
    },
    sheetSecondary: {
      flex: 1,
      alignItems: 'center',
      paddingVertical: spacing.md + 2,
      borderRadius: radius.control,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surfaceMuted,
    },
    sheetSecondaryText: {
      ...typography.body,
      fontWeight: '700',
      color: colors.text,
    },
    sheetPrimary: {
      flex: 1,
      alignItems: 'center',
      paddingVertical: spacing.md + 2,
      borderRadius: radius.control,
      backgroundColor: colors.primary,
    },
    sheetPrimaryText: {
      ...typography.body,
      fontWeight: '700',
      color: colors.textOnDark,
    },
  });
}
