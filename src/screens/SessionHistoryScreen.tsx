import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { LayoutAnimation, Platform, StyleSheet, Text, TouchableOpacity, UIManager, View } from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { RootStackParamList } from '../navigation/AppNavigator';
import { ListGroup, ListRow } from '../components/ListRow';
import {
  getActiveSessionSummary,
  getAllSessionSummaries,
  getLatestSessionSummary,
  getSessionAnalytics,
  SessionAnalytics,
  SessionSummary,
} from '../database/sessionRepository';
import { ASCENT_STYLES } from '../types';
import { AppColors, useAppTheme, useThemedStyles } from '../theme';
import { radius, spacing, typography } from '../theme/tokens';
import { formatAscentCount, formatSessionCount } from '../utils/plural';
import { Screen, SectionLabel } from '../components/Screen';
import { StatGrid } from '../components/StatGrid';
import { EmptyState } from '../components/EmptyState';
import { Icon } from '../components/Icon';
import { formatSessionTimeRange, formatStoredDate } from '../utils/date';

if (Platform.OS === 'android' && UIManager.setLayoutAnimationEnabledExperimental) {
  UIManager.setLayoutAnimationEnabledExperimental(true);
}


interface SessionMonthSection {
  key: string;
  label: string;
  totalAscents: number;
  sessions: SessionSummary[];
}

/**
 * Historie session. Vyčleněno z profilu, kde se o místo dělila
 * s osmi dalšími panely a musela se schovávat za přepínač "Vše / Skrýt".
 * Tady je rovnou kompletní, seskupená po měsících.
 */
