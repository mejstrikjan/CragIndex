import React, { useState, useCallback, useEffect, useMemo } from 'react';
import { ScrollView, View, Text, StyleSheet, TouchableOpacity, RefreshControl, LayoutAnimation, Platform, UIManager } from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import {
  countUnreadModerationNotifications,
  getModerationNotifications,
  markAllModerationNotificationsRead,
} from '../database/moderationNotificationRepository';
import { getAllRoutes } from '../database/routeRepository';
import { ActivityAnalytics as ClimbingActivityAnalytics, ActivityDay, getActivityAnalytics, getAllAscents } from '../database/ascentRepository';
import {
  getActiveSessionSummary,
  getAllSessionSummaries,
  getLatestSessionSummary,
  getSessionAnalytics,
  getSessionCount,
  getRecentSessionSummaries,
  SessionAnalytics,
  SessionSummary,
} from '../database/sessionRepository';
import { refreshSyncSession } from '../database/syncRepository';
import { publishAllRoutesToCatalog } from '../services/syncService';
import { ModerationNotification } from '../types';
import type { RootStackParamList } from '../navigation/AppNavigator';
import { AppColors, useAppTheme, useThemedStyles } from '../theme';
import { useToast } from '../ui/toast';
import { formatStoredDate } from '../utils/date';
import {
  hasChangesRequestedPublishSubmission,
  hasPendingPublishSubmission,
  hasRejectedPublishSubmission,
  routeNeedsPublishRefresh,
} from '../utils/publishState';

if (Platform.OS === 'android' && UIManager.setLayoutAnimationEnabledExperimental) {
  UIManager.setLayoutAnimationEnabledExperimental(true);
}

