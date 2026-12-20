import React, { useCallback, useMemo, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { RootStackParamList } from '../navigation/AppNavigator';
import { ListGroup, ListRow } from '../components/ListRow';
import { getSessionFeed, SessionFeedItem } from '../database/sessionRepository';
import { AppColors, useAppTheme, useThemedStyles } from '../theme';
import { radius, spacing, typography } from '../theme/tokens';
import { formatAscentCount, formatSessionCount } from '../utils/plural';
import { Screen, SectionLabel } from '../components/Screen';
import { EmptyState } from '../components/EmptyState';
import { Icon } from '../components/Icon';
import { formatSessionDuration, formatSessionTimeRange, formatStoredDate } from '../utils/date';

interface SessionMonthSection {
  key: string;
  label: string;
  totalAscents: number;
  sessions: SessionFeedItem[];
}

/**
 * Historie session jako feed.
 *
 * Dřív to byl souhrn po měsících se sloupcem počtu výstupů, ve kterém nešla
 * žádná session otevřít. Teď je každá session karta s tím podstatným - kde,
 * kdy, kolik a s kým - a klepnutím se otevře její detail se všemi výstupy.
 */
export function SessionHistoryScreen() {
  const styles = useThemedStyles(createStyles);
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const [refreshing, setRefreshing] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [sessions, setSessions] = useState<SessionFeedItem[]>([]);

  const loadSessions = useCallback(async () => {
    setSessions(await getSessionFeed());
    setLoaded(true);
  }, []);

  useFocusEffect(
    useCallback(() => {
      void loadSessions();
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

  const monthSections = useMemo(() => buildSessionMonthSections(sessions), [sessions]);

  if (loaded && sessions.length === 0) {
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

      {monthSections.map((section) => (
        <View key={section.key}>
          <View style={styles.monthHeader}>
            <SectionLabel>{section.label}</SectionLabel>
            <Text style={styles.monthMeta}>
              {formatSessionCount(section.sessions.length)} · {formatAscentCount(section.totalAscents)}
            </Text>
          </View>
          <View style={styles.feed}>
            {section.sessions.map((session) => (
              <SessionFeedCard
                key={session.id}
                session={session}
                onPress={() => navigation.navigate('SessionDetail', { sessionId: session.id })}
              />
            ))}
          </View>
        </View>
      ))}
    </Screen>
  );
}

function SessionFeedCard({ session, onPress }: { session: SessionFeedItem; onPress: () => void }) {
  const { colors } = useAppTheme();
  const styles = useThemedStyles(createStyles);

  const when = [
    formatStoredDate(session.date),
    formatSessionTimeRange(session.started_at, session.ended_at),
    formatSessionDuration(session.started_at, session.ended_at),
  ]
    .filter(Boolean)
    .join(' · ');

  const stats = [formatAscentCount(session.ascentCount)];
  if (session.ascentCount > 0) {
    stats.push(`${session.successfulAscents} slezeno`);
  }
  if (session.hardestGrade) {
    stats.push(`nejtěžší ${session.hardestGrade}`);
  }

  // Automatický název oblast už obsahuje, druhý řádek by ji jen opakoval.
  const showArea = Boolean(session.areaName) && !session.auto_name;

  return (
    <TouchableOpacity style={styles.card} onPress={onPress} activeOpacity={0.7}>
      <View style={styles.cardTop}>
        <Text style={styles.cardTitle} numberOfLines={2}>
          {session.name}
        </Text>
        {session.active ? (
          <View style={styles.activePill}>
            <Text style={styles.activePillText}>Probíhá</Text>
          </View>
        ) : null}
        <Icon name="chevron" size={16} color={colors.textMuted} />
      </View>
      {when ? <Text style={styles.cardMeta}>{when}</Text> : null}
      {showArea ? (
        <View style={styles.infoLine}>
          <Icon name="pin" size={13} color={colors.textMuted} />
          <Text style={styles.cardMeta} numberOfLines={1}>
            {session.areaName}
          </Text>
        </View>
      ) : null}
      <Text style={styles.cardStats}>{stats.join(' · ')}</Text>
      {session.partners ? (
        <View style={styles.infoLine}>
          <Icon name="friends" size={13} color={colors.textMuted} />
          <Text style={styles.cardMeta} numberOfLines={1}>
            {session.partners}
          </Text>
        </View>
      ) : null}
      {session.notes ? (
        <Text style={styles.cardNotes} numberOfLines={2}>
          {session.notes}
        </Text>
      ) : null}
    </TouchableOpacity>
  );
}

function buildSessionMonthSections(sessions: SessionFeedItem[]): SessionMonthSection[] {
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
    monthHeader: {
      flexDirection: 'row',
      alignItems: 'baseline',
      justifyContent: 'space-between',
      gap: spacing.md,
    },
    monthMeta: {
      ...typography.caption,
      color: colors.textMuted,
    },
    feed: {
      gap: spacing.md,
    },
    card: {
      backgroundColor: colors.surface,
      borderRadius: radius.card,
      borderWidth: 1,
      borderColor: colors.border,
      padding: spacing.lg,
      gap: spacing.xs,
    },
    cardTop: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
    },
    cardTitle: {
      ...typography.rowTitle,
      color: colors.text,
      flex: 1,
    },
    activePill: {
      backgroundColor: colors.primarySoft,
      borderRadius: radius.pill,
      paddingHorizontal: spacing.sm,
      paddingVertical: 2,
    },
    activePillText: {
      ...typography.caption,
      fontWeight: '700',
      color: colors.primaryDark,
    },
    cardMeta: {
      ...typography.caption,
      color: colors.textMuted,
      flexShrink: 1,
    },
    cardStats: {
      ...typography.caption,
      fontWeight: '600',
      color: colors.text,
      marginTop: spacing.xs,
    },
    infoLine: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.xs,
    },
    cardNotes: {
      ...typography.caption,
      color: colors.text,
      fontStyle: 'italic',
      marginTop: spacing.xs,
    },
  });
}
