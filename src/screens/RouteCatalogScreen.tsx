import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View, RefreshControl, Animated } from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { getLocalCatalogRouteIds } from '../database/syncRepository';
import {
  createPublicRouteComment,
  createPublicRouteReport,
  downloadPublicRoute,
  fetchPublicRouteComments,
  fetchPublicRouteHistory,
  PublicCatalogFilters,
  PublicRouteVersion,
  ratePublicRoute,
  unwatchPublicCatalogArea,
  watchPublicCatalogArea,
} from '../services/syncService';
import {
  loadCatalogWithCache,
  loadCatalogMetadata,
  refreshCatalog,
  addCatalogRefreshListener,
  getIsRefreshing,
} from '../services/catalogService';
import type { RootStackParamList } from '../navigation/AppNavigator';
import {
  GradeSystem,
  PublicCatalogAreaSummary,
  PublicRouteBundle,
  PublicRouteComment,
  PublicRouteQualityMetadata,
  PublicRouteReportReasonCode,
  ROUTE_TYPE_OPTIONS,
  RouteType,
} from '../types';
import { StarRating } from '../components/StarRating';
import { SkeletonCard, SkeletonCatalogList } from '../components/Skeleton';
import { AppColors, useAppTheme, useThemedStyles } from '../theme';
import { useToast } from '../ui/toast';

const GRADE_SYSTEM_OPTIONS: GradeSystem[] = ['French', 'Česká', 'UIAA', 'V-scale'];
const REPORT_REASON_OPTIONS: Array<{ value: PublicRouteReportReasonCode; label: string }> = [
  { value: 'incorrect', label: 'Chybné údaje' },
  { value: 'unsafe', label: 'Nevhodné / nebezpečné' },
  { value: 'duplicate', label: 'Duplicitní cesta' },
  { value: 'closed', label: 'Zavřené / retired' },
  { value: 'other', label: 'Jiný problém' },
];

interface CatalogUiFilters {
  queryText: string;
  type: RouteType | '';
  gradeSystem: GradeSystem | '';
  hasDescription: boolean;
  undownloadedOnly: boolean;
}

const DEFAULT_FILTERS: CatalogUiFilters = {
  queryText: '',
  type: '',
  gradeSystem: '',
  hasDescription: false,
  undownloadedOnly: false,
};

