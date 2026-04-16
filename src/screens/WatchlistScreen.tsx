import React, { useState, useCallback } from 'react';
import {
  ScrollView,
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  RefreshControl,
  ActivityIndicator,
} from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { WatchlistItem, WatchlistFeedItem, WatchlistEntityType } from '../types';
import { AppColors, useThemedStyles } from '../theme';
import { useToast } from '../ui/toast';
import {
  fetchWatchlistItems,
  fetchWatchlistFeed,
  removeFromWatchlist,
  formatNotificationTime,
} from '../services/notificationService';

type RootStackParamList = {
  RouteDetail: { routeId: string };
  RouteCatalog: undefined;
};

const ENTITY_TYPE_LABELS: Record<WatchlistEntityType, string> = {
  area: 'Oblast',
  crag: 'Skála',
  sector: 'Sektor',
  route: 'Cesta',
};

const ENTITY_TYPE_ICONS: Record<WatchlistEntityType, string> = {
  area: '🏔️',
  crag: '🧗',
  sector: '📍',
  route: '🛤️',
};

export function WatchlistScreen() {
  const styles = useThemedStyles(createStyles);
  const toast = useToast();
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();

  const [items, setItems] = useState<WatchlistItem[]>([]);
  const [feed, setFeed] = useState<WatchlistFeedItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [activeTab, setActiveTab] = useState<'feed' | 'list'>('feed');

  const loadData = useCallback(async () => {
    try {
      const [watchlistItems, feedItems] = await Promise.all([
        fetchWatchlistItems(),
        fetchWatchlistFeed({ limit: 30 }),
      ]);
      setItems(watchlistItems);
      setFeed(feedItems);
    } catch (error) {
      toast.show({
        title: 'Chyba',
        message: error instanceof Error ? error.message : 'Nepodařilo se načíst watchlist',
        variant: 'error',
      });
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [toast]);

  useFocusEffect(
    useCallback(() => {
      loadData();
    }, [loadData])
  );

  const handleRefresh = useCallback(() => {
    setRefreshing(true);
    loadData();
  }, [loadData]);

  const handleRemove = useCallback(
    async (item: WatchlistItem) => {
      try {
        await removeFromWatchlist(item.entityType, item.entityId);
        setItems((prev) => prev.filter((i) => i.id !== item.id));
        toast.show({
          title: 'Odebráno',
          message: `${ENTITY_TYPE_LABELS[item.entityType]} byla odebrána ze sledovaných`,
          variant: 'info',
        });
      } catch (error) {
        toast.show({
          title: 'Chyba',
          message: 'Nepodařilo se odebrat ze sledovaných',
          variant: 'error',
        });
      }
    },
    [toast]
  );

  const handleFeedItemPress = useCallback(
    (feedItem: WatchlistFeedItem) => {
      navigation.navigate('RouteDetail', { routeId: feedItem.catalogRouteId });
    },
    [navigation]
  );

  const groupedItems = items.reduce<Record<WatchlistEntityType, WatchlistItem[]>>(
    (acc, item) => {
      if (!acc[item.entityType]) {
        acc[item.entityType] = [];
      }
      acc[item.entityType].push(item);
      return acc;
    },
    { area: [], crag: [], sector: [], route: [] }
  );

  if (loading) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="large" />
        <Text style={styles.loadingText}>Načítám sledované...</Text>
      </View>
    );
  }

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.content}
      refreshControl={
        <RefreshControl refreshing={refreshing} onRefresh={handleRefresh} />
      }
    >
      <Text style={styles.title}>Sledované</Text>
      <Text style={styles.subtitle}>
        Oblasti, skály, sektory a cesty, které sledujete. Budete dostávat notifikace o změnách.
      </Text>

      <View style={styles.tabs}>
        <TouchableOpacity
          style={[styles.tab, activeTab === 'feed' && styles.tabActive]}
          onPress={() => setActiveTab('feed')}
        >
          <Text style={[styles.tabText, activeTab === 'feed' && styles.tabTextActive]}>
            Feed ({feed.length})
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.tab, activeTab === 'list' && styles.tabActive]}
          onPress={() => setActiveTab('list')}
        >
          <Text style={[styles.tabText, activeTab === 'list' && styles.tabTextActive]}>
            Seznam ({items.length})
          </Text>
        </TouchableOpacity>
      </View>

      {activeTab === 'feed' ? (
        <View style={styles.feedList}>
          {feed.length === 0 ? (
            <View style={styles.emptyState}>
              <Text style={styles.emptyIcon}>📭</Text>
              <Text style={styles.emptyTitle}>Žádné novinky</Text>
              <Text style={styles.emptySubtitle}>
                Přidejte si oblasti, skály nebo cesty do sledovaných a uvidíte zde změny.
              </Text>
            </View>
          ) : (
            feed.map((feedItem) => (
              <TouchableOpacity
                key={feedItem.id}
                style={styles.feedCard}
                onPress={() => handleFeedItemPress(feedItem)}
                activeOpacity={0.8}
              >
                <View style={styles.feedHeader}>
                  <Text style={styles.feedAction}>{formatAction(feedItem.action)}</Text>
                  <Text style={styles.feedTime}>
                    {formatNotificationTime(feedItem.createdAt)}
                  </Text>
                </View>
                <Text style={styles.feedRouteName}>{feedItem.routeName}</Text>
                <Text style={styles.feedAreaName}>{feedItem.areaName}</Text>
              </TouchableOpacity>
            ))
          )}
        </View>
      ) : (
        <View style={styles.itemList}>
          {items.length === 0 ? (
            <View style={styles.emptyState}>
              <Text style={styles.emptyIcon}>👀</Text>
              <Text style={styles.emptyTitle}>Nic nesledujete</Text>
              <Text style={styles.emptySubtitle}>
                V katalogu můžete přidat oblasti nebo cesty do sledovaných.
              </Text>
            </View>
          ) : (
            (['area', 'crag', 'sector', 'route'] as WatchlistEntityType[]).map((type) => {
              const typeItems = groupedItems[type];
              if (typeItems.length === 0) return null;
              return (
                <View key={type} style={styles.section}>
                  <View style={styles.sectionHeader}>
                    <Text style={styles.sectionIcon}>{ENTITY_TYPE_ICONS[type]}</Text>
                    <Text style={styles.sectionTitle}>
                      {ENTITY_TYPE_LABELS[type]} ({typeItems.length})
                    </Text>
                  </View>
                  {typeItems.map((item) => (
                    <View key={item.id} style={styles.itemCard}>
                      <View style={styles.itemInfo}>
                        <Text style={styles.itemId}>{item.entityId}</Text>
                        <Text style={styles.itemDate}>
                          Sledováno od {formatNotificationTime(item.createdAt)}
                        </Text>
                      </View>
                      <TouchableOpacity
                        style={styles.removeButton}
                        onPress={() => handleRemove(item)}
                      >
                        <Text style={styles.removeButtonText}>Odebrat</Text>
                      </TouchableOpacity>
                    </View>
                  ))}
                </View>
              );
            })
          )}
        </View>
      )}
    </ScrollView>
  );
}