export function SessionHistoryScreen() {
  const { colors } = useAppTheme();
  const styles = useThemedStyles(createStyles);
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const [refreshing, setRefreshing] = useState(false);
  const [featured, setFeatured] = useState<SessionAnalytics | null>(null);
  const [allSessions, setAllSessions] = useState<SessionSummary[]>([]);
  const [expandedMonths, setExpandedMonths] = useState<Record<string, boolean>>({});

  const loadSessions = useCallback(async () => {
    const [active, latest, all] = await Promise.all([
      getActiveSessionSummary(),
      getLatestSessionSummary(),
      getAllSessionSummaries(),
    ]);

    setAllSessions(all);

    const targetSessionId = active?.id ?? latest?.id ?? null;
    setFeatured(targetSessionId ? await getSessionAnalytics(targetSessionId) : null);
  }, []);

  useFocusEffect(
    useCallback(() => {
      loadSessions();
    }, [loadSessions])
  );

  const handleRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await loadSessions();
    } finally {
      setRefreshing(false);
    }
  }, [loadSessions]);

  const monthSections = useMemo(() => buildSessionMonthSections(allSessions), [allSessions]);

  // Nejnovější měsíc se otevře sám, starší zůstanou sbalené.
  useEffect(() => {
    setExpandedMonths((current) => {
      const next: Record<string, boolean> = {};
      monthSections.forEach((section, index) => {
        next[section.key] = current[section.key] ?? index === 0;
      });
      return next;
    });
  }, [monthSections]);

  const toggleMonth = useCallback((monthKey: string) => {
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    setExpandedMonths((current) => ({ ...current, [monthKey]: !current[monthKey] }));
  }, []);

  const maxAscentCount = allSessions.length > 0
    ? Math.max(...allSessions.map((session) => session.ascentCount), 1)
    : 1;
  const maxStyleCount = featured ? Math.max(...Object.values(featured.styleCounts), 1) : 1;

  if (allSessions.length === 0 && !featured) {
    return (
      <Screen scroll={false}>
        <EmptyState
          icon="history"
          title="Žádné session"
          description="Spusťte session v deníku a výstupy se do ní budou řadit automaticky."
        />
      </Screen>
    );
  }

  return (
    <Screen onRefresh={handleRefresh} refreshing={refreshing}>
      <ListGroup style={styles.friendsRow}>
        <ListRow
          icon="friends"
          title="Lézt s přáteli"
          subtitle="Propojte session a uvidíte výstupy ostatních"
          onPress={() => navigation.navigate('Friends')}
        />
      </ListGroup>
      {featured ? (
        <>
          <SectionLabel>{featured.session.active ? 'Aktivní session' : 'Poslední session'}</SectionLabel>
          <View style={styles.card}>
            <Text style={styles.cardTitle}>{featured.session.name}</Text>
            <Text style={styles.cardSubtitle}>
              Průměrná obtížnost:{' '}
              {featured.averageGradeLabel && featured.averageGradeSystem
                ? `${featured.averageGradeLabel} (${featured.averageGradeSystem})`
                : 'nedostupná'}
            </Text>
            <View style={styles.cardStats}>
              <StatGrid
                items={[
                  { label: 'Výstupů', value: featured.session.ascentCount },
                  { label: 'Slezeno', value: featured.successfulAscents, color: colors.primaryDark },
                  { label: 'Unikátní cesty', value: featured.uniqueRoutes },
                ]}
              />
            </View>
            <View style={styles.bars}>
              {ASCENT_STYLES.map(({ value: key, label }) => {
                const value = featured.styleCounts[key];
                const width = `${Math.max((value / maxStyleCount) * 100, value > 0 ? 8 : 0)}%` as const;
                return (
                  <View key={key} style={styles.barRow}>
                    <Text style={styles.barLabel}>{label}</Text>
                    <View style={styles.barTrack}>
                      <View style={[styles.barFill, { width }]} />
                    </View>
                    <Text style={styles.barValue}>{value}</Text>
                  </View>
                );
              })}
            </View>
          </View>
        </>
      ) : null}

      {monthSections.length > 0 ? (
        <>
          <SectionLabel>Všechny session</SectionLabel>
          <View style={styles.months}>
            {monthSections.map((section) => {
              const expanded = expandedMonths[section.key] ?? false;
              return (
                <View key={section.key} style={styles.monthSection}>
                  <TouchableOpacity
                    style={styles.monthHeader}
                    onPress={() => toggleMonth(section.key)}
                    activeOpacity={0.6}
                  >
                    <View style={styles.monthHeaderCopy}>
                      <Text style={styles.monthTitle}>{section.label}</Text>
                      <Text style={styles.monthMeta}>
                        {formatSessionCount(section.sessions.length)} ·{' '}
                        {formatAscentCount(section.totalAscents)}
                      </Text>
                    </View>
                    <Icon
                      name="chevron"
                      size={16}
                      color={colors.textMuted}
                      style={expanded ? styles.chevronOpen : undefined}
                    />
                  </TouchableOpacity>
                  {expanded ? (
                    <View style={styles.monthContent}>
                      {section.sessions.map((session) => {
                        const width = `${Math.max(
                          (session.ascentCount / maxAscentCount) * 100,
                          session.ascentCount > 0 ? 8 : 0
                        )}%` as const;
                        return (
                          <View key={session.id} style={styles.sessionRow}>
                            <View style={styles.sessionMeta}>
                              <Text style={styles.sessionName} numberOfLines={1}>
                                {session.name}
                              </Text>
                              <Text style={styles.sessionDate}>
                                {[
                                  formatStoredDate(session.date),
                                  formatSessionTimeRange(session.started_at, session.ended_at),
                                ]
                                  .filter(Boolean)
                                  .join(' · ')}
                              </Text>
                            </View>
                            <View style={styles.barTrack}>
                              <View style={[styles.barFill, { width }]} />
                            </View>
                            <Text style={styles.barValue}>{session.ascentCount}</Text>
                          </View>
                        );
                      })}
                    </View>
                  ) : null}
                </View>
              );
            })}
          </View>
        </>
      ) : null}
    </Screen>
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

function createStyles(colors: AppColors) {
  return StyleSheet.create({
    friendsRow: {
      marginBottom: spacing.sm,
    },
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
    },
    cardStats: {
      marginTop: spacing.lg,
      // Vnořená StatGrid nemá kreslit druhý okraj uvnitř karty.
      marginHorizontal: -spacing.xs,
    },
    bars: {
      marginTop: spacing.lg,
      gap: spacing.md,
    },
    barRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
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
    months: {
      backgroundColor: colors.surface,
      borderRadius: radius.card,
      borderWidth: 1,
      borderColor: colors.border,
      overflow: 'hidden',
    },
    monthSection: {
      borderBottomWidth: 1,
      borderBottomColor: colors.border,
    },
    monthHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      paddingHorizontal: spacing.lg,
      paddingVertical: spacing.md + 2,
    },
    monthHeaderCopy: {
      flex: 1,
    },
    monthTitle: {
      ...typography.rowTitle,
      color: colors.text,
      textTransform: 'capitalize',
    },
    monthMeta: {
      ...typography.caption,
      color: colors.textMuted,
      marginTop: 2,
    },
    chevronOpen: {
      transform: [{ rotate: '90deg' }],
    },
    monthContent: {
      paddingHorizontal: spacing.lg,
      paddingBottom: spacing.lg,
      gap: spacing.md,
    },
    sessionRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
    },
    sessionMeta: {
      width: 110,
    },
    sessionName: {
      ...typography.caption,
      fontWeight: '600',
      color: colors.text,
    },
    sessionDate: {
      fontSize: 11,
      color: colors.textMuted,
      marginTop: 1,
    },
  });
}