export function ProfileScreen() {
  const { colors } = useAppTheme();
  const styles = useThemedStyles(createStyles);
  const toast = useToast();
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const [refreshing, setRefreshing] = useState(false);
  const [collapsedSections, setCollapsedSections] = useState<Record<string, boolean>>({});
  const [routeStats, setRouteStats] = useState({ total: 0, synced: 0, unsynced: 0, published: 0, pendingPublishUpdate: 0 });
  const [ascentStats, setAscentStats] = useState({ total: 0, onsights: 0, flashes: 0, redpoints: 0, topropes: 0, projects: 0, successRate: 0 });
  const [sessionStats, setSessionStats] = useState({ total: 0, activeCount: 0, latestCount: 0 });
  const [featuredSession, setFeaturedSession] = useState<SessionAnalytics | null>(null);
  const [recentSessions, setRecentSessions] = useState<SessionSummary[]>([]);
  const [allSessions, setAllSessions] = useState<SessionSummary[]>([]);
  const [showAllSessions, setShowAllSessions] = useState(false);
  const [expandedMonths, setExpandedMonths] = useState<Record<string, boolean>>({});
  const [activityAnalytics, setActivityAnalytics] = useState<ClimbingActivityAnalytics | null>(null);
  const [syncUsername, setSyncUsername] = useState('');
  const [syncAuthenticated, setSyncAuthenticated] = useState(false);
  const [syncVerificationStatus, setSyncVerificationStatus] = useState<'unverified' | 'verified'>('unverified');
  const [publishingAllRoutes, setPublishingAllRoutes] = useState(false);
  const [moderationNotifications, setModerationNotifications] = useState<ModerationNotification[]>([]);
  const [moderationUnreadCount, setModerationUnreadCount] = useState(0);
  const [moderationSummary, setModerationSummary] = useState({
    pending: 0,
    changesRequested: 0,
    rejected: 0,
    approved: 0,
  });

  const loadProfileData = useCallback(() => {
    getAllRoutes().then((routes) => {
      setRouteStats({
        total: routes.length,
        synced: routes.filter((r) => r.synced).length,
        unsynced: routes.filter((r) => !r.synced).length,
        published: routes.filter((r) => r.published_to_catalog).length,
        pendingPublishUpdate: routes.filter((r) => routeNeedsPublishRefresh(r)).length,
      });
      setModerationSummary({
        pending: routes.filter((route) => hasPendingPublishSubmission(route)).length,
        changesRequested: routes.filter((route) => hasChangesRequestedPublishSubmission(route)).length,
        rejected: routes.filter((route) => hasRejectedPublishSubmission(route)).length,
        approved: routes.filter((route) => route.publish_submission_status === 'approved').length,
      });
    });
    getAllAscents().then((ascents) => {
      const succeeded = ascents.filter((a) => a.success).length;
      setAscentStats({
        total: ascents.length,
        onsights: ascents.filter((a) => a.style === 'onsight').length,
        flashes: ascents.filter((a) => a.style === 'flash').length,
        redpoints: ascents.filter((a) => a.style === 'redpoint').length,
        topropes: ascents.filter((a) => a.style === 'toprope').length,
        projects: ascents.filter((a) => a.style === 'project').length,
        successRate: ascents.length > 0 ? Math.round((succeeded / ascents.length) * 100) : 0,
      });
    });
    Promise.all([getSessionCount(), getActiveSessionSummary(), getLatestSessionSummary()]).then(
      ([total, active, latest]) => {
        setSessionStats({
          total,
          activeCount: active?.ascentCount ?? 0,
          latestCount: latest?.ascentCount ?? 0,
        });
      }
    );
    Promise.all([getRecentSessionSummaries(3), getAllSessionSummaries()]).then(([recent, all]) => {
      setRecentSessions(recent);
      setAllSessions(all);
    });
    getActivityAnalytics().then(setActivityAnalytics);
    Promise.all([getActiveSessionSummary(), getLatestSessionSummary()]).then(async ([active, latest]) => {
      const targetSessionId = active?.id ?? latest?.id ?? null;
      if (!targetSessionId) {
        setFeaturedSession(null);
        return;
      }
      setFeaturedSession(await getSessionAnalytics(targetSessionId));
    });
    refreshSyncSession().then((account) => {
      setSyncUsername(account.profile?.username ?? '');
      setSyncAuthenticated(account.isAuthenticated);
      setSyncVerificationStatus(account.profile?.verification_status === 'verified' ? 'verified' : 'unverified');
    });
    getModerationNotifications().then(setModerationNotifications);
    countUnreadModerationNotifications().then(setModerationUnreadCount);
  }, []);

  useFocusEffect(
    useCallback(() => {
      loadProfileData();
    }, [loadProfileData])
  );

  const handleRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await loadProfileData();
    } finally {
      setRefreshing(false);
    }
  }, [loadProfileData]);

  const toggleSection = useCallback((sectionKey: string) => {
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    setCollapsedSections((current) => ({
      ...current,
      [sectionKey]: !current[sectionKey],
    }));
  }, []);

  const featuredSessionMaxStyleCount = featuredSession
    ? Math.max(...Object.values(featuredSession.styleCounts), 1)
    : 1;
  const recentSessionsMaxAscentCount = recentSessions.length > 0
    ? Math.max(...recentSessions.map((session) => session.ascentCount), 1)
    : 1;
  const allSessionsMaxAscentCount = allSessions.length > 0
    ? Math.max(...allSessions.map((session) => session.ascentCount), 1)
    : 1;
  const sessionMonthSections = useMemo(
    () => buildSessionMonthSections(allSessions),
    [allSessions]
  );
  const heatmapWeeks = useMemo(
    () => buildHeatmapWeeks(activityAnalytics?.heatmap ?? []),
    [activityAnalytics]
  );
  const heatmapMax = useMemo(
    () => Math.max(...(activityAnalytics?.heatmap.map((day) => day.ascentCount) ?? [0]), 0),
    [activityAnalytics]
  );

  useEffect(() => {
    setExpandedMonths((current) => {
      const next: Record<string, boolean> = {};

      sessionMonthSections.forEach((section, index) => {
        next[section.key] = current[section.key] ?? index === 0;
      });

      return next;
    });
  }, [sessionMonthSections]);

  const toggleMonth = useCallback((monthKey: string) => {
    setExpandedMonths((current) => ({
      ...current,
      [monthKey]: !current[monthKey],
    }));
  }, []);

  const handlePublishAllRoutes = useCallback(async () => {
    setPublishingAllRoutes(true);
    try {
      const summary = await publishAllRoutesToCatalog();
      await loadProfileData();

      const lines = [
        `Nově zveřejněno: ${summary.created}`,
        `Aktualizováno: ${summary.updated}`,
        `Odesláno ke schválení: ${summary.submitted}`,
        `Přeskočeno: ${summary.skipped}`,
      ];

      if (summary.failed.length > 0) {
        const preview = summary.failed
          .slice(0, 3)
          .map((item) => `• ${item.routeName}: ${item.reason}`)
          .join('\n');
        lines.push(`Chyby: ${summary.failed.length}`);
        if (preview) {
          lines.push(preview);
        }
      }

      toast.show({
        title: 'Zveřejnění dokončeno',
        message: lines.join('\n'),
        variant: summary.failed.length > 0 ? 'info' : 'success',
        durationMs: 5200,
      });
    } catch (error) {
      toast.show({ title: 'Hromadné zveřejnění selhalo', message: String(error), variant: 'error', durationMs: 5200 });
    } finally {
      setPublishingAllRoutes(false);
    }
  }, [loadProfileData, toast]);

  const handleMarkAllNotificationsRead = useCallback(async () => {
    try {
      await markAllModerationNotificationsRead();
      await loadProfileData();
    } catch (error) {
      toast.show({ title: 'Inbox', message: String(error), variant: 'error' });
    }
  }, [loadProfileData, toast]);

  return (
    <ScrollView
      style={styles.container}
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
      <View style={styles.avatarContainer}>
        <View style={styles.avatar}>
          <Text style={styles.avatarText}>🧗</Text>
        </View>
        <Text style={styles.username}>{syncUsername || 'Lokální uživatel'}</Text>
        <View style={[
          styles.statusBadge,
          syncAuthenticated ? styles.statusBadgeSuccess : styles.statusBadgeWarning
        ]}>
          <Text style={[
            styles.statusBadgeText,
            syncAuthenticated ? styles.statusBadgeTextSuccess : styles.statusBadgeTextWarning
          ]}>
            {syncAuthenticated ? 'Přihlášen' : 'Nepřihlášen'}
          </Text>
        </View>
        {refreshing && <Text style={styles.refreshingText}>Obnovuji data...</Text>}
      </View>

      <View style={styles.quickStatsPanel}>
        <View style={styles.quickStatItem}>
          <Text style={styles.quickStatValue}>{routeStats.total}</Text>
          <Text style={styles.quickStatLabel}>Cest</Text>
        </View>
        <View style={styles.quickStatDivider} />
        <View style={styles.quickStatItem}>
          <Text style={styles.quickStatValue}>{ascentStats.total}</Text>
          <Text style={styles.quickStatLabel}>Výstupů</Text>
        </View>
        <View style={styles.quickStatDivider} />
        <View style={styles.quickStatItem}>
          <Text style={styles.quickStatValue}>{sessionStats.total}</Text>
          <Text style={styles.quickStatLabel}>Session</Text>
        </View>
      </View>

      <View style={styles.publishPanel}>
        <View style={styles.publishInfo}>
          <Text style={styles.publishTitle}>Zveřejnění cest</Text>
          <Text style={styles.publishSubtitle}>
            {routeStats.published}/{routeStats.total} zveřejněno
            {routeStats.pendingPublishUpdate > 0 ? ` · ${routeStats.pendingPublishUpdate} čeká na aktualizaci` : ''}
          </Text>
        </View>
        <TouchableOpacity
          style={[
            styles.publishButton,
            (publishingAllRoutes || !syncAuthenticated || routeStats.total === 0) && styles.buttonDisabled,
          ]}
          onPress={handlePublishAllRoutes}
          disabled={publishingAllRoutes || !syncAuthenticated || routeStats.total === 0}
        >
          <Text style={styles.publishButtonText}>
            {publishingAllRoutes ? 'Zveřejňuji...' : 'Zveřejnit'}
          </Text>
        </TouchableOpacity>
      </View>

      <View style={styles.moderationPanel}>
        <TouchableOpacity
          style={styles.collapsibleHeader}
          onPress={() => toggleSection('moderation')}
          activeOpacity={0.7}
        >
          <View style={styles.collapsibleHeaderContent}>
            <View style={styles.moderationTitleRow}>
              <Text style={styles.moderationTitle}>Moderation inbox</Text>
              <View style={[styles.moderationBadge, moderationUnreadCount > 0 && styles.moderationBadgeActive]}>
                <Text style={[styles.moderationBadgeText, moderationUnreadCount > 0 && styles.moderationBadgeTextActive]}>
                  {moderationUnreadCount > 0 ? `${moderationUnreadCount}` : '✓'}
                </Text>
              </View>
            </View>
            <Text style={styles.moderationSubtitle}>
              {collapsedSections.moderation
                ? `${moderationSummary.pending} v review · ${moderationSummary.approved} schváleno`
                : 'Stavy review a notifikace o submissionech.'}
            </Text>
          </View>
          <Text style={styles.collapseIcon}>{collapsedSections.moderation ? '▸' : '▾'}</Text>
        </TouchableOpacity>
        {!collapsedSections.moderation && (
          <View style={styles.collapsibleContent}>
            <View style={styles.moderationStatsGrid}>
              <View style={styles.moderationStatCard}>
                <Text style={styles.moderationStatValue}>{moderationSummary.pending}</Text>
                <Text style={styles.moderationStatLabel}>V review</Text>
              </View>
              <View style={styles.moderationStatCard}>
                <Text style={styles.moderationStatValue}>{moderationSummary.changesRequested}</Text>
                <Text style={styles.moderationStatLabel}>Potřebuje úpravu</Text>
              </View>
              <View style={styles.moderationStatCard}>
                <Text style={styles.moderationStatValue}>{moderationSummary.rejected}</Text>
                <Text style={styles.moderationStatLabel}>Zamítnuté</Text>
              </View>
              <View style={styles.moderationStatCard}>
                <Text style={styles.moderationStatValue}>{moderationSummary.approved}</Text>
                <Text style={styles.moderationStatLabel}>Schválené</Text>
              </View>
            </View>

            {moderationNotifications.length > 0 ? (
              <View style={styles.notificationList}>
                {moderationNotifications.slice(0, 6).map((notification) => (
                  <View
                    key={notification.id}
                    style={[
                      styles.notificationCard,
                      !notification.read_at && styles.notificationCardUnread,
                    ]}
                  >
                    <View style={styles.notificationHeader}>
                      <Text style={styles.notificationTitle}>{notification.title}</Text>
                      <Text style={styles.notificationTimestamp}>{formatTimestamp(notification.created_at)}</Text>
                    </View>
                    {notification.route_name ? (
                      <Text style={styles.notificationRoute}>{notification.route_name}</Text>
                    ) : null}
                    <Text style={styles.notificationMessage}>{notification.message}</Text>
                  </View>
                ))}
              </View>
            ) : (
              <Text style={styles.notificationEmpty}>Zatím tu nejsou žádné moderation notifikace.</Text>
            )}

            {moderationUnreadCount > 0 ? (
              <TouchableOpacity style={styles.notificationButton} onPress={handleMarkAllNotificationsRead}>
                <Text style={styles.notificationButtonText}>Označit vše jako přečtené</Text>
              </TouchableOpacity>
            ) : null}
          </View>
        )}
      </View>

      <Text style={styles.sectionLabel}>Cesty</Text>
      <View style={styles.statsRow}>
        <View style={styles.statCard}>
          <Text style={styles.statNumber}>{routeStats.total}</Text>
          <Text style={styles.statLabel}>Celkem</Text>
        </View>
        <View style={styles.statCard}>
          <Text style={[styles.statNumber, { color: colors.primaryDark }]}>{routeStats.synced}</Text>
          <Text style={styles.statLabel}>Synchro</Text>
        </View>
        <View style={styles.statCard}>
          <Text style={[styles.statNumber, { color: colors.accent }]}>{routeStats.unsynced}</Text>
          <Text style={styles.statLabel}>Nesynchro</Text>
        </View>
      </View>

      <Text style={styles.sectionLabel}>Deník výstupů</Text>
      <View style={styles.statsRow}>
        <View style={styles.statCard}>
          <Text style={styles.statNumber}>{ascentStats.total}</Text>
          <Text style={styles.statLabel}>Výstupů</Text>
        </View>
        <View style={styles.statCard}>
          <Text style={[styles.statNumber, { color: colors.primaryDark }]}>{ascentStats.successRate}%</Text>
          <Text style={styles.statLabel}>Úspěšnost</Text>
        </View>
      </View>

      <Text style={styles.sectionLabel}>Session</Text>
      <View style={styles.statsRow}>
        <View style={styles.statCard}>
          <Text style={styles.statNumber}>{sessionStats.total}</Text>
          <Text style={styles.statLabel}>Session celkem</Text>
        </View>
        <View style={styles.statCard}>
          <Text style={[styles.statNumber, { color: colors.primaryDark }]}>{sessionStats.activeCount}</Text>
          <Text style={styles.statLabel}>V aktivní</Text>
        </View>
        <View style={styles.statCard}>
          <Text style={[styles.statNumber, { color: colors.accent }]}>{sessionStats.latestCount}</Text>
          <Text style={styles.statLabel}>V poslední</Text>
        </View>
      </View>

      {featuredSession ? (
        <View style={styles.sessionHighlight}>
          <Text style={styles.sessionHighlightTitle}>
            {featuredSession.session.active ? 'Aktivní session' : 'Poslední session'}
          </Text>
          <Text style={styles.sessionHighlightName}>{featuredSession.session.name}</Text>
          <View style={styles.statsRow}>
            <View style={styles.statCard}>
              <Text style={styles.statNumber}>{featuredSession.session.ascentCount}</Text>
              <Text style={styles.statLabel}>Výstupů</Text>
            </View>
            <View style={styles.statCard}>
              <Text style={[styles.statNumber, { color: colors.primaryDark }]}>{featuredSession.successfulAscents}</Text>
              <Text style={styles.statLabel}>Slezeno</Text>
            </View>
            <View style={styles.statCard}>
              <Text style={[styles.statNumber, { color: colors.accent }]}>{featuredSession.uniqueRoutes}</Text>
              <Text style={styles.statLabel}>Unikátní cesty</Text>
            </View>
          </View>
          <Text style={styles.sessionHighlightMeta}>
            Průměrná obtížnost:{' '}
            {featuredSession.averageGradeLabel && featuredSession.averageGradeSystem
              ? `${featuredSession.averageGradeLabel} (${featuredSession.averageGradeSystem})`
              : 'nedostupná'}
          </Text>
          <View style={styles.sessionChart}>
            {([
              ['onsight', '👁️ On-sight'],
              ['flash', '⚡ Flash'],
              ['redpoint', '🔴 Redpoint'],
              ['toprope', '🪢 Top rope'],
              ['project', '🎯 Projekt'],
            ] as const).map(([styleKey, label]) => {
              const value = featuredSession.styleCounts[styleKey];
              const widthPercent = `${Math.max((value / featuredSessionMaxStyleCount) * 100, value > 0 ? 12 : 0)}%` as const;
              return (
                <View key={styleKey} style={styles.chartRow}>
                  <Text style={styles.chartLabel}>{label}</Text>
                  <View style={styles.chartTrack}>
                    <View style={[styles.chartFill, { width: widthPercent }]} />
                  </View>
                  <Text style={styles.chartValue}>{value}</Text>
                </View>
              );
            })}
          </View>
        </View>
      ) : null}

      {recentSessions.length > 0 ? (
        <View style={styles.sessionHistory}>
          <View style={styles.sessionHistoryHeader}>
            <View style={styles.sessionHistoryHeaderCopy}>
              <Text style={styles.sessionHistoryTitle}>Historie session</Text>
              <Text style={styles.sessionHistorySubtitle}>
                {allSessions.length > 3
                  ? showAllSessions
                    ? 'Všechny session jsou seskupené podle měsíců.'
                    : 'Zobrazené jsou poslední 3 session.'
                  : 'Zobrazené jsou všechny dosavadní session.'}
              </Text>
            </View>
            {allSessions.length > 3 ? (
              <TouchableOpacity
                style={styles.sessionHistoryToggle}
                onPress={() => setShowAllSessions((current) => !current)}
                activeOpacity={0.85}
              >
                <Text style={styles.sessionHistoryToggleText}>
                  {showAllSessions ? 'Skrýt' : 'Vše'}
                </Text>
              </TouchableOpacity>
            ) : null}
          </View>
          {showAllSessions ? (
            <View style={styles.sessionMonths}>
              {sessionMonthSections.map((section) => {
                const expanded = expandedMonths[section.key] ?? false;
                return (
                  <View key={section.key} style={styles.sessionMonthSection}>
                    <TouchableOpacity
                      style={styles.sessionMonthHeader}
                      onPress={() => toggleMonth(section.key)}
                      activeOpacity={0.85}
                    >
                      <View style={styles.sessionMonthHeaderCopy}>
                        <Text style={styles.sessionMonthTitle}>{section.label}</Text>
                        <Text style={styles.sessionMonthMeta}>
                          {section.sessions.length} session · {section.totalAscents} výstupů
                        </Text>
                      </View>
                      <Text style={styles.sessionMonthChevron}>{expanded ? '−' : '+'}</Text>
                    </TouchableOpacity>
                    {expanded ? (
                      <View style={styles.sessionMonthContent}>
                        {section.sessions.map((session) => (
                          <SessionHistoryRow
                            key={session.id}
                            session={session}
                            maxAscentCount={allSessionsMaxAscentCount}
                            styles={styles}
                          />
                        ))}
                      </View>
                    ) : null}
                  </View>
                );
              })}
            </View>
          ) : (
            <View style={styles.sessionHistoryChart}>
              {recentSessions.map((session) => {
                return (
                  <SessionHistoryRow
                    key={session.id}
                    session={session}
                    maxAscentCount={recentSessionsMaxAscentCount}
                    styles={styles}
                  />
                );
              })}
            </View>
          )}
        </View>
      ) : null}

      {activityAnalytics ? (
        <>
          <Text style={styles.sectionLabel}>Aktivita v čase</Text>
          <View style={styles.activityPanel}>
            <View style={styles.activityStatsGrid}>
              <View style={styles.activityStatCard}>
                <Text style={styles.activityStatValue}>{activityAnalytics.currentStreak}</Text>
                <Text style={styles.activityStatLabel}>Aktuální streak</Text>
              </View>
              <View style={styles.activityStatCard}>
                <Text style={styles.activityStatValue}>{activityAnalytics.longestStreak}</Text>
                <Text style={styles.activityStatLabel}>Nejdelší streak</Text>
              </View>
              <View style={styles.activityStatCard}>
                <Text style={styles.activityStatValue}>{activityAnalytics.ascentsLast7Days}</Text>
                <Text style={styles.activityStatLabel}>Výstupů za 7 dní</Text>
              </View>
              <View style={styles.activityStatCard}>
                <Text style={styles.activityStatValue}>{activityAnalytics.ascentsLast30Days}</Text>
                <Text style={styles.activityStatLabel}>Výstupů za 30 dní</Text>
              </View>
            </View>

            <Text style={styles.heatmapTitle}>Heatmapa posledních týdnů</Text>
            <Text style={styles.heatmapSubtitle}>
              Aktivní dny: {activityAnalytics.activeDays}. Tmavší pole znamená víc výstupů.
            </Text>
            <View style={styles.heatmapWrap}>
              <View style={styles.heatmapLabels}>
                {['Po', 'Út', 'St', 'Čt', 'Pá', 'So', 'Ne'].map((label) => (
                  <Text key={label} style={styles.heatmapLabel}>{label}</Text>
                ))}
              </View>
              <View style={styles.heatmapGrid}>
                {heatmapWeeks.map((week, weekIndex) => (
                  <View key={`week-${weekIndex}`} style={styles.heatmapWeek}>
                    {week.map((day, dayIndex) => (
                      <View
                        key={day ? day.date : `pad-${weekIndex}-${dayIndex}`}
                        style={[
                          styles.heatmapCell,
                          { backgroundColor: getHeatmapCellColor(day?.ascentCount ?? 0, heatmapMax, colors) },
                          day === null && styles.heatmapCellEmpty,
                        ]}
                      />
                    ))}
                  </View>
                ))}
              </View>
            </View>
          </View>
        </>
      ) : null}

      <View style={styles.styleStats}>
        <View style={styles.styleRow}>
          <Text style={styles.styleIcon}>👁️</Text>
          <Text style={styles.styleLabel}>On-sight</Text>
          <Text style={styles.styleCount}>{ascentStats.onsights}</Text>
        </View>
        <View style={styles.styleRow}>
          <Text style={styles.styleIcon}>⚡</Text>
          <Text style={styles.styleLabel}>Flash</Text>
          <Text style={styles.styleCount}>{ascentStats.flashes}</Text>
        </View>
        <View style={styles.styleRow}>
          <Text style={styles.styleIcon}>🔴</Text>
          <Text style={styles.styleLabel}>Redpoint</Text>
          <Text style={styles.styleCount}>{ascentStats.redpoints}</Text>
        </View>
        <View style={styles.styleRow}>
          <Text style={styles.styleIcon}>🪢</Text>
          <Text style={styles.styleLabel}>Top rope</Text>
          <Text style={styles.styleCount}>{ascentStats.topropes}</Text>
        </View>
        <View style={[styles.styleRow, styles.styleRowLast]}>
          <Text style={styles.styleIcon}>🎯</Text>
          <Text style={styles.styleLabel}>Projekt</Text>
          <Text style={styles.styleCount}>{ascentStats.projects}</Text>
        </View>
      </View>

      <TouchableOpacity
        style={styles.settingsButton}
        onPress={() => navigation.navigate('Settings')}
        activeOpacity={0.8}
      >
        <Text style={styles.settingsButtonIcon}>⚙️</Text>
        <View style={styles.settingsButtonContent}>
          <Text style={styles.settingsButtonTitle}>Nastavení</Text>
          <Text style={styles.settingsButtonSubtitle}>Sync účet, vzhled aplikace a další</Text>
        </View>
        <Text style={styles.settingsButtonChevron}>›</Text>
      </TouchableOpacity>
    </ScrollView>
  );
}