function formatAction(action: WatchlistFeedItem['action']): string {
  switch (action) {
    case 'created':
      return '🆕 Nová cesta';
    case 'updated':
      return '✏️ Aktualizováno';
    case 'retired':
      return '🛑 Označeno jako retired';
    case 'reactivated':
      return '✅ Reaktivováno';
    case 'deleted':
      return '🗑️ Smazáno';
    default:
      return '🔄 Změna';
  }
}

function createStyles(colors: AppColors) {
  return StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: colors.background,
    },
    content: {
      padding: 16,
      paddingBottom: 40,
    },
    loadingContainer: {
      flex: 1,
      justifyContent: 'center',
      alignItems: 'center',
      backgroundColor: colors.background,
    },
    loadingText: {
      marginTop: 12,
      fontSize: 14,
      color: colors.textMuted,
    },
    title: {
      fontSize: 24,
      fontWeight: '800',
      color: colors.text,
    },
    subtitle: {
      marginTop: 8,
      fontSize: 14,
      color: colors.textMuted,
      lineHeight: 20,
      marginBottom: 20,
    },
    tabs: {
      flexDirection: 'row',
      gap: 8,
      marginBottom: 20,
    },
    tab: {
      flex: 1,
      paddingVertical: 12,
      borderRadius: 10,
      backgroundColor: colors.surfaceMuted,
      borderWidth: 1,
      borderColor: colors.border,
      alignItems: 'center',
    },
    tabActive: {
      backgroundColor: colors.primary,
      borderColor: colors.primary,
    },
    tabText: {
      fontSize: 14,
      fontWeight: '600',
      color: colors.text,
    },
    tabTextActive: {
      color: colors.textOnDark,
    },
    feedList: {
      gap: 12,
    },
    feedCard: {
      backgroundColor: colors.surface,
      borderRadius: 14,
      padding: 14,
      borderWidth: 1,
      borderColor: colors.border,
    },
    feedHeader: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      marginBottom: 8,
    },
    feedAction: {
      fontSize: 13,
      fontWeight: '600',
      color: colors.primaryDark,
    },
    feedTime: {
      fontSize: 12,
      color: colors.textMuted,
    },
    feedRouteName: {
      fontSize: 15,
      fontWeight: '700',
      color: colors.text,
    },
    feedAreaName: {
      marginTop: 4,
      fontSize: 13,
      color: colors.textMuted,
    },
    itemList: {
      gap: 16,
    },
    section: {
      gap: 8,
    },
    sectionHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      marginBottom: 4,
    },
    sectionIcon: {
      fontSize: 18,
    },
    sectionTitle: {
      fontSize: 16,
      fontWeight: '700',
      color: colors.text,
    },
    itemCard: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      backgroundColor: colors.surface,
      borderRadius: 12,
      padding: 12,
      borderWidth: 1,
      borderColor: colors.border,
    },
    itemInfo: {
      flex: 1,
      marginRight: 12,
    },
    itemId: {
      fontSize: 14,
      fontWeight: '600',
      color: colors.text,
    },
    itemDate: {
      marginTop: 4,
      fontSize: 12,
      color: colors.textMuted,
    },
    removeButton: {
      paddingHorizontal: 12,
      paddingVertical: 8,
      borderRadius: 8,
      backgroundColor: colors.surfaceMuted,
      borderWidth: 1,
      borderColor: colors.border,
    },
    removeButtonText: {
      fontSize: 12,
      fontWeight: '600',
      color: colors.accent,
    },
    emptyState: {
      alignItems: 'center',
      paddingVertical: 48,
    },
    emptyIcon: {
      fontSize: 48,
      marginBottom: 16,
    },
    emptyTitle: {
      fontSize: 18,
      fontWeight: '700',
      color: colors.text,
      marginBottom: 8,
    },
    emptySubtitle: {
      fontSize: 14,
      color: colors.textMuted,
      textAlign: 'center',
      lineHeight: 20,
      paddingHorizontal: 24,
    },
  });
}