export function RouteCatalogScreen() {
  const { colors } = useAppTheme();
  const styles = useThemedStyles(createStyles);
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const toast = useToast();
  const [draftFilters, setDraftFilters] = useState<CatalogUiFilters>(DEFAULT_FILTERS);
  const [appliedFilters, setAppliedFilters] = useState<CatalogUiFilters>(DEFAULT_FILTERS);
  const [items, setItems] = useState<PublicRouteBundle[]>([]);
  const [localCatalogIds, setLocalCatalogIds] = useState<Set<string>>(new Set());
  const [serverUrl, setServerUrl] = useState('');
  const [accountConfigured, setAccountConfigured] = useState(false);
  const [loading, setLoading] = useState(true);
  const [downloadingRouteId, setDownloadingRouteId] = useState<string | null>(null);
  const [ratingRouteId, setRatingRouteId] = useState<string | null>(null);
  const [expandedAreas, setExpandedAreas] = useState<Record<string, boolean>>({});
  const [expandedLocations, setExpandedLocations] = useState<Record<string, boolean>>({});
  const [expandedHistories, setExpandedHistories] = useState<Record<string, boolean>>({});
  const [expandedComments, setExpandedComments] = useState<Record<string, boolean>>({});
  const [historyByRouteId, setHistoryByRouteId] = useState<Record<string, PublicRouteVersion[]>>({});
  const [historyLoadingByRouteId, setHistoryLoadingByRouteId] = useState<Record<string, boolean>>({});
  const [historyErrorByRouteId, setHistoryErrorByRouteId] = useState<Record<string, string>>({});
  const [commentsByRouteId, setCommentsByRouteId] = useState<Record<string, PublicRouteComment[]>>({});
  const [commentLoadingByRouteId, setCommentLoadingByRouteId] = useState<Record<string, boolean>>({});
  const [commentErrorByRouteId, setCommentErrorByRouteId] = useState<Record<string, string>>({});
  const [commentDraftByRouteId, setCommentDraftByRouteId] = useState<Record<string, string>>({});
  const [commentSubmittingRouteId, setCommentSubmittingRouteId] = useState<string | null>(null);
  const [expandedReports, setExpandedReports] = useState<Record<string, boolean>>({});
  const [reportReasonByRouteId, setReportReasonByRouteId] = useState<Record<string, PublicRouteReportReasonCode>>({});
  const [reportDraftByRouteId, setReportDraftByRouteId] = useState<Record<string, string>>({});
  const [reportSubmittingRouteId, setReportSubmittingRouteId] = useState<string | null>(null);
  const [catalogScopeMode, setCatalogScopeMode] = useState<'auto' | 'all' | 'watchlist'>('auto');
  const [availableAreas, setAvailableAreas] = useState<PublicCatalogAreaSummary[]>([]);
  const [watchedAreaIds, setWatchedAreaIds] = useState<string[]>([]);
  const [areaSearchQuery, setAreaSearchQuery] = useState('');
  const [updatingWatchAreaId, setUpdatingWatchAreaId] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [backgroundRefreshing, setBackgroundRefreshing] = useState(false);
  const [cacheInfo, setCacheInfo] = useState<{ count: number; lastFullSync: string | null } | null>(null);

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
    return accountConfigured && watchedAreaIds.length > 0 ? 'watchlist' : 'all';
  }, [accountConfigured, catalogScopeMode, watchedAreaIds.length]);

  const serverFilters = useMemo<PublicCatalogFilters>(() => ({
    queryText: appliedFilters.queryText.trim() || undefined,
    type: appliedFilters.type || null,
    gradeSystem: appliedFilters.gradeSystem || null,
    scope: effectiveCatalogScope,
    hasDescription: appliedFilters.hasDescription ? true : null,
  }), [appliedFilters.gradeSystem, appliedFilters.hasDescription, appliedFilters.queryText, appliedFilters.type, effectiveCatalogScope]);

  const visibleItems = useMemo(() => (
    appliedFilters.undownloadedOnly
      ? items.filter((bundle) => !localCatalogIds.has(bundle.id))
      : items
  ), [appliedFilters.undownloadedOnly, items, localCatalogIds]);

  const groupedAreas = useMemo(() => groupCatalogByArea(visibleItems), [visibleItems]);
  const summary = useMemo(() => buildCatalogSummary(visibleItems, localCatalogIds), [visibleItems, localCatalogIds]);
  const activeFilterLabels = useMemo(() => buildAppliedFilterLabels(appliedFilters), [appliedFilters]);
  const activeFilterCount = activeFilterLabels.length;
  const draftFilterCount = useMemo(() => countActiveFilters(draftFilters), [draftFilters]);
  const watchedAreaSet = useMemo(() => new Set(watchedAreaIds), [watchedAreaIds]);
  const watchedAreaOptions = useMemo(() => (
    availableAreas.filter((area) => watchedAreaSet.has(area.id))
  ), [availableAreas, watchedAreaSet]);
  const filteredAvailableAreas = useMemo(() => {
    const query = areaSearchQuery.trim().toLowerCase();
    return availableAreas
      .filter((area) => !watchedAreaSet.has(area.id))
      .filter((area) => !query || area.name.toLowerCase().includes(query))
      .slice(0, query ? 24 : 16);
  }, [areaSearchQuery, availableAreas, watchedAreaSet]);

  useEffect(() => {
    setExpandedAreas((current) => {
      const next: Record<string, boolean> = {};
      groupedAreas.forEach((section) => {
        next[section.key] = current[section.key] ?? true;
      });
      return next;
    });
  }, [groupedAreas]);

  useEffect(() => {
    setExpandedLocations((current) => {
      const next: Record<string, boolean> = {};
      groupedAreas.forEach((section) => {
        section.locations.forEach((location) => {
          next[location.key] = current[location.key] ?? true;
        });
      });
      return next;
    });
  }, [groupedAreas]);

  const loadCatalog = useCallback(async (forceRefresh = false) => {
    setLoading(true);
    try {
      const [metadata, routeIds] = await Promise.all([
        loadCatalogMetadata(),
        getLocalCatalogRouteIds(),
      ]);

      setServerUrl(metadata.serverUrl);
      setAccountConfigured(metadata.isAuthenticated);
      setAvailableAreas(metadata.areas);
      setWatchedAreaIds(metadata.watchedAreaIds);
      setLocalCatalogIds(routeIds);

      if (forceRefresh) {
        const refreshResult = await refreshCatalog(serverFilters, true);
        setItems(refreshResult.items);
        setCacheInfo({
          count: refreshResult.items.length,
          lastFullSync: new Date().toISOString(),
        });
      } else {
        const catalogResult = await loadCatalogWithCache(serverFilters, metadata.watchedAreaIds);
        setItems(catalogResult.items);
        setBackgroundRefreshing(catalogResult.isRefreshing);
        setCacheInfo({
          count: catalogResult.cacheStats.count,
          lastFullSync: catalogResult.cacheStats.lastFullSync,
        });
      }
    } catch (error) {
      toast.show({ title: 'Katalog není dostupný', message: String(error), variant: 'error', durationMs: 5200 });
    } finally {
      setLoading(false);
    }
  }, [serverFilters, toast]);

  useEffect(() => {
    const unsubscribe = addCatalogRefreshListener((result) => {
      setItems(result.items);
      setBackgroundRefreshing(false);
      setCacheInfo({
        count: result.items.length,
        lastFullSync: new Date().toISOString(),
      });

      if (result.wasIncremental && (result.added > 0 || result.updated > 0 || result.deleted > 0)) {
        toast.show({
          title: 'Katalog aktualizován',
          message: `Přidáno: ${result.added}, upraveno: ${result.updated}, odstraněno: ${result.deleted}`,
          variant: 'info',
          durationMs: 3000,
        });
      }
    });

    return unsubscribe;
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

  const handleApplyFilters = useCallback(() => {
    setAppliedFilters({ ...draftFilters });
  }, [draftFilters]);

  const handleResetFilters = useCallback(() => {
    setDraftFilters(DEFAULT_FILTERS);
    setAppliedFilters(DEFAULT_FILTERS);
  }, []);

  const handleDownload = useCallback(async (bundle: PublicRouteBundle) => {
    setDownloadingRouteId(bundle.route.id);
    try {
      const result = await downloadPublicRoute(bundle, accountConfigured);
      if (result.alreadyPresent) {
        toast.show({ title: 'Už staženo', message: 'Tato cesta už je v lokální databázi.', variant: 'info' });
        return;
      }

      setLocalCatalogIds((current) => new Set([...current, bundle.id]));

      if (result.syncSummary) {
        toast.show({
          title: result.linkedExisting ? 'Cesta propojena a synchronizována' : 'Cesta stažena a synchronizována',
          message: result.linkedExisting
            ? `Našli jsme stejnou lokální cestu a propojili ji s katalogem. Odesláno: ${result.syncSummary.pushed}, staženo zpět: ${result.syncSummary.upserted}.`
            : `Odesláno: ${result.syncSummary.pushed}, staženo zpět: ${result.syncSummary.upserted}.`,
          variant: 'success',
          durationMs: 5200,
        });
      } else if (result.linkedExisting) {
        toast.show({
          title: 'Cesta propojena s katalogem',
          message: 'Našli jsme stejnou lokální cestu a místo duplikátu jsme ji rovnou napojili na otevřenou databázi.',
          variant: 'success',
          durationMs: 4200,
        });
      } else if (accountConfigured) {
        toast.show({
          title: 'Cesta stažena',
          message: 'Cesta byla uložená lokálně. Synchronizaci můžete spustit i později z profilu.',
          variant: 'success',
        });
      } else {
        toast.show({
          title: 'Cesta stažena',
          message: 'Cesta byla uložená lokálně. Pro sync mezi zařízeními si nejdřív nastavte sync účet v profilu.',
          variant: 'info',
          durationMs: 4200,
        });
      }
    } catch (error) {
      toast.show({ title: 'Stahování selhalo', message: String(error), variant: 'error', durationMs: 5200 });
    } finally {
      setDownloadingRouteId(null);
    }
  }, [accountConfigured, toast]);

  const handleOpenWorkingCopy = useCallback(async (bundle: PublicRouteBundle) => {
    setDownloadingRouteId(bundle.route.id);
    try {
      const result = await downloadPublicRoute(bundle, false);
      if (!result.localRouteId) {
        throw new Error('Nepodařilo se najít nebo založit lokální pracovní kopii této cesty.');
      }

      setLocalCatalogIds((current) => new Set([...current, bundle.id]));
      navigation.navigate('AddRoute', {
        routeId: result.localRouteId,
        returnToRouteDetail: true,
      });
    } catch (error) {
      toast.show({ title: 'Pracovní kopie není dostupná', message: String(error), variant: 'error', durationMs: 5200 });
    } finally {
      setDownloadingRouteId(null);
    }
  }, [navigation, toast]);

  const handleRateRoute = useCallback(async (bundle: PublicRouteBundle, rating: number) => {
    if (!accountConfigured) {
      toast.show({
        title: 'Hodnocení je zamčené',
        message: 'Pro hodnocení veřejných cest se nejdřív přihlaste ke svému sync účtu v profilu.',
        variant: 'info',
        durationMs: 4200,
      });
      return;
    }

    setRatingRouteId(bundle.id);
    try {
      const updatedItem = await ratePublicRoute(bundle.id, rating);
      setItems((current) => current.map((item) => item.id === updatedItem.id ? updatedItem : item));
      toast.show({
        title: 'Hodnocení uložené',
        message: `Vaše hodnocení cesty "${updatedItem.route.name}" je ${rating}/5.`,
        variant: 'success',
      });
    } catch (error) {
      toast.show({ title: 'Hodnocení se nepovedlo uložit', message: String(error), variant: 'error', durationMs: 5200 });
    } finally {
      setRatingRouteId(null);
    }
  }, [accountConfigured, toast]);

  const toggleArea = useCallback((key: string) => {
    setExpandedAreas((current) => ({
      ...current,
      [key]: !current[key],
    }));
  }, []);

  const toggleLocation = useCallback((key: string) => {
    setExpandedLocations((current) => ({
      ...current,
      [key]: !current[key],
    }));
  }, []);

  const loadRouteHistory = useCallback(async (catalogRouteId: string) => {
    setHistoryLoadingByRouteId((current) => ({ ...current, [catalogRouteId]: true }));
    setHistoryErrorByRouteId((current) => ({ ...current, [catalogRouteId]: '' }));
    try {
      const items = await fetchPublicRouteHistory(catalogRouteId, 8);
      setHistoryByRouteId((current) => ({ ...current, [catalogRouteId]: items }));
    } catch (error) {
      setHistoryErrorByRouteId((current) => ({ ...current, [catalogRouteId]: String(error) }));
    } finally {
      setHistoryLoadingByRouteId((current) => ({ ...current, [catalogRouteId]: false }));
    }
  }, []);

  const toggleHistory = useCallback((catalogRouteId: string) => {
    setExpandedHistories((current) => {
      const nextExpanded = !current[catalogRouteId];
      if (nextExpanded && !historyByRouteId[catalogRouteId] && !historyLoadingByRouteId[catalogRouteId]) {
        void loadRouteHistory(catalogRouteId);
      }
      return {
        ...current,
        [catalogRouteId]: nextExpanded,
      };
    });
  }, [historyByRouteId, historyLoadingByRouteId, loadRouteHistory]);

  const loadRouteComments = useCallback(async (catalogRouteId: string) => {
    setCommentLoadingByRouteId((current) => ({ ...current, [catalogRouteId]: true }));
    setCommentErrorByRouteId((current) => ({ ...current, [catalogRouteId]: '' }));
    try {
      const items = await fetchPublicRouteComments(catalogRouteId);
      setCommentsByRouteId((current) => ({ ...current, [catalogRouteId]: items }));
    } catch (error) {
      setCommentErrorByRouteId((current) => ({ ...current, [catalogRouteId]: String(error) }));
    } finally {
      setCommentLoadingByRouteId((current) => ({ ...current, [catalogRouteId]: false }));
    }
  }, []);

  const toggleComments = useCallback((catalogRouteId: string) => {
    setExpandedComments((current) => {
      const nextExpanded = !current[catalogRouteId];
      if (nextExpanded && !commentsByRouteId[catalogRouteId] && !commentLoadingByRouteId[catalogRouteId]) {
        void loadRouteComments(catalogRouteId);
      }
      return {
        ...current,
        [catalogRouteId]: nextExpanded,
      };
    });
  }, [commentLoadingByRouteId, commentsByRouteId, loadRouteComments]);

  const handleCommentDraftChange = useCallback((catalogRouteId: string, value: string) => {
    setCommentDraftByRouteId((current) => ({ ...current, [catalogRouteId]: value }));
  }, []);

  const handleSubmitComment = useCallback(async (bundle: PublicRouteBundle) => {
    const draft = (commentDraftByRouteId[bundle.id] || '').trim();
    if (!draft) {
      toast.show({
        title: 'Komentář je prázdný',
        message: 'Napište nejdřív text komentáře k veřejné cestě.',
        variant: 'info',
      });
      return;
    }
    if (!accountConfigured) {
      toast.show({
        title: 'Komentáře jsou zamčené',
        message: 'Pro přidání komentáře se nejdřív přihlaste ke svému sync účtu v profilu.',
        variant: 'info',
        durationMs: 4200,
      });
      return;
    }

    setCommentSubmittingRouteId(bundle.id);
    try {
      const created = await createPublicRouteComment(bundle.id, draft);
      setCommentsByRouteId((current) => ({
        ...current,
        [bundle.id]: [created, ...(current[bundle.id] || [])],
      }));
      setCommentDraftByRouteId((current) => ({ ...current, [bundle.id]: '' }));
      setExpandedComments((current) => ({ ...current, [bundle.id]: true }));
      toast.show({
        title: 'Komentář uložený',
        message: `Komentář k cestě "${bundle.route.name}" je zveřejněný.`,
        variant: 'success',
      });
    } catch (error) {
      toast.show({ title: 'Komentář se nepovedlo uložit', message: String(error), variant: 'error', durationMs: 5200 });
    } finally {
      setCommentSubmittingRouteId(null);
    }
  }, [accountConfigured, commentDraftByRouteId, toast]);

  const toggleReport = useCallback((catalogRouteId: string) => {
    setExpandedReports((current) => ({
      ...current,
      [catalogRouteId]: !current[catalogRouteId],
    }));
  }, []);

  const handleReportReasonChange = useCallback((catalogRouteId: string, reasonCode: PublicRouteReportReasonCode) => {
    setReportReasonByRouteId((current) => ({ ...current, [catalogRouteId]: reasonCode }));
  }, []);

  const handleReportDraftChange = useCallback((catalogRouteId: string, value: string) => {
    setReportDraftByRouteId((current) => ({ ...current, [catalogRouteId]: value }));
  }, []);

  const handleSubmitReport = useCallback(async (bundle: PublicRouteBundle) => {
    if (!accountConfigured) {
      toast.show({
        title: 'Nahlášení je zamčené',
        message: 'Pro nahlášení problému se nejdřív přihlaste ke svému sync účtu v profilu.',
        variant: 'info',
        durationMs: 4200,
      });
      return;
    }

    const reasonCode = reportReasonByRouteId[bundle.id] || 'incorrect';
    const comment = reportDraftByRouteId[bundle.id] || '';
    setReportSubmittingRouteId(bundle.id);
    try {
      await createPublicRouteReport(bundle.id, reasonCode, comment);
      setReportDraftByRouteId((current) => ({ ...current, [bundle.id]: '' }));
      setExpandedReports((current) => ({ ...current, [bundle.id]: false }));
      toast.show({
        title: 'Nahlášení uložené',
        message: `Problém u cesty "${bundle.route.name}" jsme poslali do review.`,
        variant: 'success',
        durationMs: 5200,
      });
    } catch (error) {
      toast.show({ title: 'Nahlášení se nepovedlo uložit', message: String(error), variant: 'error', durationMs: 5200 });
    } finally {
      setReportSubmittingRouteId(null);
    }
  }, [accountConfigured, reportDraftByRouteId, reportReasonByRouteId, toast]);

  const handleToggleWatchedArea = useCallback(async (area: PublicCatalogAreaSummary) => {
    if (!accountConfigured) {
      toast.show({
        title: 'Sledované oblasti jsou zamčené',
        message: 'Pro výběr sledovaných oblastí se nejdřív přihlaste ke svému sync účtu v profilu.',
        variant: 'info',
        durationMs: 4200,
      });
      return;
    }

    setUpdatingWatchAreaId(area.id);
    try {
      if (watchedAreaSet.has(area.id)) {
        await unwatchPublicCatalogArea(area.id);
        setWatchedAreaIds((current) => current.filter((item) => item !== area.id));
      } else {
        await watchPublicCatalogArea(area.id);
        setWatchedAreaIds((current) => Array.from(new Set([...current, area.id])));
      }
      await loadCatalog();
    } catch (error) {
      toast.show({ title: 'Oblasti se nepovedlo uložit', message: String(error), variant: 'error', durationMs: 5200 });
    } finally {
      setUpdatingWatchAreaId(null);
    }
  }, [accountConfigured, loadCatalog, toast, watchedAreaSet]);

  return (
    <View style={styles.container}>
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={handleRefresh}
            colors={[colors.primary]}
            tintColor={colors.primary}
            progressBackgroundColor={colors.surface}
          />
        }
      >
        <View style={styles.heroCard}>
          <Text style={styles.heroTitle}>Otevřená databáze cest</Text>
          <Text style={styles.heroText}>
            Veřejné trasy ze sync serveru můžete nově filtrovat podle typu, systému obtížnosti a kvality
            popisu. Katalog zůstává seskupený podle oblastí a míst, takže se v něm dá rychleji orientovat
            i při větším objemu dat. Nově si z něj můžete rovnou založit pracovní kopii veřejné trasy a
            poslat později návrh její aktualizace. U jednotlivých tras je navíc vidět historie změn,
            retired stav a nové signály kvality, podle kterých rychle poznáte důvěryhodnější nebo naopak
            dlouho nekontrolované záznamy.
          </Text>
          <Text style={styles.heroMeta}>Server: {serverUrl || 'nenastaven'}</Text>
          <Text style={styles.heroMeta}>
            Sync účet: {accountConfigured ? 'přihlášený' : 'zatím nepřihlášený'}
          </Text>
          <Text style={styles.heroMeta}>
            Režim katalogu: {effectiveCatalogScope === 'watchlist' ? 'moje oblasti' : 'všechny oblasti'}
          </Text>
          {cacheInfo && (
            <Text style={styles.heroMeta}>
              Cache: {cacheInfo.count} cest{cacheInfo.lastFullSync ? ` · aktualizováno ${formatCatalogTimestamp(cacheInfo.lastFullSync)}` : ''}
            </Text>
          )}
          {backgroundRefreshing && (
            <Text style={styles.heroMetaRefreshing}>
              Aktualizuji katalog na pozadí...
            </Text>
          )}
        </View>

        <View style={styles.filterPanel}>
          <View style={styles.filterPanelHeader}>
            <Text style={styles.filterPanelTitle}>Filtry katalogu</Text>
            <Text style={styles.filterPanelMeta}>
              {draftFilterCount > 0 ? `${draftFilterCount} připravené` : 'bez připravených filtrů'}
            </Text>
          </View>

          <View style={styles.searchRow}>
            <TextInput
              style={styles.searchInput}
              value={draftFilters.queryText}
              onChangeText={(value) => setDraftFilters((current) => ({ ...current, queryText: value }))}
              placeholder="Hledat v otevřené databázi..."
              placeholderTextColor={colors.textMuted}
              returnKeyType="search"
              onSubmitEditing={handleApplyFilters}
            />
            <TouchableOpacity style={styles.searchButton} onPress={handleApplyFilters}>
            <Text style={styles.searchButtonText}>Použít</Text>
          </TouchableOpacity>
          </View>

          <Text style={styles.filterGroupLabel}>Rozsah katalogu</Text>
          <View style={styles.filterChipRow}>
            <FilterChip
              label="Moje oblasti"
              active={effectiveCatalogScope === 'watchlist'}
              onPress={() => setCatalogScopeMode('watchlist')}
              styles={styles}
            />
            <FilterChip
              label="Vše"
              active={effectiveCatalogScope === 'all'}
              onPress={() => setCatalogScopeMode('all')}
              styles={styles}
            />
            <FilterChip
              label="Auto"
              active={catalogScopeMode === 'auto'}
              onPress={() => setCatalogScopeMode('auto')}
              styles={styles}
            />
          </View>
          <Text style={styles.watchlistHint}>
            {accountConfigured
              ? watchedAreaIds.length > 0
                ? `Sledujete ${watchedAreaIds.length} ${watchedAreaIds.length === 1 ? 'oblast' : watchedAreaIds.length < 5 ? 'oblasti' : 'oblastí'}.`
                : 'Zatím nesledujete žádnou oblast. Katalog proto běží přes všechny oblasti.'
              : 'Sledované oblasti se ukládají k vašemu sync účtu.'}
          </Text>

          <Text style={styles.filterGroupLabel}>Sledované oblasti</Text>
          {watchedAreaOptions.length > 0 ? (
            <View style={styles.filterChipRow}>
              {watchedAreaOptions.map((area) => (
                <FilterChip
                  key={`watched-${area.id}`}
                  label={updatingWatchAreaId === area.id ? `Ukládám ${area.name}...` : `${area.name} · ${area.routeCount}`}
                  active
                  onPress={() => void handleToggleWatchedArea(area)}
                  styles={styles}
                />
              ))}
            </View>
          ) : (
            <Text style={styles.watchlistHint}>Žádná sledovaná oblast. Vyberte si ji níže.</Text>
          )}

          <TextInput
            style={styles.searchInput}
            value={areaSearchQuery}
            onChangeText={setAreaSearchQuery}
            placeholder="Přidat oblast do watchlistu..."
            placeholderTextColor={colors.textMuted}
          />
          {filteredAvailableAreas.length > 0 ? (
            <View style={styles.filterChipRow}>
              {filteredAvailableAreas.map((area) => (
                <FilterChip
                  key={`available-${area.id}`}
                  label={updatingWatchAreaId === area.id ? `Ukládám ${area.name}...` : `${area.name} · ${area.routeCount}`}
                  active={false}
                  onPress={() => void handleToggleWatchedArea(area)}
                  styles={styles}
                />
              ))}
            </View>
          ) : areaSearchQuery.trim() ? (
            <Text style={styles.watchlistHint}>Žádná oblast tomuhle hledání neodpovídá.</Text>
          ) : null}

          <Text style={styles.filterGroupLabel}>Typ cesty</Text>
          <View style={styles.filterChipRow}>
            <FilterChip
              label="Vše"
              active={draftFilters.type === ''}
              onPress={() => setDraftFilters((current) => ({ ...current, type: '' }))}
              styles={styles}
            />
            {ROUTE_TYPE_OPTIONS.map((option) => (
              <FilterChip
                key={option.value}
                label={`${option.icon} ${option.label}`}
                active={draftFilters.type === option.value}
                onPress={() => setDraftFilters((current) => ({ ...current, type: option.value }))}
                styles={styles}
              />
            ))}
          </View>

          <Text style={styles.filterGroupLabel}>Systém obtížnosti</Text>
          <View style={styles.filterChipRow}>
            <FilterChip
              label="Vše"
              active={draftFilters.gradeSystem === ''}
              onPress={() => setDraftFilters((current) => ({ ...current, gradeSystem: '' }))}
              styles={styles}
            />
            {GRADE_SYSTEM_OPTIONS.map((system) => (
              <FilterChip
                key={system}
                label={system}
                active={draftFilters.gradeSystem === system}
                onPress={() => setDraftFilters((current) => ({ ...current, gradeSystem: system }))}
                styles={styles}
              />
            ))}
          </View>

          <Text style={styles.filterGroupLabel}>Další přepínače</Text>
          <View style={styles.filterChipRow}>
            <FilterChip
              label="Jen s popisem"
              active={draftFilters.hasDescription}
              onPress={() => setDraftFilters((current) => ({
                ...current,
                hasDescription: !current.hasDescription,
              }))}
              styles={styles}
            />
            <FilterChip
              label="Jen nové pro mě"
              active={draftFilters.undownloadedOnly}
              onPress={() => setDraftFilters((current) => ({
                ...current,
                undownloadedOnly: !current.undownloadedOnly,
              }))}
              styles={styles}
            />
          </View>

          <View style={styles.filterActions}>
            <TouchableOpacity style={styles.filterApplyButton} onPress={handleApplyFilters}>
              <Text style={styles.filterApplyButtonText}>Načíst výsledky</Text>
            </TouchableOpacity>
            {draftFilterCount > 0 ? (
              <TouchableOpacity style={styles.filterResetButton} onPress={handleResetFilters}>
                <Text style={styles.filterResetButtonText}>Vyčistit</Text>
              </TouchableOpacity>
            ) : null}
          </View>
        </View>

        <View style={styles.summaryGrid}>
          <View style={styles.summaryCard}>
            <Text style={styles.summaryValue}>{summary.routeCount}</Text>
            <Text style={styles.summaryLabel}>tras ve výsledku</Text>
          </View>
          <View style={styles.summaryCard}>
            <Text style={styles.summaryValue}>{summary.areaCount}</Text>
            <Text style={styles.summaryLabel}>oblastí</Text>
          </View>
          <View style={styles.summaryCard}>
            <Text style={styles.summaryValue}>{summary.locationCount}</Text>
            <Text style={styles.summaryLabel}>lokací</Text>
          </View>
          <View style={styles.summaryCard}>
            <Text style={styles.summaryValue}>{summary.newCount}</Text>
            <Text style={styles.summaryLabel}>nových pro vás</Text>
          </View>
        </View>

        {activeFilterCount > 0 ? (
          <View style={styles.activeFiltersCard}>
            <Text style={styles.activeFiltersTitle}>Aktivní filtry</Text>
            <View style={styles.activeFilterBadgeRow}>
              {activeFilterLabels.map((label) => (
                <View key={label} style={styles.activeFilterBadge}>
                  <Text style={styles.activeFilterBadgeText}>{label}</Text>
                </View>
              ))}
            </View>
          </View>
        ) : null}

        {loading ? (
          <View style={styles.loadingState}>
            <Text style={styles.loadingStateTitle}>Načítám katalog</Text>
            <Text style={styles.loadingStateText}>Stahuji veřejné cesty ze serveru...</Text>
            <SkeletonCatalogList />
          </View>
        ) : visibleItems.length === 0 ? (
          <View style={styles.emptyState}>
            <Text style={styles.emptyStateText}>
              {effectiveCatalogScope === 'watchlist' && watchedAreaIds.length === 0
                ? 'Nejdřív si vyberte sledované oblasti. Pak se katalog zúží jen na ně.'
                : 'V katalogu teď nic neodpovídá hledání nebo aktivním filtrům.'}
            </Text>
          </View>
        ) : (
          groupedAreas.map((section) => (
            <View key={section.key} style={styles.areaSection}>
              <TouchableOpacity
                style={styles.areaSectionHeader}
                onPress={() => toggleArea(section.key)}
                activeOpacity={0.85}
              >
                <View>
                  <Text style={styles.areaSectionTitle}>
                    {expandedAreas[section.key] === false ? '▸' : '▾'} {section.label}
                  </Text>
                  <Text style={styles.areaSectionMeta}>{section.totalCount} cest</Text>
                </View>
              </TouchableOpacity>

              {expandedAreas[section.key] === false
                ? null
                : section.locations.map((locationSection) => (
                    <View key={locationSection.key} style={styles.locationSection}>
                      <TouchableOpacity
                        style={styles.locationSectionHeader}
                        onPress={() => toggleLocation(locationSection.key)}
                        activeOpacity={0.85}
                      >
                        <View>
                          <Text style={styles.locationSectionTitle}>
                            {expandedLocations[locationSection.key] === false ? '▸' : '▾'} {locationSection.label}
                          </Text>
                          <Text style={styles.locationSectionMeta}>{locationSection.items.length} cest</Text>
                        </View>
                      </TouchableOpacity>

                      {expandedLocations[locationSection.key] === false
                        ? null
                        : locationSection.items.map((bundle) => {
                            const downloaded = localCatalogIds.has(bundle.id);
                            const downloading = downloadingRouteId === bundle.route.id;
                            const retired = bundle.route.route_status === 'retired';
                            const historyExpanded = expandedHistories[bundle.id] === true;
                            const historyItems = historyByRouteId[bundle.id] || [];
                            const historyLoading = historyLoadingByRouteId[bundle.id] === true;
                            const historyError = historyErrorByRouteId[bundle.id] || '';
                            const averageRating = bundle.rating_summary.average_rating;
                            const ratingCount = bundle.rating_summary.rating_count;
                            const myRating = bundle.rating_summary.my_rating;
                            const ratingBusy = ratingRouteId === bundle.id;
                            const commentsExpanded = expandedComments[bundle.id] === true;
                            const comments = commentsByRouteId[bundle.id] || [];
                            const commentsLoading = commentLoadingByRouteId[bundle.id] === true;
                            const commentsError = commentErrorByRouteId[bundle.id] || '';
                            const commentDraft = commentDraftByRouteId[bundle.id] || '';
                            const commentSubmitting = commentSubmittingRouteId === bundle.id;
                            const reportExpanded = expandedReports[bundle.id] === true;
                            const reportReason = reportReasonByRouteId[bundle.id] || 'incorrect';
                            const reportDraft = reportDraftByRouteId[bundle.id] || '';
                            const reportSubmitting = reportSubmittingRouteId === bundle.id;
                            const qualityBadges = buildRouteQualityBadges(bundle.quality);
                            const qualitySummary = buildRouteQualitySummary(bundle.quality);
                            const contributorChips = [
                              bundle.route.author_name ? `Autor: ${bundle.route.author_name}` : null,
                              bundle.route.uploaded_by_name ? `Nahrál: ${bundle.route.uploaded_by_name}` : null,
                            ].filter((value): value is string => Boolean(value));

                            return (
                              <View key={bundle.id} style={styles.card}>
                                <View style={styles.cardHeader}>
                                  <View style={styles.cardHeaderCopy}>
                                    <Text style={styles.cardName}>{bundle.route.name}</Text>
                                    <Text style={styles.cardLocation}>{buildSectionLocationLabel(bundle)}</Text>
                                  </View>
                                  <View style={styles.gradeBadge}>
                                    <Text style={styles.gradeText}>{bundle.route.grade || '?'}</Text>
                                  </View>
                                </View>

                                <View style={styles.statusBadgeRow}>
                                  <View
                                    style={[
                                      styles.routeStateBadge,
                                      downloaded ? styles.routeStateBadgeDownloaded : styles.routeStateBadgeFresh,
                                    ]}
                                  >
                                    <Text
                                      style={[
                                        styles.routeStateBadgeText,
                                        downloaded ? styles.routeStateBadgeTextDownloaded : styles.routeStateBadgeTextFresh,
                                      ]}
                                    >
                                      {downloaded ? 'Už v appce' : 'Nové pro vás'}
                                    </Text>
                                  </View>
                                  {bundle.route.description ? (
                                    <View style={styles.routeInfoBadge}>
                                      <Text style={styles.routeInfoBadgeText}>Má popis</Text>
                                    </View>
                                  ) : null}
                                  {retired ? (
                                    <View style={[styles.routeInfoBadge, styles.routeInfoBadgeRetired]}>
                                      <Text style={[styles.routeInfoBadgeText, styles.routeInfoBadgeRetiredText]}>
                                        Retired
                                      </Text>
                                    </View>
                                  ) : null}
                                  {qualityBadges.map((badge) => (
                                    <View
                                      key={`${bundle.id}-${badge.label}`}
                                      style={[
                                        styles.routeInfoBadge,
                                        badge.tone === 'success'
                                          ? styles.routeInfoBadgeSuccess
                                          : badge.tone === 'warning'
                                            ? styles.routeInfoBadgeWarning
                                            : styles.routeInfoBadgePrimary,
                                      ]}
                                    >
                                      <Text
                                        style={[
                                          styles.routeInfoBadgeText,
                                          badge.tone === 'success'
                                            ? styles.routeInfoBadgeSuccessText
                                            : badge.tone === 'warning'
                                              ? styles.routeInfoBadgeWarningText
                                              : styles.routeInfoBadgePrimaryText,
                                        ]}
                                      >
                                        {badge.label}
                                      </Text>
                                    </View>
                                  ))}
                                </View>

                                <Text style={styles.cardType}>
                                  {bundle.route.type} · {bundle.route.grade_system || 'bez systému'}
                                </Text>
                                <View style={styles.communityRatingBlock}>
                                  <View style={styles.communityRatingHeader}>
                                    <Text style={styles.communityRatingTitle}>Hodnocení cesty</Text>
                                    <Text style={styles.communityRatingMeta}>
                                      {formatCommunityRatingMeta(averageRating, ratingCount)}
                                    </Text>
                                  </View>
                                  <View style={styles.communityRatingStarsRow}>
                                    <StarRating
                                      rating={myRating ?? 0}
                                      onRate={ratingBusy ? undefined : (nextRating) => void handleRateRoute(bundle, nextRating)}
                                      size={22}
                                      readonly={!accountConfigured || ratingBusy}
                                    />
                                    <Text style={styles.communityRatingHint}>
                                      {ratingBusy
                                        ? 'Ukládám…'
                                        : myRating
                                          ? `Vaše hodnocení: ${myRating}/5`
                                          : accountConfigured
                                            ? 'Ohodnoťte samotnou cestu'
                                            : 'Přihlaste se pro hlasování'}
                                    </Text>
                                  </View>
                                </View>
                                {qualitySummary ? (
                                  <Text style={styles.qualitySummaryText}>{qualitySummary}</Text>
                                ) : null}
                                {retired ? (
                                  <Text style={styles.retiredNotice}>
                                    Tato veřejná cesta je označená jako retired. Může jít o linku, která už na stěně
                                    není, je zavřená nebo se už nemá lézt.
                                  </Text>
                                ) : null}
                                {bundle.route.description ? (
                                  <Text style={styles.cardDescription}>{bundle.route.description}</Text>
                                ) : null}
                                {contributorChips.length > 0 ? (
                                  <View style={styles.metaPillRow}>
                                    {contributorChips.map((chip) => (
                                      <View key={chip} style={styles.metaPill}>
                                        <Text style={styles.metaPillText}>{chip}</Text>
                                      </View>
                                    ))}
                                  </View>
                                ) : null}
                                <Text style={styles.cardSource}>Zdroj: {bundle.source}</Text>

                                <TouchableOpacity
                                  style={styles.historyButton}
                                  onPress={() => toggleHistory(bundle.id)}
                                  activeOpacity={0.85}
                                >
                                  <Text style={styles.historyButtonText}>
                                    {historyExpanded ? 'Skrýt historii změn' : 'Historie změn'}
                                  </Text>
                                </TouchableOpacity>

                                <TouchableOpacity
                                  style={styles.commentsButton}
                                  onPress={() => toggleComments(bundle.id)}
                                  activeOpacity={0.85}
                                >
                                  <Text style={styles.commentsButtonText}>
                                    {commentsExpanded ? 'Skrýt komentáře' : 'Komentáře k cestě'}
                                  </Text>
                                </TouchableOpacity>

                                <TouchableOpacity
                                  style={styles.reportButton}
                                  onPress={() => toggleReport(bundle.id)}
                                  activeOpacity={0.85}
                                >
                                  <Text style={styles.reportButtonText}>
                                    {reportExpanded ? 'Skrýt nahlášení' : 'Nahlásit problém'}
                                  </Text>
                                </TouchableOpacity>

                                {historyExpanded ? (
                                  <View style={styles.historyPanel}>
                                    {historyLoading ? (
                                      <Text style={styles.historyInfoText}>Načítám historii veřejné trasy...</Text>
                                    ) : historyError ? (
                                      <Text style={styles.historyErrorText}>{historyError}</Text>
                                    ) : historyItems.length === 0 ? (
                                      <Text style={styles.historyInfoText}>Historie změn zatím není dostupná.</Text>
                                    ) : (
                                      historyItems.map((version) => {
                                        const actorLabel = buildCatalogVersionActorLabel(version);
                                        const diffLabels = version.diff
                                          .filter((item) => item.changed)
                                          .map((item) => item.label);
                                        return (
                                          <View key={version.id} style={styles.historyEntry}>
                                            <View style={styles.historyEntryHeader}>
                                              <Text style={styles.historyEntryTitle}>
                                                V{version.versionNumber} · {formatCatalogVersionAction(version.action)}
                                              </Text>
                                              <Text style={styles.historyEntryMeta}>
                                                {formatCatalogTimestamp(version.createdAt)}
                                              </Text>
                                            </View>
                                            {actorLabel ? (
                                              <Text style={styles.historyEntryMeta}>{actorLabel}</Text>
                                            ) : null}
                                            {version.sourceReason ? (
                                              <Text style={styles.historyEntryReason}>{version.sourceReason}</Text>
                                            ) : null}
                                            {diffLabels.length > 0 ? (
                                              <View style={styles.metaPillRow}>
                                                {diffLabels.map((label) => (
                                                  <View key={`${version.id}-${label}`} style={styles.metaPill}>
                                                    <Text style={styles.metaPillText}>{label}</Text>
                                                  </View>
                                                ))}
                                              </View>
                                            ) : null}
                                          </View>
                                        );
                                      })
                                    )}
                                  </View>
                                ) : null}

                                {commentsExpanded ? (
                                  <View style={styles.commentsPanel}>
                                    {commentsLoading ? (
                                      <Text style={styles.commentInfoText}>Načítám komentáře...</Text>
                                    ) : commentsError ? (
                                      <Text style={styles.commentErrorText}>{commentsError}</Text>
                                    ) : comments.length === 0 ? (
                                      <Text style={styles.commentInfoText}>Zatím tu není žádný komentář.</Text>
                                    ) : (
                                      comments.map((comment) => (
                                        <View key={comment.id} style={styles.commentEntry}>
                                          <View style={styles.commentHeader}>
                                            <Text style={styles.commentAuthor}>
                                              {comment.username}
                                              {comment.verificationStatus === 'verified' ? ' · ověřený publisher' : ''}
                                            </Text>
                                            <Text style={styles.commentMeta}>
                                              {comment.createdAt ? formatCatalogTimestamp(comment.createdAt) : 'teď'}
                                            </Text>
                                          </View>
                                          <Text style={styles.commentBody}>{comment.comment}</Text>
                                        </View>
                                      ))
                                    )}

                                    <View style={styles.commentComposer}>
                                      <TextInput
                                        style={styles.commentInput}
                                        value={commentDraft}
                                        onChangeText={(value) => handleCommentDraftChange(bundle.id, value)}
                                        placeholder={
                                          accountConfigured
                                            ? 'Napište komentář k samotné cestě...'
                                            : 'Pro komentování se přihlaste ke svému sync účtu'
                                        }
                                        placeholderTextColor={colors.textMuted}
                                        multiline
                                        editable={accountConfigured && !commentSubmitting}
                                      />
                                      <TouchableOpacity
                                        style={[
                                          styles.commentSubmitButton,
                                          (!accountConfigured || commentSubmitting) && styles.actionButtonSecondaryDisabled,
                                        ]}
                                        disabled={!accountConfigured || commentSubmitting}
                                        onPress={() => handleSubmitComment(bundle)}
                                      >
                                        <Text
                                          style={[
                                            styles.commentSubmitButtonText,
                                            (!accountConfigured || commentSubmitting) && styles.actionButtonTextDisabled,
                                          ]}
                                        >
                                          {commentSubmitting ? 'Ukládám...' : 'Přidat komentář'}
                                        </Text>
                                      </TouchableOpacity>
                                    </View>
                                  </View>
                                ) : null}

                                {reportExpanded ? (
                                  <View style={styles.reportPanel}>
                                    <Text style={styles.reportTitle}>Nahlášení problému u veřejné cesty</Text>
                                    <Text style={styles.reportHint}>
                                      Tenhle tok je určený pro chybné, duplicitní nebo nevhodné veřejné záznamy.
                                    </Text>
                                    <View style={styles.reportReasonRow}>
                                      {REPORT_REASON_OPTIONS.map((option) => (
                                        <TouchableOpacity
                                          key={`${bundle.id}-${option.value}`}
                                          style={[
                                            styles.reportReasonChip,
                                            reportReason === option.value && styles.reportReasonChipActive,
                                          ]}
                                          onPress={() => handleReportReasonChange(bundle.id, option.value)}
                                          activeOpacity={0.85}
                                          disabled={reportSubmitting}
                                        >
                                          <Text
                                            style={[
                                              styles.reportReasonChipText,
                                              reportReason === option.value && styles.reportReasonChipTextActive,
                                            ]}
                                          >
                                            {option.label}
                                          </Text>
                                        </TouchableOpacity>
                                      ))}
                                    </View>
                                    <TextInput
                                      style={styles.reportInput}
                                      value={reportDraft}
                                      onChangeText={(value) => handleReportDraftChange(bundle.id, value)}
                                      placeholder={
                                        accountConfigured
                                          ? 'Volitelně doplňte detail, co je špatně...'
                                          : 'Pro nahlášení se přihlaste ke svému sync účtu'
                                      }
                                      placeholderTextColor={colors.textMuted}
                                      multiline
                                      editable={accountConfigured && !reportSubmitting}
                                    />
                                    <TouchableOpacity
                                      style={[
                                        styles.reportSubmitButton,
                                        (!accountConfigured || reportSubmitting) && styles.actionButtonSecondaryDisabled,
                                      ]}
                                      disabled={!accountConfigured || reportSubmitting}
                                      onPress={() => handleSubmitReport(bundle)}
                                    >
                                      <Text
                                        style={[
                                          styles.reportSubmitButtonText,
                                          (!accountConfigured || reportSubmitting) && styles.actionButtonTextDisabled,
                                        ]}
                                      >
                                        {reportSubmitting ? 'Odesílám...' : 'Odeslat nahlášení'}
                                      </Text>
                                    </TouchableOpacity>
                                  </View>
                                ) : null}

                                <TouchableOpacity
                                  style={[
                                    styles.editButton,
                                    downloading && styles.actionButtonDisabled,
                                  ]}
                                  disabled={downloading}
                                  onPress={() => handleOpenWorkingCopy(bundle)}
                                >
                                  <Text
                                    style={[
                                      styles.editButtonText,
                                      downloading && styles.actionButtonTextDisabled,
                                    ]}
                                  >
                                    {downloading
                                      ? downloaded
                                        ? 'Otevírám pracovní kopii...'
                                        : 'Zakládám pracovní kopii...'
                                      : downloaded
                                        ? 'Otevřít pracovní kopii'
                                        : 'Navrhnout úpravu'}
                                  </Text>
                                </TouchableOpacity>

                                {!downloaded ? (
                                  <TouchableOpacity
                                    style={[
                                      styles.downloadButton,
                                      downloading && styles.actionButtonSecondaryDisabled,
                                    ]}
                                    disabled={downloading}
                                    onPress={() => handleDownload(bundle)}
                                  >
                                    <Text
                                      style={[
                                        styles.downloadButtonText,
                                        downloading && styles.actionButtonTextDisabled,
                                      ]}
                                    >
                                      {downloading ? 'Pracuji...' : 'Jen stáhnout do aplikace'}
                                    </Text>
                                  </TouchableOpacity>
                                ) : null}
                              </View>
                            );
                          })}
                    </View>
                  ))}
            </View>
          ))
        )}
      </ScrollView>
    </View>
  );
}

