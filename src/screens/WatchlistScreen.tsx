import React, { useState, useCallback } from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { WatchlistItem, WatchlistFeedItem, WatchlistEntityType } from '../types';
import { AppColors, useAppTheme, useThemedStyles } from '../theme';
import { radius, spacing, typography } from '../theme/tokens';
import { EmptyState } from '../components/EmptyState';
import { Icon, IconName } from '../components/Icon';
import { ListGroup, ListRow } from '../components/ListRow';
import { Screen, SectionLabel } from '../components/Screen';
import { SkeletonRowList } from '../components/Skeleton';
import { SegmentedControl } from '../components/Chip';
import { useToast } from '../ui/toast';
import { getRouteByCatalogRouteId } from '../database/routeRepository';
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

const ENTITY_TYPE_ICONS: Record<WatchlistEntityType, IconName> = {
  area: 'routes',
  crag: 'boulder',
  sector: 'pin',
  route: 'bolt',
};

export function WatchlistScreen() {
  const { colors } = useAppTheme();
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

  /**
   * Otevření novinky ze sledovaných.
   *
   * Feed nese katalogové ID, ne lokální, takže se nejdřív musí dohledat
   * stažená kopie. Dřív se katalogové ID posílalo přímo do detailu vlastní
   * cesty, kde se nenašlo nic a obrazovka zůstala prázdná.
   */
  const handleFeedItemPress = useCallback(
    (feedItem: WatchlistFeedItem) => {
      void (async () => {
        const local = await getRouteByCatalogRouteId(feedItem.catalogRouteId);
        if (local) {
          navigation.navigate('RouteDetail', { routeId: local.id });
          return;
        }

        toast.show({
          title: 'Cestu nemáte u sebe',
          message: 'Najdete ji ve veřejném katalogu a odtud se dá stáhnout.',
        });
        navigation.navigate('RouteCatalog');
      })();
    },
    [navigation, toast]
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
      <Screen>
        <SkeletonRowList rows={4} />
      </Screen>
    );
  }

  return (
    <Screen onRefresh={handleRefresh} refreshing={refreshing}>
      <SegmentedControl
        options={[
          { value: 'feed', label: `Novinky (${feed.length})` },
          { value: 'list', label: `Sleduji (${items.length})` },
        ]}
        value={activeTab}
        onChange={setActiveTab}
      />

      {activeTab === 'feed' ? (
        feed.length === 0 ? (
          <EmptyState
            icon="bell"
            title="Žádné novinky"
            description="Až se ve sledovaných oblastech objeví nová cesta, uvidíte ji tady."
          />
        ) : (
          <View style={styles.feedList}>
            {feed.map((feedItem) => (
              <TouchableOpacity
                key={feedItem.id}
                style={styles.feedCard}
                onPress={() => handleFeedItemPress(feedItem)}
                activeOpacity={0.75}
              >
                <View style={styles.feedHeader}>
                  <View style={styles.feedActionRow}>
                    <Icon name={getActionIcon(feedItem.action)} size={14} color={colors.primary} />
                    <Text style={styles.feedAction}>{formatAction(feedItem.action)}</Text>
                  </View>
                  <Text style={styles.feedTime}>{formatNotificationTime(feedItem.createdAt)}</Text>
                </View>
                <Text style={styles.feedRouteName} numberOfLines={1}>
                  {feedItem.routeName}
                </Text>
                <Text style={styles.feedAreaName} numberOfLines={1}>
                  {feedItem.areaName}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
        )
      ) : items.length === 0 ? (
        <EmptyState
          icon="eye"
          title="Nic nesledujete"
          description="Sledované oblasti a cesty si přidáte z katalogu."
        />
      ) : (
        (Object.keys(groupedItems) as WatchlistEntityType[])
          .filter((type) => groupedItems[type].length > 0)
          .map((type) => (
            <View key={type} style={styles.group}>
              <SectionLabel>
                {`${ENTITY_TYPE_LABELS[type]} (${groupedItems[type].length})`}
              </SectionLabel>
              <ListGroup>
                {groupedItems[type].map((item) => (
                  <ListRow
                    key={item.id}
                    icon={ENTITY_TYPE_ICONS[type]}
                    title={item.entityId}
                    subtitle={`Sledováno od ${formatNotificationTime(item.createdAt)}`}
                    value="Odebrat"
                    onPress={() => handleRemove(item)}
                    hideChevron
                    destructive
                  />
                ))}
              </ListGroup>
            </View>
          ))
      )}
    </Screen>
  );
}

/** Popisek události z feedu sledovaných entit. */
function formatAction(action: WatchlistFeedItem['action']): string {
  switch (action) {
    case 'created':
      return 'Nová cesta';
    case 'updated':
      return 'Aktualizováno';
    case 'retired':
      return 'Retired';
    case 'reactivated':
      return 'Reaktivováno';
    case 'deleted':
      return 'Smazáno';
    default:
      return 'Změna';
  }
}

/** Ikona k události z feedu. */
function getActionIcon(action: WatchlistFeedItem['action']): IconName {
  switch (action) {
    case 'created':
      return 'plus';
    case 'updated':
      return 'pencil';
    case 'retired':
      return 'ban';
    case 'reactivated':
      return 'check';
    case 'deleted':
      return 'trash';
    default:
      return 'sync';
  }
}

function createStyles(colors: AppColors) {
  return StyleSheet.create({
    feedList: {
      gap: spacing.sm,
    },
    feedCard: {
      backgroundColor: colors.surface,
      borderRadius: radius.card,
      borderWidth: 1,
      borderColor: colors.border,
      padding: spacing.lg,
    },
    feedHeader: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'baseline',
      gap: spacing.sm,
    },
    feedActionRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.xs,
    },
    feedAction: {
      ...typography.caption,
      fontWeight: '700',
      color: colors.primary,
    },
    feedTime: {
      fontSize: 11,
      color: colors.textMuted,
    },
    feedRouteName: {
      ...typography.rowTitle,
      color: colors.text,
      marginTop: spacing.sm,
    },
    feedAreaName: {
      ...typography.caption,
      color: colors.textMuted,
      marginTop: 1,
    },
    group: {
      gap: spacing.lg,
    },
  });
}