function createStyles(colors: AppColors) {
  return StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.background },
    content: { padding: 16, paddingBottom: 40 },
    avatarContainer: { alignItems: 'center', marginTop: 12, marginBottom: 20 },
    avatar: {
      width: 88, height: 88, borderRadius: 44,
      backgroundColor: colors.primarySoft, justifyContent: 'center',
      alignItems: 'center', marginBottom: 12,
      borderWidth: 3, borderColor: colors.primary,
      shadowColor: colors.primary,
      shadowOffset: { width: 0, height: 6 },
      shadowOpacity: 0.25,
      shadowRadius: 12,
      elevation: 6,
    },
    avatarText: { fontSize: 40 },
    username: { fontSize: 24, fontWeight: '800', color: colors.text, letterSpacing: 0.3 },
    statusBadge: {
      marginTop: 10,
      paddingHorizontal: 14,
      paddingVertical: 6,
      borderRadius: 12,
    },
    statusBadgeSuccess: {
      backgroundColor: colors.primarySoft,
    },
    statusBadgeWarning: {
      backgroundColor: colors.surfaceMuted,
    },
    statusBadgeText: {
      fontSize: 13,
      fontWeight: '700',
    },
    statusBadgeTextSuccess: {
      color: colors.primary,
    },
    statusBadgeTextWarning: {
      color: colors.textMuted,
    },
    refreshingText: { fontSize: 12, color: colors.primary, marginTop: 8, fontWeight: '600' },
    quickStatsPanel: {
      flexDirection: 'row',
      backgroundColor: colors.surface,
      borderRadius: 20,
      padding: 18,
      marginBottom: 16,
      borderWidth: 1,
      borderColor: colors.border,
      shadowColor: colors.cardShadow,
      shadowOffset: { width: 0, height: 4 },
      shadowOpacity: 0.12,
      shadowRadius: 12,
      elevation: 4,
    },
    quickStatItem: {
      flex: 1,
      alignItems: 'center',
    },
    quickStatValue: {
      fontSize: 28,
      fontWeight: '800',
      color: colors.text,
    },
    quickStatLabel: {
      fontSize: 12,
      color: colors.textMuted,
      marginTop: 4,
    },
    quickStatDivider: {
      width: 1,
      backgroundColor: colors.border,
      marginVertical: 4,
    },
    publishPanel: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: colors.surface,
      borderRadius: 20,
      padding: 18,
      marginBottom: 16,
      borderWidth: 1,
      borderColor: colors.border,
      shadowColor: colors.cardShadow,
      shadowOffset: { width: 0, height: 4 },
      shadowOpacity: 0.12,
      shadowRadius: 12,
      elevation: 4,
      gap: 14,
    },
    publishInfo: {
      flex: 1,
    },
    publishTitle: {
      fontSize: 16,
      fontWeight: '800',
      color: colors.text,
    },
    publishSubtitle: {
      fontSize: 13,
      color: colors.textMuted,
      marginTop: 4,
    },
    publishButton: {
      paddingHorizontal: 20,
      paddingVertical: 12,
      borderRadius: 14,
      backgroundColor: colors.accent,
      shadowColor: colors.accent,
      shadowOffset: { width: 0, height: 3 },
      shadowOpacity: 0.25,
      shadowRadius: 6,
      elevation: 3,
    },
    publishButtonText: {
      fontSize: 14,
      fontWeight: '700',
      color: colors.textOnDark,
    },
    buttonDisabled: {
      opacity: 0.5,
    },
    collapsibleHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
    },
    collapsibleHeaderContent: {
      flex: 1,
    },
    collapseIcon: {
      fontSize: 18,
      color: colors.primaryDark,
      marginLeft: 12,
      width: 24,
      textAlign: 'center',
    },
    collapsibleContent: {
      marginTop: 16,
      paddingTop: 16,
      borderTopWidth: 1,
      borderTopColor: colors.border,
    },
    moderationTitleRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
    },
    moderationPanel: {
      backgroundColor: colors.surface,
      borderRadius: 20,
      padding: 18,
      marginBottom: 16,
      borderWidth: 1,
      borderColor: colors.border,
      shadowColor: colors.cardShadow,
      shadowOffset: { width: 0, height: 4 },
      shadowOpacity: 0.12,
      shadowRadius: 12,
      elevation: 4,
    },
    moderationTitle: {
      fontSize: 16,
      fontWeight: '800',
      color: colors.text,
    },
    moderationSubtitle: {
      marginTop: 4,
      fontSize: 13,
      color: colors.textMuted,
    },
    moderationBadge: {
      borderRadius: 10,
      paddingHorizontal: 10,
      paddingVertical: 5,
      backgroundColor: colors.surfaceMuted,
    },
    moderationBadgeActive: {
      backgroundColor: colors.accent,
    },
    moderationBadgeText: {
      fontSize: 12,
      fontWeight: '700',
      color: colors.textMuted,
    },
    moderationBadgeTextActive: {
      color: colors.textOnDark,
    },
    moderationStatsGrid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 10,
    },
    moderationStatCard: {
      width: '48%',
      backgroundColor: colors.surfaceMuted,
      borderRadius: 14,
      padding: 14,
      borderWidth: 1,
      borderColor: colors.border,
    },
    moderationStatValue: {
      fontSize: 24,
      fontWeight: '800',
      color: colors.text,
    },
    moderationStatLabel: {
      marginTop: 4,
      fontSize: 12,
      color: colors.textMuted,
    },
    notificationList: {
      marginTop: 14,
      gap: 10,
    },
    notificationCard: {
      borderRadius: 14,
      padding: 14,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surfaceMuted,
    },
    notificationCardUnread: {
      backgroundColor: colors.primarySoft,
      borderColor: colors.primary,
    },
    notificationHeader: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      gap: 12,
      alignItems: 'flex-start',
    },
    notificationTitle: {
      flex: 1,
      fontSize: 14,
      fontWeight: '700',
      color: colors.text,
    },
    notificationTimestamp: {
      fontSize: 11,
      color: colors.textMuted,
    },
    notificationRoute: {
      marginTop: 6,
      fontSize: 13,
      fontWeight: '700',
      color: colors.primaryDark,
    },
    notificationMessage: {
      marginTop: 6,
      fontSize: 13,
      lineHeight: 19,
      color: colors.textMuted,
    },
    notificationEmpty: {
      marginTop: 14,
      fontSize: 13,
      color: colors.textMuted,
    },
    notificationButton: {
      marginTop: 14,
      borderRadius: 12,
      paddingVertical: 12,
      backgroundColor: colors.surfaceMuted,
      borderWidth: 1,
      borderColor: colors.border,
      alignItems: 'center',
    },
    notificationButtonText: {
      fontSize: 13,
      fontWeight: '700',
      color: colors.text,
    },
    sectionLabel: { fontSize: 13, fontWeight: '700', color: colors.textMuted, textTransform: 'uppercase', letterSpacing: 0.5, marginBottom: 12, marginTop: 8, marginLeft: 4 },
    statsRow: { flexDirection: 'row', gap: 10, marginBottom: 16 },
    statCard: {
      flex: 1, backgroundColor: colors.surface, borderRadius: 16,
      padding: 16, alignItems: 'center', elevation: 3,
      shadowColor: colors.cardShadow, shadowOffset: { width: 0, height: 3 },
      shadowOpacity: 0.1, shadowRadius: 8,
      borderWidth: 1, borderColor: colors.border,
    },
    statNumber: { fontSize: 24, fontWeight: '800', color: colors.text },
    statLabel: { fontSize: 11, color: colors.textMuted, marginTop: 4 },
    sessionHighlight: {
      backgroundColor: colors.surface,
      borderRadius: 20,
      padding: 18,
      marginBottom: 16,
      borderWidth: 1,
      borderColor: colors.border,
      shadowColor: colors.cardShadow,
      shadowOffset: { width: 0, height: 4 },
      shadowOpacity: 0.12,
      shadowRadius: 12,
      elevation: 4,
    },
    sessionHighlightTitle: { fontSize: 12, fontWeight: '700', color: colors.textMuted, textTransform: 'uppercase', letterSpacing: 0.5 },
    sessionHighlightName: { fontSize: 20, fontWeight: '800', color: colors.text, marginTop: 4, marginBottom: 12 },
    sessionHighlightMeta: { fontSize: 13, color: colors.textMuted, marginTop: -4, marginBottom: 12 },
    sessionChart: { gap: 10 },
    chartRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
    chartLabel: { width: 100, fontSize: 13, color: colors.text },
    chartTrack: {
      flex: 1,
      height: 12,
      borderRadius: 6,
      backgroundColor: colors.surfaceMuted,
      overflow: 'hidden',
    },
    chartFill: {
      height: '100%',
      borderRadius: 6,
      backgroundColor: colors.primary,
    },
    chartValue: { width: 28, textAlign: 'right', fontSize: 13, fontWeight: '700', color: colors.primaryDark },
    sessionHistory: {
      backgroundColor: colors.surface,
      borderRadius: 20,
      padding: 18,
      marginBottom: 16,
      borderWidth: 1,
      borderColor: colors.border,
      shadowColor: colors.cardShadow,
      shadowOffset: { width: 0, height: 4 },
      shadowOpacity: 0.12,
      shadowRadius: 12,
      elevation: 4,
    },
    sessionHistoryHeader: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'flex-start',
      gap: 12,
      marginBottom: 14,
    },
    sessionHistoryHeaderCopy: {
      flex: 1,
    },
    sessionHistoryTitle: { fontSize: 16, fontWeight: '800', color: colors.text },
    sessionHistorySubtitle: { fontSize: 13, color: colors.textMuted, marginTop: 4 },
    sessionHistoryToggle: {
      paddingHorizontal: 14,
      paddingVertical: 8,
      borderRadius: 10,
      backgroundColor: colors.surfaceMuted,
      borderWidth: 1,
      borderColor: colors.border,
    },
    sessionHistoryToggleText: {
      fontSize: 13,
      fontWeight: '700',
      color: colors.primaryDark,
    },
    sessionHistoryChart: { gap: 12 },
    sessionHistoryRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
    sessionHistoryMeta: { width: 120 },
    sessionHistoryDate: { fontSize: 11, color: colors.textMuted },
    sessionHistoryName: { fontSize: 14, fontWeight: '700', color: colors.text, marginTop: 2 },
    sessionHistoryTrack: {
      flex: 1,
      height: 14,
      borderRadius: 7,
      backgroundColor: colors.surfaceMuted,
      overflow: 'hidden',
    },
    sessionHistoryFill: {
      height: '100%',
      borderRadius: 7,
      backgroundColor: colors.accent,
    },
    sessionHistoryValue: { width: 28, textAlign: 'right', fontSize: 13, fontWeight: '700', color: colors.primaryDark },
    sessionMonths: {
      gap: 10,
    },
    sessionMonthSection: {
      borderRadius: 14,
      backgroundColor: colors.surfaceMuted,
      borderWidth: 1,
      borderColor: colors.border,
      overflow: 'hidden',
    },
    sessionMonthHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 12,
      paddingHorizontal: 14,
      paddingVertical: 12,
    },
    sessionMonthHeaderCopy: {
      flex: 1,
    },
    sessionMonthTitle: {
      fontSize: 15,
      fontWeight: '800',
      color: colors.text,
    },
    sessionMonthMeta: {
      marginTop: 2,
      fontSize: 12,
      color: colors.textMuted,
    },
    sessionMonthChevron: {
      width: 24,
      textAlign: 'center',
      fontSize: 20,
      lineHeight: 22,
      color: colors.primaryDark,
    },
    sessionMonthContent: {
      gap: 12,
      paddingHorizontal: 14,
      paddingBottom: 14,
    },
    activityPanel: {
      backgroundColor: colors.surface,
      borderRadius: 20,
      padding: 18,
      marginBottom: 16,
      borderWidth: 1,
      borderColor: colors.border,
      shadowColor: colors.cardShadow,
      shadowOffset: { width: 0, height: 4 },
      shadowOpacity: 0.12,
      shadowRadius: 12,
      elevation: 4,
    },
    activityStatsGrid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 10,
    },
    activityStatCard: {
      width: '48%',
      backgroundColor: colors.surfaceMuted,
      borderRadius: 14,
      padding: 14,
      borderWidth: 1,
      borderColor: colors.border,
    },
    activityStatValue: {
      fontSize: 24,
      fontWeight: '800',
      color: colors.text,
    },
    activityStatLabel: {
      marginTop: 4,
      fontSize: 12,
      color: colors.textMuted,
    },
    heatmapTitle: {
      marginTop: 18,
      fontSize: 16,
      fontWeight: '800',
      color: colors.text,
    },
    heatmapSubtitle: {
      marginTop: 4,
      marginBottom: 14,
      fontSize: 13,
      color: colors.textMuted,
    },
    heatmapWrap: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: 10,
    },
    heatmapLabels: {
      gap: 5,
    },
    heatmapLabel: {
      height: 15,
      fontSize: 11,
      color: colors.textMuted,
    },
    heatmapGrid: {
      flexDirection: 'row',
      gap: 5,
    },
    heatmapWeek: {
      gap: 5,
    },
    heatmapCell: {
      width: 15,
      height: 15,
      borderRadius: 4,
    },
    heatmapCellEmpty: {
      opacity: 0.3,
    },
    styleStats: {
      backgroundColor: colors.surface, borderRadius: 20, padding: 18, elevation: 4,
      shadowColor: colors.cardShadow, shadowOffset: { width: 0, height: 4 },
      shadowOpacity: 0.12, shadowRadius: 12,
      borderWidth: 1, borderColor: colors.border,
      marginBottom: 16,
    },
    styleRow: {
      flexDirection: 'row', alignItems: 'center', paddingVertical: 10,
      borderBottomWidth: 1, borderBottomColor: colors.border,
    },
    styleRowLast: {
      borderBottomWidth: 0,
    },
    styleIcon: { fontSize: 20, width: 36 },
    styleLabel: { flex: 1, fontSize: 15, color: colors.text },
    styleCount: { fontSize: 18, fontWeight: '700', color: colors.text },
    settingsButton: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: colors.surface,
      borderRadius: 20,
      padding: 18,
      borderWidth: 1,
      borderColor: colors.border,
      shadowColor: colors.cardShadow,
      shadowOffset: { width: 0, height: 4 },
      shadowOpacity: 0.12,
      shadowRadius: 12,
      elevation: 4,
      gap: 14,
    },
    settingsButtonIcon: {
      fontSize: 28,
    },
    settingsButtonContent: {
      flex: 1,
    },
    settingsButtonTitle: {
      fontSize: 17,
      fontWeight: '700',
      color: colors.text,
    },
    settingsButtonSubtitle: {
      fontSize: 13,
      color: colors.textMuted,
      marginTop: 2,
    },
    settingsButtonChevron: {
      fontSize: 28,
      color: colors.textMuted,
      fontWeight: '300',
    },
  });
}

