import React, { useState, useCallback, useMemo } from 'react';
import { View, Text, StyleSheet, TextInput, TouchableOpacity, Linking } from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Notification } from '../types';
import { AppColors, useAppTheme, useThemedStyles } from '../theme';
import { radius, spacing, typography } from '../theme/tokens';
import { BottomSheet } from '../components/BottomSheet';
import { Button } from '../components/Button';
import { Chip, ChipRow } from '../components/Chip';
import { EmptyState } from '../components/EmptyState';
import { Icon } from '../components/Icon';
import { ListGroup, ListRow } from '../components/ListRow';
import { Screen, SectionHint, SectionLabel } from '../components/Screen';
import { SkeletonRowList } from '../components/Skeleton';
import { useModerator } from '../context/ModeratorContext';
import { UpdateAvailableBanner } from '../components/UpdateAvailableBanner';
import { useToast } from '../ui/toast';
import type { RootStackParamList } from '../navigation/AppNavigator';
import {
  fetchNotificationHistory,
  fetchUnreadCount,
  formatNotificationTime,
  getNotificationIcon,
  groupNotificationsByDay,
  markAllNotificationsAsRead,
  markNotificationAsClicked,
  setNotificationArchived,
  deleteNotification,
  NOTIFICATION_TYPE_LABELS,
  type NotificationHistoryFilters,
} from '../services/notificationService';

type StatusFilter = NonNullable<NotificationHistoryFilters['status']>;

const PAGE_SIZE = 30;

const STATUS_OPTIONS: Array<{ value: StatusFilter; label: string }> = [
  { value: 'inbox', label: 'Inbox' },
  { value: 'unread', label: 'Nepřečtené' },
  { value: 'archived', label: 'Archiv' },
  { value: 'all', label: 'Vše' },
];

/**
 * Notification center.
 *
 * Kromě inboxu umí i historii: filtr podle stavu a typu, hledání v textu,
 * seskupení podle dne a dotahování starších stránek. Archiv je oddělený od
 * inboxu, takže se přečtené věci dají uklidit bez mazání.
 */