function FilterChip({
  label,
  active,
  onPress,
  styles,
}: {
  label: string;
  active: boolean;
  onPress: () => void;
  styles: ReturnType<typeof createStyles>;
}) {
  return (
    <TouchableOpacity
      style={[styles.filterChip, active && styles.filterChipActive]}
      onPress={onPress}
      activeOpacity={0.85}
    >
      <Text style={[styles.filterChipText, active && styles.filterChipTextActive]}>{label}</Text>
    </TouchableOpacity>
  );
}

function countActiveFilters(filters: CatalogUiFilters): number {
  return [
    filters.queryText.trim() ? 1 : 0,
    filters.type ? 1 : 0,
    filters.gradeSystem ? 1 : 0,
    filters.hasDescription ? 1 : 0,
    filters.undownloadedOnly ? 1 : 0,
  ].reduce((sum, value) => sum + value, 0);
}

function buildAppliedFilterLabels(filters: CatalogUiFilters): string[] {
  const labels: string[] = [];

  if (filters.queryText.trim()) {
    labels.push(`Hledání: ${filters.queryText.trim()}`);
  }
  if (filters.type) {
    const typeLabel = ROUTE_TYPE_OPTIONS.find((option) => option.value === filters.type)?.label || filters.type;
    labels.push(`Typ: ${typeLabel}`);
  }
  if (filters.gradeSystem) {
    labels.push(`Systém: ${filters.gradeSystem}`);
  }
  if (filters.hasDescription) {
    labels.push('Jen s popisem');
  }
  if (filters.undownloadedOnly) {
    labels.push('Jen nové pro mě');
  }

  return labels;
}