function buildHeatmapWeeks(days: ActivityDay[]): Array<Array<ActivityDay | null>> {
  if (days.length === 0) {
    return [];
  }

  const weeks: Array<Array<ActivityDay | null>> = [];
  let currentWeek: Array<ActivityDay | null> = [];

  days.forEach((day) => {
    const weekday = getWeekdayIndex(day.date);
    if (currentWeek.length === 0) {
      for (let index = 0; index < weekday; index += 1) {
        currentWeek.push(null);
      }
    }

    currentWeek.push(day);
    if (currentWeek.length === 7) {
      weeks.push(currentWeek);
      currentWeek = [];
    }
  });

  if (currentWeek.length > 0) {
    while (currentWeek.length < 7) {
      currentWeek.push(null);
    }
    weeks.push(currentWeek);
  }

  return weeks;
}

function getWeekdayIndex(date: string): number {
  const weekday = new Date(`${date}T12:00:00`).getDay();
  return weekday === 0 ? 6 : weekday - 1;
}

function getHeatmapCellColor(ascentCount: number, maxCount: number, colors: AppColors): string {
  if (ascentCount <= 0) {
    return colors.backgroundMuted;
  }
  if (maxCount <= 1) {
    return colors.primarySoft;
  }

  const intensity = ascentCount / maxCount;
  if (intensity < 0.34) {
    return colors.primarySoft;
  }
  if (intensity < 0.67) {
    return colors.accent;
  }
  return colors.primaryDark;
}