export function NotificationsScreen() {
  const { colors } = useAppTheme();
  const styles = useThemedStyles(createStyles);
  const toast = useToast();
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();

  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [total, setTotal] = useState(0);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);

  const [status, setStatus] = useState<StatusFilter>('inbox');
  const [typeFilter, setTypeFilter] = useState<Notification['type'] | null>(null);
  const [search, setSearch] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');

  // Moderátorovi chodí do téže schránky upozornění na nové návrhy a reporty.
  // Server je umí oddělit, dosud se o to klient neprosil.
  const [audience, setAudience] = useState<'all' | 'user' | 'moderator'>('all');
  const { isModerator } = useModerator();
  const [typeSheetVisible, setTypeSheetVisible] = useState(false);
  const [actionTarget, setActionTarget] = useState<Notification | null>(null);

  const loadPage = useCallback(
    async (offset: number) => {
      const [page, count] = await Promise.all([
        fetchNotificationHistory({
          limit: PAGE_SIZE,
          offset,
          status,
          type: typeFilter,
          queryText: appliedSearch,
          audience,
        }),
        fetchUnreadCount(),
      ]);
      setTotal(page.total);
      setUnreadCount(count);
      return page.items;
    },
    [appliedSearch, audience, status, typeFilter]
  );

  const loadNotifications = useCallback(async () => {
    try {
      setNotifications(await loadPage(0));
    } catch (error) {
      toast.show({
        title: 'Chyba',
        message: error instanceof Error ? error.message : 'Nepodařilo se načíst notifikace',
        variant: 'error',
      });
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [loadPage, toast]);

  useFocusEffect(
    useCallback(() => {
      loadNotifications();
    }, [loadNotifications])
  );

  const handleRefresh = useCallback(() => {
    setRefreshing(true);
    loadNotifications();
  }, [loadNotifications]);

  const handleLoadMore = useCallback(async () => {
    setLoadingMore(true);
    try {
      const older = await loadPage(notifications.length);
      // Dedup podle id: mezi stránkami mohla přijít nová notifikace a posunout
      // offset, takže by se jinak jeden záznam zobrazil dvakrát.
      setNotifications((current) => {
        const seen = new Set(current.map((item) => item.id));
        return [...current, ...older.filter((item) => !seen.has(item.id))];
      });
    } catch (error) {
      toast.show({
        title: 'Chyba',
        message: error instanceof Error ? error.message : 'Nepodařilo se načíst starší notifikace',
        variant: 'error',
      });
    } finally {
      setLoadingMore(false);
    }
  }, [loadPage, notifications.length, toast]);

  const handleMarkAllAsRead = useCallback(async () => {
    try {
      await markAllNotificationsAsRead();
      await loadNotifications();
      toast.show({
        title: 'Hotovo',
        message: 'Všechny notifikace označeny jako přečtené',
        variant: 'success',
      });
    } catch (error) {
      toast.show({ title: 'Chyba', message: 'Nepodařilo se označit všechny', variant: 'error' });
    }
  }, [loadNotifications, toast]);

  const handleNotificationPress = useCallback(
    async (notification: Notification) => {
      try {
        const updated = await markNotificationAsClicked(notification.id);
        setNotifications((current) =>
          current.map((item) => (item.id === updated.id ? updated : item))
        );
        if (!notification.read) {
          setUnreadCount((current) => Math.max(0, current - 1));
        }
      } catch {
        // Audit kliknutí je doplňková informace; navigaci kvůli ní nebrzdíme.
      }

      if (notification.type === 'friend_added' || notification.type === 'session_invite') {
        // Pozvánka se přijímá na obrazovce Přátelé, kde je vidět i od koho je.
        navigation.navigate('Friends');
        return;
      }

      if (notification.payload?.catalogRouteId) {
        // Notifikace nese katalogové ID, ne lokální. Dřív se posílalo jako
        // `routeId`, takže se v telefonu nic nenašlo a detail zůstal prázdný.
        // Sjednocený detail si podle katalogového ID dohledá obojí.
        navigation.navigate('RouteDetail', {
          catalogRouteId: notification.payload.catalogRouteId,
        });
      }
    },
    [navigation]
  );

  const handleToggleArchive = useCallback(
    async (notification: Notification) => {
      const archiving = !notification.archivedAt;
      setActionTarget(null);
      try {
        const updated = await setNotificationArchived(notification.id, archiving);
        // V inboxu i v archivu záznam po přepnutí do filtru nepatří, takže
        // zmizí ze seznamu; ve "Vše" se jen aktualizuje.
        setNotifications((current) =>
          status === 'all'
            ? current.map((item) => (item.id === updated.id ? updated : item))
            : current.filter((item) => item.id !== updated.id)
        );
        setTotal((current) => (status === 'all' ? current : Math.max(0, current - 1)));
        toast.show({
          title: archiving ? 'Uklizeno do archivu' : 'Vráceno z archivu',
          message: archiving
            ? 'Notifikaci najdete ve filtru Archiv.'
            : 'Notifikace je zpátky v inboxu.',
          variant: 'info',
        });
      } catch (error) {
        toast.show({
          title: 'Chyba',
          message: error instanceof Error ? error.message : 'Archivace se nepovedla',
          variant: 'error',
        });
      }
    },
    [status, toast]
  );

  const handleDelete = useCallback(
    async (notification: Notification) => {
      setActionTarget(null);
      try {
        await deleteNotification(notification.id);
        setNotifications((current) => current.filter((item) => item.id !== notification.id));
        setTotal((current) => Math.max(0, current - 1));
        toast.show({ title: 'Smazáno', message: 'Notifikace byla odstraněna', variant: 'info' });
      } catch (error) {
        toast.show({
          title: 'Chyba',
          message: error instanceof Error ? error.message : 'Nepodařilo se smazat',
          variant: 'error',
        });
      }
    },
    [toast]
  );

  const handleApplySearch = useCallback(() => {
    setAppliedSearch(search);
  }, [search]);

  const handleClearFilters = useCallback(() => {
    setStatus('inbox');
    setTypeFilter(null);
    setSearch('');
    setAppliedSearch('');
  }, []);

  const groups = useMemo(() => groupNotificationsByDay(notifications), [notifications]);
  const hasMore = notifications.length < total;
  const filtersActive = status !== 'inbox' || typeFilter !== null || appliedSearch.trim().length > 0;

  if (loading) {
    return (
      <Screen>
        <SkeletonRowList rows={5} />
      </Screen>
    );
  }

  return (
    <Screen onRefresh={handleRefresh} refreshing={refreshing}>
      {/*
        Nová verze se hlásí tady, protože schránka je místo, kam se uživatel
        chodí dívat na zprávy. Není to vynucená aktualizace - jen informace,
        že něco vyšlo.
      */}
      <UpdateAvailableBanner onOpen={(url) => void Linking.openURL(url)} />

      {unreadCount > 0 ? (
        <ListGroup>
          <ListRow
            icon="check"
            title="Označit vše jako přečtené"
            subtitle={`${unreadCount} nepřečtených`}
            onPress={handleMarkAllAsRead}
            hideChevron
          />
        </ListGroup>
      ) : null}

      <View style={styles.filters}>
        <ChipRow>
          {STATUS_OPTIONS.map((option) => (
            <Chip
              key={option.value}
              label={option.label}
              active={status === option.value}
              onPress={() => setStatus(option.value)}
            />
          ))}
        </ChipRow>
        {isModerator ? (
          <ChipRow>
            <Chip label="Vše" active={audience === 'all'} onPress={() => setAudience('all')} />
            <Chip
              label="Moje"
              active={audience === 'user'}
              onPress={() => setAudience('user')}
            />
            <Chip
              label="Moderace"
              active={audience === 'moderator'}
              onPress={() => setAudience('moderator')}
            />
          </ChipRow>
        ) : null}
        <ChipRow>
          <Chip
            label={typeFilter ? NOTIFICATION_TYPE_LABELS[typeFilter] : 'Všechny typy'}
            active={typeFilter !== null}
            onPress={() => setTypeSheetVisible(true)}
          />
          {filtersActive ? <Chip label="Zrušit filtry" onPress={handleClearFilters} /> : null}
        </ChipRow>
        <View style={styles.searchRow}>
          <TextInput
            style={styles.searchInput}
            value={search}
            onChangeText={setSearch}
            placeholder="Hledat v notifikacích…"
            placeholderTextColor={colors.textMuted}
            returnKeyType="search"
            onSubmitEditing={handleApplySearch}
          />
          <Button title="Hledat" onPress={handleApplySearch} variant="secondary" />
        </View>
      </View>

      {notifications.length === 0 ? (
        <EmptyState
          icon="bell"
          title={filtersActive ? 'Nic neodpovídá filtru' : 'Žádné notifikace'}
          description={
            filtersActive
              ? 'Zkuste jiný stav, typ nebo hledaný text.'
              : 'Až budou schváleny vaše návrhy nebo se objeví nové cesty ve sledovaných oblastech, uvidíte to tady.'
          }
        />
      ) : (
        <>
          {groups.map((group) => (
            <View key={group.key}>
              <SectionLabel>{group.label}</SectionLabel>
              <View style={styles.list}>
                {group.items.map((notification) => (
                  <TouchableOpacity
                    key={notification.id}
                    style={[
                      styles.card,
                      !notification.read && styles.cardUnread,
                      notification.archivedAt ? styles.cardArchived : null,
                    ]}
                    onPress={() => handleNotificationPress(notification)}
                    onLongPress={() => setActionTarget(notification)}
                    activeOpacity={0.75}
                  >
                    <View style={styles.cardHeader}>
                      <Icon
                        name={getNotificationIcon(notification.type)}
                        size={20}
                        color={colors.primary}
                      />
                      <View style={styles.cardHeaderText}>
                        <Text style={styles.cardTitle} numberOfLines={1}>
                          {notification.title}
                        </Text>
                        <Text style={styles.cardTime}>
                          {formatNotificationTime(notification.createdAt)}
                          {notification.archivedAt ? ' · archiv' : ''}
                        </Text>
                      </View>
                      {!notification.read ? <View style={styles.unreadDot} /> : null}
                    </View>
                    {notification.body ? (
                      <Text style={styles.cardBody} numberOfLines={3}>
                        {notification.body}
                      </Text>
                    ) : null}
                    {notification.payload?.routeName ? (
                      <Text style={styles.cardRoute}>{notification.payload.routeName}</Text>
                    ) : null}
                  </TouchableOpacity>
                ))}
              </View>
            </View>
          ))}

          {hasMore ? (
            <Button
              title={loadingMore ? 'Načítám…' : 'Načíst starší'}
              onPress={handleLoadMore}
              variant="secondary"
              loading={loadingMore}
              disabled={loadingMore}
              fullWidth
            />
          ) : null}

          <SectionHint>
            {`Zobrazeno ${notifications.length} z ${total}. Podržením notifikace se otevřou akce.`}
          </SectionHint>
        </>
      )}

      <ListGroup>
        <ListRow
          icon="settings"
          title="Nastavení notifikací"
          subtitle="Typy zpráv a kanály doručení"
          onPress={() => navigation.navigate('NotificationPreferences')}
        />
      </ListGroup>

      <BottomSheet
        visible={typeSheetVisible}
        title="Typ notifikace"
        subtitle="Omezí seznam na jeden druh zprávy."
        onClose={() => setTypeSheetVisible(false)}
      >
        <ChipRow>
          <Chip
            label="Všechny typy"
            active={typeFilter === null}
            onPress={() => {
              setTypeFilter(null);
              setTypeSheetVisible(false);
            }}
          />
          {(Object.keys(NOTIFICATION_TYPE_LABELS) as Array<Notification['type']>).map((type) => (
            <Chip
              key={type}
              label={NOTIFICATION_TYPE_LABELS[type]}
              active={typeFilter === type}
              onPress={() => {
                setTypeFilter(type);
                setTypeSheetVisible(false);
              }}
            />
          ))}
        </ChipRow>
      </BottomSheet>

      <BottomSheet
        visible={actionTarget !== null}
        title={actionTarget?.title || 'Notifikace'}
        subtitle="Archiv notifikaci schová z inboxu, ale nechá ji v historii."
        onClose={() => setActionTarget(null)}
      >
        <ListGroup>
          <ListRow
            icon={actionTarget?.archivedAt ? 'sync' : 'check'}
            title={actionTarget?.archivedAt ? 'Vrátit z archivu' : 'Archivovat'}
            onPress={() => (actionTarget ? handleToggleArchive(actionTarget) : undefined)}
            hideChevron
          />
          <ListRow
            icon="close"
            title="Smazat"
            subtitle="Nenávratně, i z historie"
            onPress={() => (actionTarget ? handleDelete(actionTarget) : undefined)}
            destructive
            hideChevron
          />
        </ListGroup>
      </BottomSheet>
    </Screen>
  );
}

function createStyles(colors: AppColors) {
  return StyleSheet.create({
    filters: {
      gap: spacing.sm,
    },
    searchRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
    },
    searchInput: {
      flex: 1,
      backgroundColor: colors.surface,
      borderRadius: radius.control,
      borderWidth: 1,
      borderColor: colors.border,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.sm,
      fontSize: 14,
      color: colors.text,
    },
    list: {
      gap: spacing.sm,
    },
    card: {
      backgroundColor: colors.surface,
      borderRadius: radius.card,
      borderWidth: 1,
      borderColor: colors.border,
      padding: spacing.lg,
    },
    cardUnread: {
      borderColor: colors.primary,
      backgroundColor: colors.primarySoft,
    },
    cardArchived: {
      backgroundColor: colors.surfaceMuted,
    },
    cardHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
    },
    cardHeaderText: {
      flex: 1,
    },
    cardTitle: {
      ...typography.rowTitle,
      color: colors.text,
    },
    cardTime: {
      fontSize: 11,
      color: colors.textMuted,
      marginTop: 1,
    },
    unreadDot: {
      width: 8,
      height: 8,
      borderRadius: 4,
      backgroundColor: colors.primary,
    },
    cardBody: {
      ...typography.caption,
      color: colors.textMuted,
      lineHeight: 19,
      marginTop: spacing.sm,
    },
    cardRoute: {
      ...typography.caption,
      fontWeight: '700',
      color: colors.primaryDark,
      marginTop: spacing.sm,
    },
  });
}