function buildCatalogSummary(items: PublicRouteBundle[], localCatalogIds: Set<string>) {
  const areaKeys = new Set<string>();
  const locationKeys = new Set<string>();
  let newCount = 0;

  items.forEach((bundle) => {
    areaKeys.add(bundle.area?.id || bundle.area?.name || 'bez-oblasti');
    locationKeys.add(buildLocationGroupKey(bundle, bundle.area?.id || 'bez-oblasti', buildLocationGroupLabel(bundle)));
    if (!localCatalogIds.has(bundle.id)) {
      newCount += 1;
    }
  });

  return {
    routeCount: items.length,
    areaCount: areaKeys.size,
    locationCount: locationKeys.size,
    newCount,
  };
}

function buildSectionLocationLabel(bundle: PublicRouteBundle): string {
  const parts = [bundle.crag?.name, bundle.sector?.name].filter(
    (value): value is string => typeof value === 'string' && value.trim().length > 0
  );
  return parts.length > 0 ? parts.join(' > ') : 'Bez bližší lokace';
}

function groupCatalogByArea(items: PublicRouteBundle[]): Array<{
  key: string;
  label: string;
  totalCount: number;
  locations: Array<{ key: string; label: string; items: PublicRouteBundle[] }>;
}> {
  const sorted = [...items].sort((left, right) => {
    return [
      left.area?.name || 'Bez oblasti',
      left.crag?.name || '',
      left.sector?.name || '',
      left.route.name || '',
    ]
      .join('\u0000')
      .localeCompare(
        [
          right.area?.name || 'Bez oblasti',
          right.crag?.name || '',
          right.sector?.name || '',
          right.route.name || '',
        ].join('\u0000'),
        'cs'
      );
  });

  return sorted.reduce<Array<{
    key: string;
    label: string;
    totalCount: number;
    locations: Array<{ key: string; label: string; items: PublicRouteBundle[] }>;
  }>>((groups, item) => {
    const areaLabel = item.area?.name?.trim() || 'Bez oblasti';
    const areaKey = item.area?.id || `area-${areaLabel.toLowerCase()}`;
    const locationLabel = buildLocationGroupLabel(item);
    const locationKey = buildLocationGroupKey(item, areaKey, locationLabel);
    let areaGroup = groups[groups.length - 1];

    if (!areaGroup || areaGroup.key !== areaKey) {
      areaGroup = {
        key: areaKey,
        label: areaLabel,
        totalCount: 0,
        locations: [],
      };
      groups.push(areaGroup);
    }

    areaGroup.totalCount += 1;
    let locationGroup = areaGroup.locations[areaGroup.locations.length - 1];
    if (!locationGroup || locationGroup.key !== locationKey) {
      locationGroup = {
        key: locationKey,
        label: locationLabel,
        items: [],
      };
      areaGroup.locations.push(locationGroup);
    }

    locationGroup.items.push(item);
    return groups;
  }, []);
}

