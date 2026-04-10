import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { getLocalCatalogRouteIds, getSyncAccount } from '../database/syncRepository';
import { downloadPublicRoute, fetchPublicRouteCatalog } from '../services/syncService';
import { PublicRouteBundle } from '../types';
import { AppColors, useAppTheme, useThemedStyles } from '../theme';

export function RouteCatalogScreen() {
  const { colors } = useAppTheme();
  const styles = useThemedStyles(createStyles);
  const [search, setSearch] = useState('');
  const [items, setItems] = useState<PublicRouteBundle[]>([]);
  const [localCatalogIds, setLocalCatalogIds] = useState<Set<string>>(new Set());
  const [serverUrl, setServerUrl] = useState('');
  const [accountConfigured, setAccountConfigured] = useState(false);
  const [loading, setLoading] = useState(true);
  const [downloadingRouteId, setDownloadingRouteId] = useState<string | null>(null);
  const groupedAreas = useMemo(() => groupCatalogByArea(items), [items]);
  const [expandedAreas, setExpandedAreas] = useState<Record<string, boolean>>({});
  const [expandedLocations, setExpandedLocations] = useState<Record<string, boolean>>({});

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
        fetchPublicRouteCatalog(search),
        getLocalCatalogRouteIds(),
        getSyncAccount(),
      ]);

      setItems(catalogItems);
      setLocalCatalogIds(routeIds);
      setServerUrl(account.config.server_url);
      setAccountConfigured(account.isAuthenticated);
    } catch (error) {
      Alert.alert('Katalog není dostupný', String(error));
    } finally {
      setLoading(false);
    }
  }, [search]);

  useFocusEffect(
    useCallback(() => {
      loadCatalog();
    }, [loadCatalog])
  );

  const handleDownload = useCallback(async (bundle: PublicRouteBundle) => {
    setDownloadingRouteId(bundle.route.id);
    try {
      const result = await downloadPublicRoute(bundle, accountConfigured);
      if (result.alreadyPresent) {
        Alert.alert('Už staženo', 'Tato cesta už je v lokální databázi.');
        return;
      }

      setLocalCatalogIds((current) => new Set([...current, bundle.id]));

      if (result.syncSummary) {
        Alert.alert(
          result.linkedExisting ? 'Cesta propojena a synchronizována' : 'Cesta stažena a synchronizována',
          result.linkedExisting
            ? `Našli jsme stejnou lokální cestu a propojili ji s katalogem. Odesláno: ${result.syncSummary.pushed}, staženo zpět: ${result.syncSummary.upserted}.`
            : `Odesláno: ${result.syncSummary.pushed}, staženo zpět: ${result.syncSummary.upserted}.`
        );
      } else if (result.linkedExisting) {
        Alert.alert(
          'Cesta propojena s katalogem',
          'Našli jsme stejnou lokální cestu a místo duplikátu jsme ji rovnou napojili na otevřenou databázi.'
        );
      } else if (accountConfigured) {
        Alert.alert('Cesta stažena', 'Cesta byla uložená lokálně. Synchronizaci můžete spustit i později z profilu.');
      } else {
        Alert.alert('Cesta stažena', 'Cesta byla uložená lokálně. Pro sync mezi zařízeními si nejdřív nastavte sync účet v profilu.');
      }
    } catch (error) {
      Alert.alert('Stahování selhalo', String(error));
    } finally {
      setDownloadingRouteId(null);
    }
  }, [accountConfigured]);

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

  return (
    <View style={styles.container}>
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.heroCard}>
          <Text style={styles.heroTitle}>Otevřená databáze cest</Text>
          <Text style={styles.heroText}>
            Veřejné trasy ze sync serveru jsou seskupené podle oblastí a míst. Můžete si je stáhnout do lokální databáze a pak je případně dosynchronizovat pod svým účtem.
          </Text>
          <Text style={styles.heroMeta}>Server: {serverUrl || 'nenastaven'}</Text>
          <Text style={styles.heroMeta}>
            Sync účet: {accountConfigured ? 'přihlášený' : 'zatím nepřihlášený'}
          </Text>
        </View>

        <View style={styles.searchRow}>
          <TextInput
            style={styles.searchInput}
            value={search}
            onChangeText={setSearch}
            placeholder="Hledat v otevřené databázi..."
            placeholderTextColor={colors.textMuted}
            returnKeyType="search"
            onSubmitEditing={loadCatalog}
          />
          <TouchableOpacity style={styles.searchButton} onPress={loadCatalog}>
            <Text style={styles.searchButtonText}>Hledat</Text>
          </TouchableOpacity>
        </View>

        {loading ? (
          <View style={styles.emptyState}>
            <Text style={styles.emptyStateText}>Načítám veřejný katalog...</Text>
          </View>
        ) : items.length === 0 ? (
          <View style={styles.emptyState}>
            <Text style={styles.emptyStateText}>V katalogu zatím nic neodpovídá hledání.</Text>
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

                                <Text style={styles.cardType}>
                                  {bundle.route.type} · {bundle.route.grade_system}
                                </Text>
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
                                  style={[
                                    styles.downloadButton,
                                    (downloaded || downloading) && styles.downloadButtonDisabled,
                                  ]}
                                  disabled={downloaded || downloading}
                                  onPress={() => handleDownload(bundle)}
                                >
                                  <Text
                                    style={[
                                      styles.downloadButtonText,
                                      (downloaded || downloading) && styles.downloadButtonTextDisabled,
                                    ]}
                                  >
                                    {downloaded ? 'Už staženo' : downloading ? 'Stahuji...' : 'Stáhnout do aplikace'}
                                  </Text>
                                </TouchableOpacity>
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
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: 14,
  },
  heroTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: colors.text,
  },
  heroText: {
    marginTop: 6,
    fontSize: 13,
    lineHeight: 19,
    color: colors.textMuted,
  },
  heroMeta: {
    marginTop: 8,
    fontSize: 12,
    color: colors.primaryDark,
  },
  searchRow: {
    flexDirection: 'row',
    gap: 10,
    marginBottom: 14,
  },
  searchInput: {
    flex: 1,
    backgroundColor: colors.surface,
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
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: 12,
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
    fontSize: 17,
    fontWeight: '800',
    color: colors.text,
  },
  cardLocation: {
    marginTop: 4,
    fontSize: 12,
    color: colors.textMuted,
  },
  gradeBadge: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: colors.primarySoft,
  },
  gradeText: {
    fontSize: 12,
    fontWeight: '800',
    color: colors.primaryDark,
  },
  cardType: {
    marginTop: 10,
    fontSize: 12,
    color: colors.primaryDark,
    textTransform: 'capitalize',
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
  downloadButton: {
    marginTop: 12,
    paddingVertical: 12,
    borderRadius: 12,
    backgroundColor: colors.primary,
    alignItems: 'center',
  },
  downloadButtonDisabled: {
    backgroundColor: colors.surfaceMuted,
  },
  downloadButtonText: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.textOnDark,
  },
  downloadButtonTextDisabled: {
    color: colors.textMuted,
  },
  });
}
