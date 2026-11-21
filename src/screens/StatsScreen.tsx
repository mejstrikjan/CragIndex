import React, { useCallback, useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { getAllRoutes } from '../database/routeRepository';
import {
  ActivityAnalytics,
  getActivityAnalytics,
  getAllAscents,
} from '../database/ascentRepository';
import { AppColors, useAppTheme, useThemedStyles } from '../theme';
import { radius, spacing, typography } from '../theme/tokens';
import { Screen, SectionLabel } from '../components/Screen';
import { StatGrid } from '../components/StatGrid';
import { buildHeatmapWeeks, getHeatmapCellColor } from '../utils/activity';

const ASCENT_STYLES = [
  { key: 'onsight', label: 'On-sight' },
  { key: 'flash', label: 'Flash' },
  { key: 'redpoint', label: 'Redpoint' },
  { key: 'toprope', label: 'Top rope' },
  { key: 'project', label: 'Projekt' },
] as const;

type AscentStyleKey = (typeof ASCENT_STYLES)[number]['key'];

/**
 * Statistiky a aktivita. Dřív to byly čtyři oddělené bloky na konci profilu
 * (statistiky cest, deníku, rozpad stylů a heatmapa), které se navzájem
 * překrývaly a opakovaly stejná čísla.
 */
export function StatsScreen() {
  const { colors } = useAppTheme();
  const styles = useThemedStyles(createStyles);
  const [refreshing, setRefreshing] = useState(false);
  const [routeStats, setRouteStats] = useState({ total: 0, synced: 0, unsynced: 0, published: 0 });
  const [ascentStats, setAscentStats] = useState({ total: 0, successRate: 0 });
  const [styleCounts, setStyleCounts] = useState<Record<AscentStyleKey, number>>({
    onsight: 0,
    flash: 0,
    redpoint: 0,
    toprope: 0,
    project: 0,
  });
  const [activity, setActivity] = useState<ActivityAnalytics | null>(null);

  const loadStats = useCallback(async () => {
    const [routes, ascents, activityAnalytics] = await Promise.all([
      getAllRoutes(),
      getAllAscents(),
      getActivityAnalytics(),
    ]);

    setRouteStats({
      total: routes.length,
      synced: routes.filter((route) => route.synced).length,
      unsynced: routes.filter((route) => !route.synced).length,
      published: routes.filter((route) => route.published_to_catalog).length,
    });

    const succeeded = ascents.filter((ascent) => ascent.success).length;
    setAscentStats({
      total: ascents.length,
      successRate: ascents.length > 0 ? Math.round((succeeded / ascents.length) * 100) : 0,
    });

    setStyleCounts({
      onsight: ascents.filter((ascent) => ascent.style === 'onsight').length,
      flash: ascents.filter((ascent) => ascent.style === 'flash').length,
      redpoint: ascents.filter((ascent) => ascent.style === 'redpoint').length,
      toprope: ascents.filter((ascent) => ascent.style === 'toprope').length,
      project: ascents.filter((ascent) => ascent.style === 'project').length,
    });

    setActivity(activityAnalytics);
  }, []);

  useFocusEffect(
    useCallback(() => {
      loadStats();
    }, [loadStats])
  );

  const handleRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await loadStats();
    } finally {
      setRefreshing(false);
    }
  }, [loadStats]);

  const heatmapWeeks = useMemo(
    () => buildHeatmapWeeks(activity?.heatmap ?? []),
    [activity]
  );
  const heatmapMax = useMemo(
    () => Math.max(...(activity?.heatmap.map((day) => day.ascentCount) ?? [0]), 0),
    [activity]
  );
  const maxStyleCount = Math.max(...Object.values(styleCounts), 1);

  return (
    <Screen onRefresh={handleRefresh} refreshing={refreshing}>
      <SectionLabel>Výstupy</SectionLabel>
      <StatGrid
        items={[
          { label: 'Celkem', value: ascentStats.total },
          { label: 'Úspěšnost', value: `${ascentStats.successRate}%`, color: colors.primaryDark },
        ]}
      />

      <SectionLabel>Rozpad podle stylu</SectionLabel>
      <View style={styles.card}>
        {ASCENT_STYLES.map(({ key, label }, index) => {
          const value = styleCounts[key];
          const width = `${Math.max((value / maxStyleCount) * 100, value > 0 ? 8 : 0)}%` as const;
          return (
            <View key={key} style={[styles.barRow, index > 0 && styles.barRowSpaced]}>
              <Text style={styles.barLabel}>{label}</Text>
              <View style={styles.barTrack}>
                <View style={[styles.barFill, { width }]} />
              </View>
              <Text style={styles.barValue}>{value}</Text>
            </View>
          );
        })}
      </View>

      <SectionLabel>Cesty</SectionLabel>
      <StatGrid
        variant="grid"
        items={[
          { label: 'Celkem', value: routeStats.total },
          { label: 'Zveřejněno', value: routeStats.published, color: colors.primaryDark },
          { label: 'Synchronizováno', value: routeStats.synced, color: colors.primaryDark },
          { label: 'Nesynchronizováno', value: routeStats.unsynced, color: colors.warning },
        ]}
      />

      {activity ? (
        <>
          <SectionLabel>Aktivita</SectionLabel>
          <StatGrid
            variant="grid"
            items={[
              { label: 'Aktuální streak', value: activity.currentStreak },
              { label: 'Nejdelší streak', value: activity.longestStreak },
              { label: 'Výstupů za 7 dní', value: activity.ascentsLast7Days },
              { label: 'Výstupů za 30 dní', value: activity.ascentsLast30Days },
            ]}
          />

          <View style={styles.card}>
            <Text style={styles.cardTitle}>Heatmapa posledních týdnů</Text>
            <Text style={styles.cardSubtitle}>
              {activity.activeDays} aktivních dnů. Tmavší pole znamená víc výstupů.
            </Text>
            <View style={styles.heatmapWrap}>
              <View style={styles.heatmapLabels}>
                {['Po', 'Út', 'St', 'Čt', 'Pá', 'So', 'Ne'].map((label) => (
                  <Text key={label} style={styles.heatmapLabel}>
                    {label}
                  </Text>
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
    barRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
    },
    barRowSpaced: {
      marginTop: spacing.md,
    },
    barLabel: {
      ...typography.caption,
      color: colors.text,
      width: 84,
    },
    barTrack: {
      flex: 1,
      height: 8,
      borderRadius: radius.pill,
      backgroundColor: colors.backgroundMuted,
      overflow: 'hidden',
    },
    barFill: {
      height: '100%',
      borderRadius: radius.pill,
      backgroundColor: colors.primary,
    },
    barValue: {
      ...typography.caption,
      fontWeight: '700',
      color: colors.text,
      width: 28,
      textAlign: 'right',
    },
    heatmapWrap: {
      flexDirection: 'row',
      gap: spacing.sm,
      marginTop: spacing.lg,
    },
    heatmapLabels: {
      justifyContent: 'space-between',
      paddingVertical: 1,
    },
    heatmapLabel: {
      fontSize: 9,
      color: colors.textMuted,
      height: 14,
      lineHeight: 14,
    },
    heatmapGrid: {
      flex: 1,
      flexDirection: 'row',
      gap: 3,
    },
    heatmapWeek: {
      flex: 1,
      gap: 3,
    },
    heatmapCell: {
      height: 14,
      borderRadius: 3,
    },
    heatmapCellEmpty: {
      backgroundColor: 'transparent',
    },
  });
}