function buildLocationGroupLabel(bundle: PublicRouteBundle): string {
  const parts = [bundle.crag?.name, bundle.sector?.name].filter(
    (value): value is string => typeof value === 'string' && value.trim().length > 0
  );
  return parts.length > 0 ? parts.join(' > ') : 'Bez bližší lokace';
}

function buildLocationGroupKey(bundle: PublicRouteBundle, areaKey: string, locationLabel: string): string {
  return [
    areaKey,
    bundle.crag?.id || 'no-crag',
    bundle.sector?.id || 'no-sector',
    locationLabel.toLowerCase(),
  ].join('::');
}

function formatCatalogVersionAction(action: PublicRouteVersion['action']): string {
  switch (action) {
    case 'created':
      return 'Založení veřejné trasy';
    case 'updated':
      return 'Úprava veřejné trasy';
    case 'retired':
      return 'Retire';
    case 'reactivated':
      return 'Obnovení';
    case 'deleted':
      return 'Smazání';
    default:
      return action;
  }
}

function buildCatalogVersionActorLabel(version: PublicRouteVersion): string {
  if (version.actorAdminName || version.actorAdminId) {
    return `Moderátor: ${version.actorAdminName || version.actorAdminId}`;
  }
  if (version.actorUsername || version.actorUserId) {
    return `Publisher: ${version.actorUsername || version.actorUserId}`;
  }
  return '';
}

