import React, { useCallback, useState } from 'react';
import { Alert, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { getLocalRouteIds, getSyncAccount } from '../database/syncRepository';
import { downloadPublicRoute, fetchPublicRouteCatalog } from '../services/syncService';
import { PublicRouteBundle } from '../types';
import { AppColors, useAppTheme, useThemedStyles } from '../theme';

export function RouteCatalogScreen() {
  const { colors } = useAppTheme();
  const styles = useThemedStyles(createStyles);
  const [search, setSearch] = useState('');
  const [items, setItems] = useState<PublicRouteBundle[]>([]);
  const [localRouteIds, setLocalRouteIds] = useState<Set<string>>(new Set());
  const [serverUrl, setServerUrl] = useState('');
  const [accountConfigured, setAccountConfigured] = useState(false);
  const [loading, setLoading] = useState(true);
  const [downloadingRouteId, setDownloadingRouteId] = useState<string | null>(null);

  const loadCatalog = useCallback(async () => {
    setLoading(true);
    try {
      const [catalogItems, routeIds, account] = await Promise.all([
        fetchPublicRouteCatalog(search),
        getLocalRouteIds(),
        getSyncAccount(),
      ]);

      setItems(catalogItems);
      setLocalRouteIds(routeIds);
      setServerUrl(account.config.server_url);
      setAccountConfigured(Boolean(account.profile));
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

      setLocalRouteIds((current) => new Set([...current, bundle.route.id]));

      if (result.syncSummary) {
        Alert.alert(
          'Cesta stažena a synchronizována',
          `Odesláno: ${result.syncSummary.pushed}, staženo zpět: ${result.syncSummary.upserted}.`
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

  return (
    <View style={styles.container}>
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.heroCard}>
          <Text style={styles.heroTitle}>Otevřená databáze cest</Text>
          <Text style={styles.heroText}>
            Veřejné trasy ze sync serveru si můžete stáhnout do lokální databáze a pak je případně dosynchronizovat pod svým účtem.
          </Text>
          <Text style={styles.heroMeta}>Server: {serverUrl || 'nenastaven'}</Text>
          <Text style={styles.heroMeta}>
            Sync účet: {accountConfigured ? 'nastavený' : 'zatím nenastavený'}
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
          items.map((bundle) => {
            const downloaded = localRouteIds.has(bundle.route.id);
            const downloading = downloadingRouteId === bundle.route.id;

            return (
              <View key={bundle.id} style={styles.card}>
                <View style={styles.cardHeader}>
                  <View style={styles.cardHeaderCopy}>
                    <Text style={styles.cardName}>{bundle.route.name}</Text>
                    <Text style={styles.cardLocation}>{buildLocationLabel(bundle)}</Text>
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
                <Text style={styles.cardSource}>Zdroj: {bundle.source}</Text>

                <TouchableOpacity
                  style={[
                    styles.downloadButton,
                    (downloaded || downloading) && styles.downloadButtonDisabled,
                  ]}
                  disabled={downloaded || downloading}
                  onPress={() => handleDownload(bundle)}
                >
                  <Text style={styles.downloadButtonText}>
                    {downloaded ? 'Už staženo' : downloading ? 'Stahuji...' : 'Stáhnout do aplikace'}
                  </Text>
                </TouchableOpacity>
              </View>
            );
          })
        )}
      </ScrollView>
    </View>
  );
}

function buildLocationLabel(bundle: PublicRouteBundle): string {
  const parts = [bundle.area?.name, bundle.crag?.name, bundle.sector?.name].filter(
    (value): value is string => typeof value === 'string' && value.trim().length > 0
  );
  return parts.length > 0 ? parts.join(' > ') : 'Bez lokace';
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
  });
}
