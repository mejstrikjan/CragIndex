import React, { useCallback, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import {
  countUnreadModerationNotifications,
  getModerationNotifications,
  markAllModerationNotificationsRead,
} from '../database/moderationNotificationRepository';
import { getAllRoutes } from '../database/routeRepository';
import { getSyncAccount, refreshSyncSession } from '../database/syncRepository';
import { publishAllRoutesToCatalog, SKIP_REASON_LABELS } from '../services/syncService';
import { ModerationNotification } from '../types';
import type { RootStackParamList } from '../navigation/AppNavigator';
import { AppColors, useAppTheme, useThemedStyles } from '../theme';
import { radius, spacing, typography } from '../theme/tokens';
import { formatRouteCount } from '../utils/plural';
import { Screen, SectionHint, SectionLabel } from '../components/Screen';
import { StatGrid } from '../components/StatGrid';
import { Button } from '../components/Button';
import { ListGroup, ListRow } from '../components/ListRow';
import { useToast } from '../ui/toast';
import { formatTimestamp } from '../utils/activity';
import {
  hasChangesRequestedPublishSubmission,
  hasPendingPublishSubmission,
  hasRejectedPublishSubmission,
  routeNeedsPublishRefresh,
} from '../utils/publishState';

/**
 * Zveřejňování a review. Spojuje hromadné zveřejnění s přehledem stavů
 * moderace; obojí dřív bylo v profilu, kde moderation inbox navíc
 * duplikoval samostatnou obrazovku notifikací.
 */
export function PublishingScreen() {
  const { colors } = useAppTheme();
  const styles = useThemedStyles(createStyles);
  const toast = useToast();
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const [refreshing, setRefreshing] = useState(false);
  const [publishing, setPublishing] = useState(false);
  // `null` = ještě nevíme. Dokud se stav nenačte, nesmí se ukázat varování
  // „vyžaduje přihlášený účet" - testerům naskočilo i přihlášeným.
  const [authenticated, setAuthenticated] = useState<boolean | null>(null);
  const [routeStats, setRouteStats] = useState({ total: 0, published: 0, pendingUpdate: 0 });
  const [summary, setSummary] = useState({ pending: 0, changesRequested: 0, rejected: 0, approved: 0 });
  const [notifications, setNotifications] = useState<ModerationNotification[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);

  /**
   * Ověření účtu se serverem běží zvlášť a na nic nečeká. Dřív sedělo v
   * jednom `Promise.all` s lokálními daty, takže celá obrazovka čekala na
   * síť (a při výpadku se nenačetla vůbec).
   */
  const verifyAccount = useCallback(async () => {
    try {
      const account = await refreshSyncSession();
      setAuthenticated(account.isAuthenticated);
    } catch {
      // Bez sítě platí lokálně uložený stav z `loadData`.
    }
  }, []);

  const loadData = useCallback(async () => {
    const [routes, account, moderationNotifications, unread] = await Promise.all([
      getAllRoutes(),
      getSyncAccount(),
      getModerationNotifications(),
      countUnreadModerationNotifications(),
    ]);

    setRouteStats({
      total: routes.length,
      published: routes.filter((route) => route.published_to_catalog).length,
      pendingUpdate: routes.filter((route) => routeNeedsPublishRefresh(route)).length,
    });
    setSummary({
      pending: routes.filter((route) => hasPendingPublishSubmission(route)).length,
      changesRequested: routes.filter((route) => hasChangesRequestedPublishSubmission(route)).length,
      rejected: routes.filter((route) => hasRejectedPublishSubmission(route)).length,
      approved: routes.filter((route) => route.publish_submission_status === 'approved').length,
    });
    setAuthenticated(account.isAuthenticated);
    setNotifications(moderationNotifications);
    setUnreadCount(unread);
  }, []);

  useFocusEffect(
    useCallback(() => {
      void loadData().catch((error) => console.warn('Zveřejňování se nenačetlo', error));
      void verifyAccount();
    }, [loadData, verifyAccount])
  );

  const handleRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await Promise.all([loadData(), verifyAccount()]);
    } finally {
      setRefreshing(false);
    }
  }, [loadData]);

  const handlePublishAll = useCallback(async () => {
    setPublishing(true);
    try {
      const result = await publishAllRoutesToCatalog();
      await loadData();

      const lines = [
        `Nově zveřejněno: ${result.created}`,
        `Aktualizováno: ${result.updated}`,
        `Odesláno ke schválení: ${result.submitted}`,
      ];

      if (result.skipped > 0) {
        lines.push(`Přeskočeno: ${result.skipped}`);

        // Jmenovitý rozpis, ne jen číslo - uživatel musí poznat, kterých cest
        // se to týká, jinak s tím nemůže nic udělat.
        const byReason = new Map<string, string[]>();
        for (const item of result.skippedRoutes) {
          const label = SKIP_REASON_LABELS[item.reason];
          byReason.set(label, [...(byReason.get(label) ?? []), item.routeName]);
        }

        for (const [label, names] of byReason) {
          const shown = names.slice(0, 4).join(', ');
          const rest = names.length > 4 ? ` a ${names.length - 4} dalších` : '';
          lines.push(`• ${label} (${names.length}): ${shown}${rest}`);
        }
      }

      if (result.failed.length > 0) {
        lines.push(`Chyby: ${result.failed.length}`);
        const preview = result.failed
          .slice(0, 3)
          .map((item) => `• ${item.routeName}: ${item.reason}`)
          .join('\n');
        if (preview) {
          lines.push(preview);
        }
      }

      toast.show({
        title: 'Zveřejnění dokončeno',
        message: lines.join('\n'),
        variant: result.failed.length > 0 ? 'info' : 'success',
        durationMs: 5200,
      });
    } catch (error) {
      toast.show({
        title: 'Hromadné zveřejnění selhalo',
        message: String(error),
        variant: 'error',
        durationMs: 5200,
      });
    } finally {
      setPublishing(false);
    }
  }, [loadData, toast]);

  const handleMarkAllRead = useCallback(async () => {
    try {
      await markAllModerationNotificationsRead();
      await loadData();
    } catch (error) {
      toast.show({ title: 'Inbox', message: String(error), variant: 'error' });
    }
  }, [loadData, toast]);

  return (
    <Screen onRefresh={handleRefresh} refreshing={refreshing}>
      <SectionLabel>Hromadné zveřejnění</SectionLabel>
      <View style={styles.card}>
        <Text style={styles.cardTitle}>
          {routeStats.published}/{routeStats.total} cest zveřejněno
        </Text>
        <Text style={styles.cardSubtitle}>
          {routeStats.pendingUpdate > 0
            ? `${formatRouteCount(routeStats.pendingUpdate)} má lokální změny, které ještě nejsou v katalogu.`
            : 'Všechny zveřejněné cesty jsou v katalogu aktuální.'}
        </Text>
        <Button
          title={publishing ? 'Zveřejňuji...' : 'Zveřejnit všechny cesty'}
          onPress={handlePublishAll}
          loading={publishing}
          disabled={authenticated !== true || routeStats.total === 0}
          fullWidth
          style={styles.cardButton}
        />
        {authenticated === false ? (
          <Text style={styles.cardWarning}>Zveřejňování vyžaduje přihlášený sync účet.</Text>
        ) : null}
      </View>

      <SectionLabel>Stav review</SectionLabel>
      <StatGrid
        variant="grid"
        items={[
          { label: 'V review', value: summary.pending },
          { label: 'Potřebuje úpravu', value: summary.changesRequested, color: colors.warning },
          { label: 'Zamítnuté', value: summary.rejected, color: colors.danger },
          { label: 'Schválené', value: summary.approved, color: colors.primaryDark },
        ]}
      />

      <SectionLabel>Poslední zprávy z moderace</SectionLabel>
      {notifications.length > 0 ? (
        <>
          <View style={styles.notificationList}>
            {notifications.slice(0, 5).map((notification) => (
              <View
                key={notification.id}
                style={[styles.notification, !notification.read_at && styles.notificationUnread]}
              >
                <View style={styles.notificationHeader}>
                  <Text style={styles.notificationTitle} numberOfLines={1}>
                    {notification.title}
                  </Text>
                  {!notification.read_at ? <View style={styles.unreadDot} /> : null}
                </View>
                {notification.route_name ? (
                  <Text style={styles.notificationRoute}>{notification.route_name}</Text>
                ) : null}
                <Text style={styles.notificationMessage} numberOfLines={3}>
                  {notification.message}
                </Text>
                <Text style={styles.notificationTime}>{formatTimestamp(notification.created_at)}</Text>
              </View>
            ))}
          </View>
          <ListGroup>
            {unreadCount > 0 ? (
              <ListRow
                icon="check"
                title="Označit vše jako přečtené"
                subtitle={`${unreadCount} nepřečtených`}
                onPress={handleMarkAllRead}
                hideChevron
              />
            ) : null}
            <ListRow
              icon="bell"
              title="Všechny notifikace"
              onPress={() => navigation.navigate('Notifications')}
            />
          </ListGroup>
        </>
      ) : (
        <SectionHint>Zatím tu nejsou žádné zprávy z moderace.</SectionHint>
      )}
    </Screen>
  );
}