function formatCatalogTimestamp(value: string): string {
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? value : parsed.toLocaleString('cs-CZ');
}

function buildRouteQualityBadges(quality: PublicRouteQualityMetadata): Array<{
  label: string;
  tone: 'success' | 'warning' | 'primary';
}> {
  const badges: Array<{ label: string; tone: 'success' | 'warning' | 'primary' }> = [];
  const lastCheckAgeDays = calculateAgeInDays(quality.last_quality_check_at);

  if (quality.community_confirmation_count >= 1) {
    badges.push({ label: 'Potvrzeno komunitou', tone: 'success' });
  }
  if (quality.publisher_verification_status === 'verified') {
    badges.push({ label: 'Ověřený publisher', tone: 'primary' });
  }
  if (lastCheckAgeDays !== null && lastCheckAgeDays <= 120) {
    badges.push({ label: 'Nedávno upraveno', tone: 'success' });
  }
  if (
    badges.length === 0 ||
    lastCheckAgeDays === null ||
    lastCheckAgeDays > 365
  ) {
    badges.push({ label: 'Potřebuje kontrolu', tone: 'warning' });
  }

  return badges;
}

function buildRouteQualitySummary(quality: PublicRouteQualityMetadata): string {
  const parts: string[] = [];

  if (quality.community_confirmation_count > 0) {
    parts.push(
      quality.community_confirmation_count === 1
        ? '1 schválená komunitní úprava'
        : `${quality.community_confirmation_count} schválené komunitní úpravy`
    );
  } else if (quality.approved_edit_count > 0) {
    parts.push(
      quality.approved_edit_count === 1
        ? '1 schválená katalogová úprava'
        : `${quality.approved_edit_count} schválené katalogové úpravy`
    );
  }

  if (quality.last_quality_check_at) {
    parts.push(`poslední kontrola ${formatCatalogDateOnly(quality.last_quality_check_at)}`);
  }

  return parts.join(' · ');
}