interface SessionMonthSection {
  key: string;
  label: string;
  totalAscents: number;
  sessions: SessionSummary[];
}

function SessionHistoryRow({
  session,
  maxAscentCount,
  styles,
}: {
  session: SessionSummary;
  maxAscentCount: number;
  styles: ReturnType<typeof createStyles>;
}) {
  const widthPercent = `${Math.max((session.ascentCount / maxAscentCount) * 100, session.ascentCount > 0 ? 10 : 0)}%` as const;

  return (
    <View style={styles.sessionHistoryRow}>
      <View style={styles.sessionHistoryMeta}>
        <Text style={styles.sessionHistoryDate}>{formatStoredDate(session.date)}</Text>
        <Text style={styles.sessionHistoryName} numberOfLines={1}>
          {session.name}
        </Text>
      </View>
      <View style={styles.sessionHistoryTrack}>
        <View style={[styles.sessionHistoryFill, { width: widthPercent }]} />
      </View>
      <Text style={styles.sessionHistoryValue}>{session.ascentCount}</Text>
    </View>
  );
}

function buildSessionMonthSections(sessions: SessionSummary[]): SessionMonthSection[] {
  return sessions.reduce<SessionMonthSection[]>((grouped, session) => {
    const monthKey = session.date.slice(0, 7);
    const existingSection = grouped.find((section) => section.key === monthKey);

    if (existingSection) {
      existingSection.sessions.push(session);
      existingSection.totalAscents += session.ascentCount;
      return grouped;
    }

    grouped.push({
      key: monthKey,
      label: formatStoredDate(session.date, { month: 'long', year: 'numeric' }),
      totalAscents: session.ascentCount,
      sessions: [session],
    });
    return grouped;
  }, []);
}

function formatTimestamp(value: string): string {
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? value : parsed.toLocaleString('cs-CZ');
}
