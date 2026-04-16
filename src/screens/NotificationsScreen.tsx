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
import { Notification } from '../types';
import { AppColors, useThemedStyles } from '../theme';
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
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.content}
      refreshControl={
        <RefreshControl refreshing={refreshing} onRefresh={handleRefresh} />
      }
    >
      <View style={styles.header}>
        <View style={styles.headerLeft}>
          <Text style={styles.title}>Notifikace</Text>
          {unreadCount > 0 && (
            <View style={styles.badge}>
              <Text style={styles.badgeText}>{unreadCount}</Text>
            </View>
          )}
        </View>
        <TouchableOpacity
          style={styles.settingsButton}
          onPress={handleOpenPreferences}
        >
          <Text style={styles.settingsButtonText}>Nastavení</Text>
        </TouchableOpacity>
      </View>

      {unreadCount > 0 && (
        <TouchableOpacity
          style={styles.markAllButton}
          onPress={handleMarkAllAsRead}
        >
          <Text style={styles.markAllButtonText}>
            Označit vše jako přečtené
          </Text>
        </TouchableOpacity>
      )}

      {notifications.length === 0 ? (
        <View style={styles.emptyState}>
          <Text style={styles.emptyIcon}>🔔</Text>
          <Text style={styles.emptyTitle}>Žádné notifikace</Text>
          <Text style={styles.emptySubtitle}>
            Až budou schváleny vaše návrhy nebo se objeví nové cesty ve
            sledovaných oblastech, uvidíte to tady.
          </Text>
        </View>
      ) : (
        <View style={styles.list}>
          {notifications.map((notification) => (
            <TouchableOpacity
              key={notification.id}
              style={[
                styles.card,
                !notification.read && styles.cardUnread,
              ]}
              onPress={() => handleNotificationPress(notification)}
              onLongPress={() => handleDelete(notification.id)}
              activeOpacity={0.8}
            >
              <View style={styles.cardHeader}>
                <Text style={styles.cardIcon}>
                  {getNotificationIcon(notification.type)}
                </Text>
                <View style={styles.cardHeaderText}>
                  <Text style={styles.cardTitle}>{notification.title}</Text>
                  <Text style={styles.cardTime}>
                    {formatNotificationTime(notification.createdAt)}
                  </Text>
                </View>
                {!notification.read && <View style={styles.unreadDot} />}
              </View>
              {notification.body && (
                <Text style={styles.cardBody} numberOfLines={3}>
                  {notification.body}
                </Text>
              )}
              {notification.payload?.routeName && (
                <Text style={styles.cardRoute}>
                  {notification.payload.routeName}
                </Text>
              )}
            </TouchableOpacity>
          ))}
        </View>
      )}

      <Text style={styles.hint}>
        Podržením notifikace ji smažete.
      </Text>
    </ScrollView>
  );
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
    header: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      marginBottom: 16,
    },
    headerLeft: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
    },
    title: {
      fontSize: 24,
      fontWeight: '800',
      color: colors.text,
    },
    badge: {
      backgroundColor: colors.accent,
      borderRadius: 999,
      paddingHorizontal: 8,
      paddingVertical: 4,
      minWidth: 24,
      alignItems: 'center',
    },
    badgeText: {
      fontSize: 12,
      fontWeight: '700',
      color: colors.textOnDark,
    },
    settingsButton: {
      paddingHorizontal: 14,
      paddingVertical: 8,
      borderRadius: 999,
      backgroundColor: colors.surfaceMuted,
      borderWidth: 1,
      borderColor: colors.border,
    },
    settingsButtonText: {
      fontSize: 13,
      fontWeight: '600',
      color: colors.primaryDark,
    },
    markAllButton: {
      marginBottom: 16,
      paddingVertical: 12,
      borderRadius: 10,
      backgroundColor: colors.surfaceMuted,
      borderWidth: 1,
      borderColor: colors.border,
      alignItems: 'center',
    },
    markAllButtonText: {
      fontSize: 13,
      fontWeight: '600',
      color: colors.text,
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
    list: {
      gap: 12,
    },
    card: {
      backgroundColor: colors.surface,
      borderRadius: 14,
      padding: 14,
      borderWidth: 1,
      borderColor: colors.border,
    },
    cardUnread: {
      backgroundColor: colors.primarySoft,
      borderColor: colors.primary,
    },
    cardHeader: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: 10,
    },
    cardIcon: {
      fontSize: 20,
      width: 28,
      textAlign: 'center',
    },
    cardHeaderText: {
      flex: 1,
    },
    cardTitle: {
      fontSize: 14,
      fontWeight: '700',
      color: colors.text,
    },
    cardTime: {
      fontSize: 12,
      color: colors.textMuted,
      marginTop: 2,
    },
    unreadDot: {
      width: 10,
      height: 10,
      borderRadius: 5,
      backgroundColor: colors.accent,
      marginTop: 4,
    },
    cardBody: {
      marginTop: 10,
      fontSize: 13,
      lineHeight: 19,
      color: colors.textMuted,
    },
    cardRoute: {
      marginTop: 8,
      fontSize: 12,
      fontWeight: '600',
      color: colors.primaryDark,
    },
    hint: {
      marginTop: 24,
      fontSize: 12,
      color: colors.textMuted,
      textAlign: 'center',
    },
  });
}