function formatCommunityRatingMeta(averageRating: number | null, ratingCount: number): string {
  if (averageRating === null || ratingCount <= 0) {
    return 'Zatím bez hlasů';
  }

  const formattedAverage = Number.isInteger(averageRating) ? String(averageRating) : averageRating.toFixed(1);
  return `${formattedAverage}/5 · ${ratingCount} ${ratingCount === 1 ? 'hlas' : ratingCount < 5 ? 'hlasy' : 'hlasů'}`;
}

function calculateAgeInDays(value: string | null): number | null {
  if (!value) {
    return null;
  }

  const timestamp = new Date(value).getTime();
  if (Number.isNaN(timestamp)) {
    return null;
  }

  return Math.floor((Date.now() - timestamp) / (24 * 60 * 60 * 1000));
}

function formatCatalogDateOnly(value: string): string {
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? value : parsed.toLocaleDateString('cs-CZ');
}

function createStyles(colors: AppColors) {
  return StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  content: {
    padding: 16,
    paddingBottom: 32,
  },
  heroCard: {
    backgroundColor: colors.surface,
    borderRadius: 24,
    padding: 20,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: 16,
    shadowColor: colors.cardShadow,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.15,
    shadowRadius: 16,
    elevation: 5,
  },
  heroTitle: {
    fontSize: 20,
    fontWeight: '800',
    color: colors.text,
    letterSpacing: 0.3,
  },
  heroText: {
    marginTop: 8,
    fontSize: 14,
    lineHeight: 21,
    color: colors.textMuted,
  },
  heroMeta: {
    marginTop: 10,
    fontSize: 13,
    color: colors.primary,
    fontWeight: '600',
  },
  heroMetaRefreshing: {
    marginTop: 8,
    fontSize: 12,
    color: colors.textMuted,
    fontStyle: 'italic',
  },
  filterPanel: {
    backgroundColor: colors.surface,
    borderRadius: 20,
    padding: 18,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: 16,
    shadowColor: colors.cardShadow,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.1,
    shadowRadius: 12,
    elevation: 3,
  },
  filterPanelHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 12,
    marginBottom: 12,
  },
  filterPanelTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: colors.text,
  },
  filterPanelMeta: {
    fontSize: 12,
    color: colors.textMuted,
  },
  searchRow: {
    flexDirection: 'row',
    gap: 10,
    marginBottom: 14,
  },
  searchInput: {
    flex: 1,
    backgroundColor: colors.surfaceMuted,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderWidth: 1,
    borderColor: colors.border,
    color: colors.text,
  },
  searchButton: {
    paddingHorizontal: 16,
    borderRadius: 12,
    backgroundColor: colors.primary,
    justifyContent: 'center',
    alignItems: 'center',
  },
  searchButtonText: {
    color: colors.textOnDark,
    fontSize: 13,
    fontWeight: '700',
  },
  filterGroupLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.textMuted,
    marginBottom: 8,
    textTransform: 'uppercase',
    letterSpacing: 0.3,
  },
  filterChipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 14,
  },
  watchlistHint: {
    marginTop: -2,
    marginBottom: 12,
    fontSize: 12,
    lineHeight: 18,
    color: colors.textMuted,
  },
  filterChip: {
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 999,
    borderWidth: 1.5,
    borderColor: colors.border,
    backgroundColor: colors.surfaceMuted,
  },
  filterChipActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
    shadowColor: colors.primary,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 4,
    elevation: 2,
  },
  filterChipText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.textMuted,
    letterSpacing: 0.2,
  },
  filterChipTextActive: {
    color: colors.textOnDark,
  },
  filterActions: {
    flexDirection: 'row',
    gap: 10,
  },
  filterApplyButton: {
    flex: 1,
    borderRadius: 14,
    backgroundColor: colors.primary,
    alignItems: 'center',
    paddingVertical: 14,
    shadowColor: colors.primary,
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.25,
    shadowRadius: 6,
    elevation: 3,
  },
  filterApplyButtonText: {
    color: colors.textOnDark,
    fontSize: 13,
    fontWeight: '800',
  },
  filterResetButton: {
    borderRadius: 12,
    paddingHorizontal: 16,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceMuted,
    justifyContent: 'center',
    alignItems: 'center',
  },
  filterResetButtonText: {
    color: colors.text,
    fontSize: 13,
    fontWeight: '700',
  },
  summaryGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    marginBottom: 14,
  },
  summaryCard: {
    width: '48%',
    backgroundColor: colors.surface,
    borderRadius: 18,
    padding: 18,
    borderWidth: 1,
    borderColor: colors.border,
    shadowColor: colors.cardShadow,
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.1,
    shadowRadius: 8,
    elevation: 3,
  },
  summaryValue: {
    fontSize: 28,
    fontWeight: '800',
    color: colors.primary,
    letterSpacing: 0.5,
  },
  summaryLabel: {
    marginTop: 6,
    fontSize: 12,
    color: colors.textMuted,
    fontWeight: '500',
    letterSpacing: 0.2,
  },
  activeFiltersCard: {
    backgroundColor: colors.surface,
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: 14,
  },
  activeFiltersTitle: {
    fontSize: 13,
    fontWeight: '800',
    color: colors.text,
  },
  activeFilterBadgeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 10,
  },
  activeFilterBadge: {
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 6,
    backgroundColor: colors.primarySoft,
  },
  activeFilterBadgeText: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.primaryDark,
  },
  emptyState: {
    backgroundColor: colors.surface,
    borderRadius: 20,
    padding: 24,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
  },
  emptyStateText: {
    fontSize: 14,
    color: colors.textMuted,
    textAlign: 'center',
    lineHeight: 22,
  },
  loadingState: {
    gap: 16,
  },
  loadingStateTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: colors.text,
    textAlign: 'center',
  },
  loadingStateText: {
    fontSize: 14,
    color: colors.textMuted,
    textAlign: 'center',
    marginBottom: 8,
  },
  areaSection: {
    marginBottom: 14,
  },
  areaSectionHeader: {
    backgroundColor: colors.surfaceMuted,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: 10,
  },
  areaSectionTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: colors.text,
  },
  areaSectionMeta: {
    marginTop: 3,
    fontSize: 12,
    color: colors.textMuted,
  },
  locationSection: {
    marginLeft: 8,
    marginBottom: 10,
  },
  locationSectionHeader: {
    backgroundColor: colors.surface,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: 8,
  },
  locationSectionTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.text,
  },
  locationSectionMeta: {
    marginTop: 2,
    fontSize: 11,
    color: colors.textMuted,
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: 20,
    padding: 18,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: 14,
    shadowColor: colors.cardShadow,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.12,
    shadowRadius: 12,
    elevation: 4,
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 12,
  },
  cardHeaderCopy: {
    flex: 1,
  },
  cardName: {
    fontSize: 18,
    fontWeight: '800',
    color: colors.text,
    letterSpacing: 0.2,
  },
  cardLocation: {
    marginTop: 5,
    fontSize: 13,
    color: colors.textMuted,
    fontWeight: '500',
  },
  gradeBadge: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 12,
    backgroundColor: colors.primary,
    shadowColor: colors.primary,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.2,
    shadowRadius: 3,
    elevation: 2,
  },
  gradeText: {
    fontSize: 13,
    fontWeight: '800',
    color: colors.textOnDark,
    letterSpacing: 0.3,
  },
  statusBadgeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 10,
  },
  routeStateBadge: {
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  routeStateBadgeFresh: {
    backgroundColor: colors.primarySoft,
  },
  routeStateBadgeDownloaded: {
    backgroundColor: colors.surfaceMuted,
    borderWidth: 1,
    borderColor: colors.border,
  },
  routeStateBadgeText: {
    fontSize: 11,
    fontWeight: '800',
  },
  routeStateBadgeTextFresh: {
    color: colors.primaryDark,
  },
  routeStateBadgeTextDownloaded: {
    color: colors.textMuted,
  },
  routeInfoBadge: {
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 5,
    backgroundColor: colors.surfaceMuted,
    borderWidth: 1,
    borderColor: colors.border,
  },
  routeInfoBadgeRetired: {
    backgroundColor: colors.surfaceMuted,
    borderColor: colors.danger,
  },
  routeInfoBadgeSuccess: {
    backgroundColor: colors.surfaceMuted,
    borderColor: colors.success,
  },
  routeInfoBadgeWarning: {
    backgroundColor: colors.surfaceMuted,
    borderColor: colors.warning,
  },
  routeInfoBadgePrimary: {
    backgroundColor: colors.primarySoft,
    borderColor: colors.primary,
  },
  routeInfoBadgeText: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.textMuted,
  },
  routeInfoBadgeRetiredText: {
    color: colors.danger,
  },
  routeInfoBadgeSuccessText: {
    color: colors.success,
  },
  routeInfoBadgeWarningText: {
    color: colors.warning,
  },
  routeInfoBadgePrimaryText: {
    color: colors.primaryDark,
  },
  cardType: {
    marginTop: 10,
    fontSize: 12,
    color: colors.primaryDark,
    textTransform: 'capitalize',
  },
  qualitySummaryText: {
    marginTop: 6,
    fontSize: 12,
    lineHeight: 18,
    color: colors.textMuted,
  },
  communityRatingBlock: {
    marginTop: 10,
    padding: 12,
    borderRadius: 12,
    backgroundColor: colors.surfaceMuted,
    borderWidth: 1,
    borderColor: colors.border,
  },
  communityRatingHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 12,
    alignItems: 'center',
  },
  communityRatingTitle: {
    fontSize: 12,
    fontWeight: '800',
    color: colors.text,
  },
  communityRatingMeta: {
    flex: 1,
    textAlign: 'right',
    fontSize: 12,
    color: colors.textMuted,
  },
  communityRatingStarsRow: {
    marginTop: 8,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  communityRatingHint: {
    flex: 1,
    textAlign: 'right',
    fontSize: 11,
    color: colors.textMuted,
  },
  retiredNotice: {
    marginTop: 8,
    fontSize: 12,
    lineHeight: 18,
    color: colors.danger,
    fontWeight: '600',
  },
  cardDescription: {
    marginTop: 8,
    fontSize: 13,
    lineHeight: 19,
    color: colors.text,
  },
  cardSource: {
    marginTop: 8,
    fontSize: 12,
    color: colors.textMuted,
  },
  historyButton: {
    marginTop: 10,
    alignSelf: 'flex-start',
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: colors.surfaceMuted,
    borderWidth: 1,
    borderColor: colors.border,
  },
  historyButtonText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.primaryDark,
  },
  commentsButton: {
    marginTop: 10,
    alignSelf: 'flex-start',
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: colors.primarySoft,
    borderWidth: 1,
    borderColor: colors.primary,
  },
  commentsButtonText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.primaryDark,
  },
  reportButton: {
    marginTop: 10,
    alignSelf: 'flex-start',
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: colors.surfaceMuted,
    borderWidth: 1,
    borderColor: colors.danger,
  },
  reportButtonText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.danger,
  },
  historyPanel: {
    marginTop: 12,
    padding: 12,
    borderRadius: 12,
    backgroundColor: colors.surfaceMuted,
    borderWidth: 1,
    borderColor: colors.border,
    gap: 10,
  },
  historyEntry: {
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  historyEntryHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 12,
  },
  historyEntryTitle: {
    flex: 1,
    fontSize: 13,
    fontWeight: '800',
    color: colors.text,
  },
  historyEntryMeta: {
    marginTop: 4,
    fontSize: 11,
    color: colors.textMuted,
  },
  historyEntryReason: {
    marginTop: 6,
    fontSize: 12,
    lineHeight: 18,
    color: colors.text,
  },
  historyInfoText: {
    fontSize: 12,
    color: colors.textMuted,
  },
  historyErrorText: {
    fontSize: 12,
    color: colors.warning,
  },
  commentsPanel: {
    marginTop: 12,
    padding: 12,
    borderRadius: 12,
    backgroundColor: colors.surfaceMuted,
    borderWidth: 1,
    borderColor: colors.border,
    gap: 10,
  },
  commentEntry: {
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  commentHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 12,
  },
  commentAuthor: {
    flex: 1,
    fontSize: 12,
    fontWeight: '800',
    color: colors.text,
  },
  commentMeta: {
    fontSize: 11,
    color: colors.textMuted,
  },
  commentBody: {
    marginTop: 6,
    fontSize: 13,
    lineHeight: 19,
    color: colors.text,
  },
  commentInfoText: {
    fontSize: 12,
    color: colors.textMuted,
  },
  commentErrorText: {
    fontSize: 12,
    color: colors.warning,
  },
  commentComposer: {
    marginTop: 4,
    gap: 8,
  },
  commentInput: {
    minHeight: 82,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 13,
    color: colors.text,
    textAlignVertical: 'top',
  },
  commentSubmitButton: {
    alignSelf: 'flex-end',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 12,
    backgroundColor: colors.primary,
  },
  commentSubmitButtonText: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.textOnDark,
  },
  reportPanel: {
    marginTop: 12,
    padding: 12,
    borderRadius: 12,
    backgroundColor: colors.surfaceMuted,
    borderWidth: 1,
    borderColor: colors.danger,
    gap: 10,
  },
  reportTitle: {
    fontSize: 13,
    fontWeight: '800',
    color: colors.text,
  },
  reportHint: {
    fontSize: 12,
    lineHeight: 18,
    color: colors.textMuted,
  },
  reportReasonRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  reportReasonChip: {
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 6,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  reportReasonChipActive: {
    borderColor: colors.danger,
    backgroundColor: colors.surfaceMuted,
  },
  reportReasonChipText: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.textMuted,
  },
  reportReasonChipTextActive: {
    color: colors.danger,
  },
  reportInput: {
    minHeight: 82,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 13,
    color: colors.text,
    textAlignVertical: 'top',
  },
  reportSubmitButton: {
    alignSelf: 'flex-end',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 12,
    backgroundColor: colors.danger,
  },
  reportSubmitButtonText: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.textOnDark,
  },
  metaPillRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 10,
  },
  metaPill: {
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 5,
    backgroundColor: colors.surfaceMuted,
    borderWidth: 1,
    borderColor: colors.border,
  },
  metaPillText: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.primaryDark,
  },
  editButton: {
    marginTop: 16,
    paddingVertical: 16,
    borderRadius: 16,
    backgroundColor: colors.primary,
    alignItems: 'center',
    shadowColor: colors.primary,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 4,
  },
  editButtonText: {
    fontSize: 14,
    fontWeight: '800',
    color: colors.textOnDark,
    letterSpacing: 0.3,
  },
  actionButtonDisabled: {
    backgroundColor: colors.surfaceMuted,
  },
  actionButtonSecondaryDisabled: {
    backgroundColor: colors.surfaceMuted,
    borderColor: colors.border,
  },
  actionButtonTextDisabled: {
    color: colors.textMuted,
  },
  downloadButton: {
    marginTop: 12,
    paddingVertical: 12,
    borderRadius: 12,
    backgroundColor: colors.surfaceMuted,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
  },
  downloadButtonText: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.text,
  },
  });
}
