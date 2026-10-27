import React, { useState, useCallback } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, ActivityIndicator } from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Notification } from '../types';
import { AppColors, useAppTheme, useThemedStyles } from '../theme';
import { radius, spacing, typography } from '../theme/tokens';
import { EmptyState } from '../components/EmptyState';
import { Icon } from '../components/Icon';
import { ListGroup, ListRow } from '../components/ListRow';
import { Screen, SectionHint } from '../components/Screen';
import { useToast } from '../ui/toast';
import {
  fetchNotifications,
  fetchUnreadCount,
  markNotificationAsRead,
  markAllNotificationsAsRead,
  deleteNotification,
  getNotificationIcon,
  formatNotificationTime,
} from '../services/notificationService';

type RootStackParamList = {
  RouteCatalog: undefined;
  RouteDetail: { routeId: string };
  NotificationPreferences: undefined;
};

export function NotificationsScreen() {
  const { colors } = useAppTheme();
  const styles = useThemedStyles(createStyles);
  const toast = useToast();
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();

  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const loadNotifications = useCallback(async () => {
    try {
      const [items, count] = await Promise.all([
        fetchNotifications({ limit: 50 }),
        fetchUnreadCount(),
      ]);
      setNotifications(items);
      setUnreadCount(count);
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
  }, [toast]);

  useFocusEffect(
    useCallback(() => {
      loadNotifications();
    }, [loadNotifications])
  );

  const handleRefresh = useCallback(() => {
    setRefreshing(true);
    loadNotifications();
  }, [loadNotifications]);

  const handleMarkAsRead = useCallback(
    async (notification: Notification) => {
      if (notification.read) return;

      try {
        const updated = await markNotificationAsRead(notification.id);
        setNotifications((prev) =>
          prev.map((n) => (n.id === updated.id ? updated : n))
        );
        setUnreadCount((prev) => Math.max(0, prev - 1));
      } catch (error) {
        toast.show({
          title: 'Chyba',
          message: 'Nepodařilo se označit jako přečtené',
          variant: 'error',
        });
      }
    },
    [toast]
  );

  const handleMarkAllAsRead = useCallback(async () => {
    try {
      await markAllNotificationsAsRead();
      setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
      setUnreadCount(0);
      toast.show({
        title: 'Hotovo',
        message: 'Všechny notifikace označeny jako přečtené',
        variant: 'success',
      });
    } catch (error) {
      toast.show({
        title: 'Chyba',
        message: 'Nepodařilo se označit všechny',
        variant: 'error',
      });
    }
  }, [toast]);

  const handleDelete = useCallback(
    async (notificationId: string) => {
      try {
        await deleteNotification(notificationId);
        setNotifications((prev) => prev.filter((n) => n.id !== notificationId));
        toast.show({
          title: 'Smazáno',
          message: 'Notifikace byla odstraněna',
          variant: 'info',
        });
      } catch (error) {
        toast.show({
          title: 'Chyba',
          message: 'Nepodařilo se smazat',
          variant: 'error',
        });
      }
    },
    [toast]
  );

  const handleNotificationPress = useCallback(
    (notification: Notification) => {
      handleMarkAsRead(notification);

      if (notification.payload?.catalogRouteId) {
        navigation.navigate('RouteDetail', {
          routeId: notification.payload.catalogRouteId,
        });
      }
    },
    [handleMarkAsRead, navigation]
  );

  const handleOpenPreferences = useCallback(() => {
    navigation.navigate('NotificationPreferences');
  }, [navigation]);

  if (loading) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="large" />
        <Text style={styles.loadingText}>Načítám notifikace...</Text>
      </View>
    );
  }

  return (
    <Screen onRefresh={handleRefresh} refreshing={refreshing}>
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

      {notifications.length === 0 ? (
        <EmptyState
          icon="bell"
          title="Žádné notifikace"
          description="Až budou schváleny vaše návrhy nebo se objeví nové cesty ve sledovaných oblastech, uvidíte to tady."
        />
      ) : (
        <>
          <View style={styles.list}>
            {notifications.map((notification) => (
              <TouchableOpacity
                key={notification.id}
                style={[styles.card, !notification.read && styles.cardUnread]}
                onPress={() => handleNotificationPress(notification)}
                onLongPress={() => handleDelete(notification.id)}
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
          <SectionHint>Podržením notifikace ji smažete.</SectionHint>
        </>
      )}

      <ListGroup>
        <ListRow
          icon="settings"
          title="Nastavení notifikací"
          subtitle="Typy zpráv a kanály doručení"
          onPress={handleOpenPreferences}
        />
      </ListGroup>
    </Screen>
  );
}

function createStyles(colors: AppColors) {
  return StyleSheet.create({
    loadingContainer: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      gap: spacing.md,
      backgroundColor: colors.background,
    },
    loadingText: {
      ...typography.caption,
      color: colors.textMuted,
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
      backgroundColor: colors.accent,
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
