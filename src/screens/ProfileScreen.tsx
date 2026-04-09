import React, { useState, useCallback, useEffect, useMemo } from 'react';
import { Alert, ScrollView, View, Text, StyleSheet, TouchableOpacity, TextInput } from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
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
import { DEFAULT_SYNC_SERVER_URL } from '../config/sync';
import { getSyncAccount, saveSyncAccount } from '../database/syncRepository';
import { syncNow } from '../services/syncService';
import type { RootStackParamList } from '../navigation/AppNavigator';
import { colors } from '../theme/colors';
import { formatStoredDate } from '../utils/date';

export function ProfileScreen() {
  const [routeStats, setRouteStats] = useState({ total: 0, synced: 0, unsynced: 0 });
  const [ascentStats, setAscentStats] = useState({ total: 0, onsights: 0, flashes: 0, redpoints: 0, topropes: 0, projects: 0, successRate: 0 });
  const [sessionStats, setSessionStats] = useState({ total: 0, activeCount: 0, latestCount: 0 });
  const [featuredSession, setFeaturedSession] = useState<SessionAnalytics | null>(null);
  const [recentSessions, setRecentSessions] = useState<SessionSummary[]>([]);
  const [allSessions, setAllSessions] = useState<SessionSummary[]>([]);
  const [showAllSessions, setShowAllSessions] = useState(false);
  const [expandedMonths, setExpandedMonths] = useState<Record<string, boolean>>({});
  const [activityAnalytics, setActivityAnalytics] = useState<ClimbingActivityAnalytics | null>(null);
  const [syncUsername, setSyncUsername] = useState('');
  const [syncEmail, setSyncEmail] = useState('');
  const [syncServerUrl, setSyncServerUrl] = useState(DEFAULT_SYNC_SERVER_URL);
  const [syncAccountId, setSyncAccountId] = useState<string | null>(null);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [savingSyncAccount, setSavingSyncAccount] = useState(false);
  const [syncingNow, setSyncingNow] = useState(false);
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();

  const loadProfileData = useCallback(() => {
    getAllRoutes().then((routes) => {
      setRouteStats({
        total: routes.length,
        synced: routes.filter((r) => r.synced).length,
        unsynced: routes.filter((r) => !r.synced).length,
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
    getSyncAccount().then((account) => {
      setSyncUsername(account.profile?.username ?? '');
      setSyncEmail(account.profile?.email ?? '');
      setSyncServerUrl(account.config.server_url || DEFAULT_SYNC_SERVER_URL);
      setSyncAccountId(account.profile?.id ?? null);
      setLastSyncedAt(account.config.last_synced_at);
    });
  }, []);

  useFocusEffect(
    useCallback(() => {
      loadProfileData();
    }, [loadProfileData])
  );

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

  const handleSaveSyncAccount = useCallback(async () => {
    setSavingSyncAccount(true);
    try {
      const account = await saveSyncAccount({
        username: syncUsername,
        email: syncEmail,
        serverUrl: syncServerUrl,
      });
      setSyncUsername(account.profile?.username ?? '');
      setSyncEmail(account.profile?.email ?? '');
      setSyncServerUrl(account.config.server_url);
      setSyncAccountId(account.profile?.id ?? null);
      setLastSyncedAt(account.config.last_synced_at);
      await loadProfileData();
      Alert.alert('Sync ucet ulozeny', 'Profil je pripraveny na synchronizaci.');
    } catch (error) {
      Alert.alert('Ulozeni selhalo', String(error));
    } finally {
      setSavingSyncAccount(false);
    }
  }, [loadProfileData, syncEmail, syncServerUrl, syncUsername]);

  const handleRunSync = useCallback(async () => {
    setSyncingNow(true);
    try {
      const summary = await syncNow();
      setLastSyncedAt(summary.lastSyncedAt);
      await loadProfileData();
      Alert.alert(
        'Synchronizace hotova',
        `Pushnuto: ${summary.pushed}\nStazeno: ${summary.upserted}\nSmazano: ${summary.deleted}`
      );
    } catch (error) {
      Alert.alert('Synchronizace selhala', String(error));
    } finally {
      setSyncingNow(false);
    }
  }, [loadProfileData]);

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <View style={styles.avatarContainer}>
        <View style={styles.avatar}>
          <Text style={styles.avatarText}>🧗</Text>
        </View>
        <Text style={styles.username}>Lokální uživatel</Text>
        <Text style={styles.subtitle}>Registrace bude dostupná po připojení k serveru</Text>
      </View>

      <View style={styles.syncPanel}>
        <Text style={styles.syncPanelTitle}>Sync ucet</Text>
        <Text style={styles.syncPanelSubtitle}>
          Jedno zarizeni je zatim vazane na jeden aktivni sync ucet. Verejny katalog tras je ale pristupny i bez nej.
        </Text>
        <Text style={styles.syncLabel}>Uzivatelske jmeno</Text>
        <TextInput
          style={styles.syncInput}
          value={syncUsername}
          onChangeText={setSyncUsername}
          placeholder="napr. honza"
          placeholderTextColor={colors.textMuted}
        />
        <Text style={styles.syncLabel}>Email / ID uctu</Text>
        <TextInput
          style={styles.syncInput}
          value={syncEmail}
          onChangeText={setSyncEmail}
          placeholder="napr. honza@example.com"
          placeholderTextColor={colors.textMuted}
          autoCapitalize="none"
          keyboardType="email-address"
        />
        <Text style={styles.syncLabel}>URL sync serveru</Text>
        <TextInput
          style={styles.syncInput}
          value={syncServerUrl}
          onChangeText={setSyncServerUrl}
          placeholder={DEFAULT_SYNC_SERVER_URL}
          placeholderTextColor={colors.textMuted}
          autoCapitalize="none"
        />
        <Text style={styles.syncStatusText}>
          {syncAccountId ? `Aktivni ucet: ${syncAccountId}` : 'Sync ucet zatim neni nastaveny.'}
        </Text>
        <Text style={styles.syncStatusText}>
          {lastSyncedAt ? `Posledni sync: ${formatTimestamp(lastSyncedAt)}` : 'Posledni sync: nikdy'}
        </Text>
        <View style={styles.syncActionRow}>
          <TouchableOpacity
            style={[styles.syncSecondaryButton, savingSyncAccount && styles.syncButtonDisabled]}
            onPress={handleSaveSyncAccount}
            disabled={savingSyncAccount}
          >
            <Text style={styles.syncSecondaryButtonText}>
              {savingSyncAccount ? 'Ukladam...' : 'Ulozit ucet'}
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.syncPrimaryButton, syncingNow && styles.syncButtonDisabled]}
            onPress={handleRunSync}
            disabled={syncingNow}
          >
            <Text style={styles.syncPrimaryButtonText}>
              {syncingNow ? 'Synchronizuji...' : 'Synchronizovat ted'}
            </Text>
          </TouchableOpacity>
        </View>
        <TouchableOpacity
          style={styles.syncCatalogButton}
          onPress={() => navigation.navigate('RouteCatalog')}
        >
          <Text style={styles.syncCatalogButtonText}>Otevrit otevrenou databazi cest</Text>
        </TouchableOpacity>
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
                    ? 'Všechny session jsou seskupené podle měsíců a každá sekce jde sbalit.'
                    : 'Zobrazené jsou poslední 3 session. Celou historii lze rozbalit po měsících.'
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
                  {showAllSessions ? 'Skrýt vše' : 'Zobrazit vše'}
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
                          { backgroundColor: getHeatmapCellColor(day?.ascentCount ?? 0, heatmapMax) },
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
        <View style={styles.styleRow}>
          <Text style={styles.styleIcon}>🎯</Text>
          <Text style={styles.styleLabel}>Projekt</Text>
          <Text style={styles.styleCount}>{ascentStats.projects}</Text>
        </View>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  content: { padding: 16, paddingBottom: 40 },
  avatarContainer: { alignItems: 'center', marginTop: 12, marginBottom: 20 },
  avatar: {
    width: 72, height: 72, borderRadius: 36,
    backgroundColor: colors.surfaceMuted, justifyContent: 'center',
    alignItems: 'center', marginBottom: 10,
    borderWidth: 1, borderColor: colors.border,
  },
  avatarText: { fontSize: 32 },
  username: { fontSize: 20, fontWeight: '700', color: colors.text },
  subtitle: { fontSize: 13, color: colors.textMuted, marginTop: 4, textAlign: 'center' },
  syncPanel: {
    backgroundColor: colors.surface,
    borderRadius: 14,
    padding: 14,
    marginBottom: 18,
    borderWidth: 1,
    borderColor: colors.border,
  },
  syncPanelTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: colors.text,
  },
  syncPanelSubtitle: {
    marginTop: 4,
    marginBottom: 12,
    fontSize: 12,
    lineHeight: 18,
    color: colors.textMuted,
  },
  syncLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.text,
    marginBottom: 6,
  },
  syncInput: {
    backgroundColor: colors.surfaceMuted,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 11,
    borderWidth: 1,
    borderColor: colors.border,
    color: colors.text,
    marginBottom: 10,
  },
  syncStatusText: {
    fontSize: 12,
    color: colors.primaryDark,
    marginTop: 2,
  },
  syncActionRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 12,
  },
  syncSecondaryButton: {
    flex: 1,
    borderRadius: 10,
    paddingVertical: 12,
    backgroundColor: colors.surfaceMuted,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
  },
  syncSecondaryButtonText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.text,
  },
  syncPrimaryButton: {
    flex: 1,
    borderRadius: 10,
    paddingVertical: 12,
    backgroundColor: colors.primary,
    alignItems: 'center',
  },
  syncPrimaryButtonText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.textOnDark,
  },
  syncButtonDisabled: {
    opacity: 0.65,
  },
  syncCatalogButton: {
    marginTop: 10,
    borderRadius: 10,
    paddingVertical: 12,
    backgroundColor: colors.surfaceDark,
    alignItems: 'center',
  },
  syncCatalogButtonText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.textOnDark,
  },
  sectionLabel: { fontSize: 16, fontWeight: '700', color: colors.text, marginBottom: 8, marginTop: 8 },
  statsRow: { flexDirection: 'row', gap: 10, marginBottom: 16 },
  statCard: {
    flex: 1, backgroundColor: colors.surface, borderRadius: 12,
    padding: 14, alignItems: 'center', elevation: 2,
    shadowColor: colors.cardShadow, shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.1, shadowRadius: 2,
    borderWidth: 1, borderColor: colors.border,
  },
  statNumber: { fontSize: 22, fontWeight: '800', color: colors.text },
  statLabel: { fontSize: 11, color: colors.textMuted, marginTop: 2 },
  sessionHighlight: {
    backgroundColor: colors.surface,
    borderRadius: 14,
    padding: 14,
    marginBottom: 18,
    borderWidth: 1,
    borderColor: colors.border,
  },
  sessionHighlightTitle: { fontSize: 13, fontWeight: '700', color: colors.textMuted },
  sessionHighlightName: { fontSize: 19, fontWeight: '800', color: colors.text, marginTop: 2, marginBottom: 10 },
  sessionHighlightMeta: { fontSize: 13, color: colors.textMuted, marginTop: -4, marginBottom: 10 },
  sessionChart: { gap: 8 },
  chartRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  chartLabel: { width: 96, fontSize: 12, color: colors.text },
  chartTrack: {
    flex: 1,
    height: 10,
    borderRadius: 999,
    backgroundColor: colors.surfaceMuted,
    overflow: 'hidden',
  },
  chartFill: {
    height: '100%',
    borderRadius: 999,
    backgroundColor: colors.primary,
  },
  chartValue: { width: 24, textAlign: 'right', fontSize: 12, fontWeight: '700', color: colors.primaryDark },
  sessionHistory: {
    backgroundColor: colors.surface,
    borderRadius: 14,
    padding: 14,
    marginBottom: 18,
    borderWidth: 1,
    borderColor: colors.border,
  },
  sessionHistoryHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: 12,
    marginBottom: 12,
  },
  sessionHistoryHeaderCopy: {
    flex: 1,
  },
  sessionHistoryTitle: { fontSize: 15, fontWeight: '800', color: colors.text },
  sessionHistorySubtitle: { fontSize: 12, color: colors.textMuted, marginTop: 4 },
  sessionHistoryToggle: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 999,
    backgroundColor: colors.surfaceMuted,
    borderWidth: 1,
    borderColor: colors.border,
  },
  sessionHistoryToggleText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.primaryDark,
  },
  sessionHistoryChart: { gap: 10 },
  sessionHistoryRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  sessionHistoryMeta: { width: 124 },
  sessionHistoryDate: { fontSize: 11, color: colors.textMuted },
  sessionHistoryName: { fontSize: 13, fontWeight: '700', color: colors.text, marginTop: 2 },
  sessionHistoryTrack: {
    flex: 1,
    height: 12,
    borderRadius: 999,
    backgroundColor: colors.surfaceMuted,
    overflow: 'hidden',
  },
  sessionHistoryFill: {
    height: '100%',
    borderRadius: 999,
    backgroundColor: colors.accent,
  },
  sessionHistoryValue: { width: 24, textAlign: 'right', fontSize: 12, fontWeight: '700', color: colors.primaryDark },
  sessionMonths: {
    marginTop: 14,
    gap: 10,
  },
  sessionMonthSection: {
    borderRadius: 12,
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
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  sessionMonthHeaderCopy: {
    flex: 1,
  },
  sessionMonthTitle: {
    fontSize: 14,
    fontWeight: '800',
    color: colors.text,
  },
  sessionMonthMeta: {
    marginTop: 2,
    fontSize: 11,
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
    gap: 10,
    paddingHorizontal: 12,
    paddingBottom: 12,
  },
  activityPanel: {
    backgroundColor: colors.surface,
    borderRadius: 14,
    padding: 14,
    marginBottom: 18,
    borderWidth: 1,
    borderColor: colors.border,
  },
  activityStatsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  activityStatCard: {
    width: '48%',
    backgroundColor: colors.surfaceMuted,
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: colors.border,
  },
  activityStatValue: {
    fontSize: 22,
    fontWeight: '800',
    color: colors.text,
  },
  activityStatLabel: {
    marginTop: 4,
    fontSize: 12,
    color: colors.textMuted,
  },
  heatmapTitle: {
    marginTop: 16,
    fontSize: 15,
    fontWeight: '800',
    color: colors.text,
  },
  heatmapSubtitle: {
    marginTop: 4,
    marginBottom: 12,
    fontSize: 12,
    color: colors.textMuted,
  },
  heatmapWrap: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
  },
  heatmapLabels: {
    gap: 4,
  },
  heatmapLabel: {
    height: 14,
    fontSize: 10,
    color: colors.textMuted,
  },
  heatmapGrid: {
    flexDirection: 'row',
    gap: 4,
  },
  heatmapWeek: {
    gap: 4,
  },
  heatmapCell: {
    width: 14,
    height: 14,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: colors.surface,
  },
  heatmapCellEmpty: {
    opacity: 0.35,
  },
  styleStats: {
    backgroundColor: colors.surface, borderRadius: 12, padding: 14, elevation: 2,
    shadowColor: colors.cardShadow, shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.1, shadowRadius: 2,
    borderWidth: 1, borderColor: colors.border,
  },
  styleRow: {
    flexDirection: 'row', alignItems: 'center', paddingVertical: 8,
    borderBottomWidth: 1, borderBottomColor: colors.border,
  },
  styleIcon: { fontSize: 18, width: 30 },
  styleLabel: { flex: 1, fontSize: 15, color: colors.text },
  styleCount: { fontSize: 17, fontWeight: '700', color: colors.text },
});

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

function getHeatmapCellColor(ascentCount: number, maxCount: number): string {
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

function SessionHistoryRow({ session, maxAscentCount }: { session: SessionSummary; maxAscentCount: number }) {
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
