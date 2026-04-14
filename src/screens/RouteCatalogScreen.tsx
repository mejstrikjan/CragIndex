import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { getLocalCatalogRouteIds, getSyncAccount } from '../database/syncRepository';
import {
  downloadPublicRoute,
  fetchPublicRouteCatalog,
  fetchPublicRouteHistory,
  PublicCatalogFilters,
  PublicRouteVersion,
} from '../services/syncService';
import type { RootStackParamList } from '../navigation/AppNavigator';
import { GradeSystem, PublicRouteBundle, ROUTE_TYPE_OPTIONS, RouteType } from '../types';
import { AppColors, useAppTheme, useThemedStyles } from '../theme';
import { useToast } from '../ui/toast';

const GRADE_SYSTEM_OPTIONS: GradeSystem[] = ['French', 'Česká', 'UIAA', 'V-scale'];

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
  const [expandedAreas, setExpandedAreas] = useState<Record<string, boolean>>({});
  const [expandedLocations, setExpandedLocations] = useState<Record<string, boolean>>({});
  const [expandedHistories, setExpandedHistories] = useState<Record<string, boolean>>({});
  const [historyByRouteId, setHistoryByRouteId] = useState<Record<string, PublicRouteVersion[]>>({});
  const [historyLoadingByRouteId, setHistoryLoadingByRouteId] = useState<Record<string, boolean>>({});
  const [historyErrorByRouteId, setHistoryErrorByRouteId] = useState<Record<string, string>>({});

  const serverFilters = useMemo<PublicCatalogFilters>(() => ({
    queryText: appliedFilters.queryText.trim() || undefined,
    type: appliedFilters.type || null,
    gradeSystem: appliedFilters.gradeSystem || null,
    hasDescription: appliedFilters.hasDescription ? true : null,
  }), [appliedFilters.gradeSystem, appliedFilters.hasDescription, appliedFilters.queryText, appliedFilters.type]);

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

  const loadCatalog = useCallback(async () => {
    setLoading(true);
    try {
      const [catalogItems, routeIds, account] = await Promise.all([
        fetchPublicRouteCatalog(serverFilters),
        getLocalCatalogRouteIds(),
        getSyncAccount(),
      ]);

      setItems(catalogItems);
      setLocalCatalogIds(routeIds);
      setServerUrl(account.config.server_url);
      setAccountConfigured(account.isAuthenticated);
    } catch (error) {
      toast.show({ title: 'Katalog není dostupný', message: String(error), variant: 'error', durationMs: 5200 });
    } finally {
      setLoading(false);
    }
  }, [serverFilters, toast]);

  useFocusEffect(
    useCallback(() => {
      loadCatalog();
    }, [loadCatalog])
  );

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

  return (
    <View style={styles.container}>
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.heroCard}>
          <Text style={styles.heroTitle}>Otevřená databáze cest</Text>
          <Text style={styles.heroText}>
            Veřejné trasy ze sync serveru můžete nově filtrovat podle typu, systému obtížnosti a kvality
            popisu. Katalog zůstává seskupený podle oblastí a míst, takže se v něm dá rychleji orientovat
            i při větším objemu dat. Nově si z něj můžete rovnou založit pracovní kopii veřejné trasy a
            poslat později návrh její aktualizace. U jednotlivých tras je navíc vidět historie změn a
            retired stav, pokud už cesta není dál dostupná.
          </Text>
          <Text style={styles.heroMeta}>Server: {serverUrl || 'nenastaven'}</Text>
          <Text style={styles.heroMeta}>
            Sync účet: {accountConfigured ? 'přihlášený' : 'zatím nepřihlášený'}
          </Text>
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
          <View style={styles.emptyState}>
            <Text style={styles.emptyStateText}>Načítám veřejný katalog...</Text>
          </View>
        ) : visibleItems.length === 0 ? (
          <View style={styles.emptyState}>
            <Text style={styles.emptyStateText}>V katalogu teď nic neodpovídá hledání nebo aktivním filtrům.</Text>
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
                                </View>

                                <Text style={styles.cardType}>
                                  {bundle.route.type} · {bundle.route.grade_system || 'bez systému'}
                                </Text>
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
    borderRadius: 18,
    padding: 18,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: 16,
    shadowColor: colors.cardShadow,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.12,
    shadowRadius: 12,
    elevation: 4,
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
  filterPanel: {
    backgroundColor: colors.surface,
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: 14,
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
    borderRadius: 12,
    backgroundColor: colors.primary,
    alignItems: 'center',
    paddingVertical: 12,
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
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: colors.border,
    shadowColor: colors.cardShadow,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.08,
    shadowRadius: 6,
    elevation: 2,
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
    borderRadius: 14,
    padding: 18,
    borderWidth: 1,
    borderColor: colors.border,
  },
  emptyStateText: {
    fontSize: 14,
    color: colors.textMuted,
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
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: 14,
    shadowColor: colors.cardShadow,
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.1,
    shadowRadius: 8,
    elevation: 3,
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
  routeInfoBadgeText: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.textMuted,
  },
  routeInfoBadgeRetiredText: {
    color: colors.danger,
  },
  cardType: {
    marginTop: 10,
    fontSize: 12,
    color: colors.primaryDark,
    textTransform: 'capitalize',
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
    marginTop: 14,
    paddingVertical: 14,
    borderRadius: 14,
    backgroundColor: colors.primary,
    alignItems: 'center',
    shadowColor: colors.primary,
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.25,
    shadowRadius: 6,
    elevation: 3,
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