function createStyles(colors: AppColors) {
  return StyleSheet.create({
    card: {
      backgroundColor: colors.surface,
      borderRadius: radius.card,
      borderWidth: 1,
      borderColor: colors.border,
      padding: spacing.lg,
    },
    cardTitle: {
      ...typography.cardTitle,
      color: colors.text,
    },
    cardSubtitle: {
      ...typography.caption,
      color: colors.textMuted,
      marginTop: spacing.xs,
      lineHeight: 19,
    },
    cardButton: {
      marginTop: spacing.lg,
    },
    cardWarning: {
      ...typography.caption,
      color: colors.warning,
      marginTop: spacing.md,
      textAlign: 'center',
    },
    notificationList: {
      gap: spacing.sm,
    },
    notification: {
      backgroundColor: colors.surface,
      borderRadius: radius.control,
      borderWidth: 1,
      borderColor: colors.border,
      padding: spacing.md,
    },
    notificationUnread: {
      borderColor: colors.primary,
      backgroundColor: colors.primarySoft,
    },
    notificationHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
    },
    notificationTitle: {
      ...typography.rowTitle,
      color: colors.text,
      flex: 1,
    },
    unreadDot: {
      width: 8,
      height: 8,
      borderRadius: 4,
      backgroundColor: colors.primary,
    },
    notificationRoute: {
      ...typography.caption,
      fontWeight: '600',
      color: colors.primaryDark,
      marginTop: 2,
    },
    notificationMessage: {
      ...typography.caption,
      color: colors.textMuted,
      marginTop: spacing.xs,
      lineHeight: 19,
    },
    notificationTime: {
      fontSize: 11,
      color: colors.textMuted,
      marginTop: spacing.sm,
    },
  });
}
