import React, { useCallback, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { RouteProp, useFocusEffect, useNavigation, useRoute } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { RootStackParamList } from '../navigation/AppNavigator';
import {
  getSessionAnalytics,
  getSessionAreaName,
  getSessionAscents,
  SessionAnalytics,
  SessionAscentEntry,
  updateSession,
} from '../database/sessionRepository';
import { fetchLinkedSessionDetail, fetchLinkedSessions } from '../services/friendsService';
import { ASCENT_STYLES } from '../types';
import { AppColors, useAppTheme, useThemedStyles } from '../theme';
import { radius, spacing, typography } from '../theme/tokens';
import { Screen, SectionLabel } from '../components/Screen';
import { StatGrid } from '../components/StatGrid';
import { ListGroup, ListRow } from '../components/ListRow';
import { AscentRow } from '../components/AscentRow';
import { EmptyState } from '../components/EmptyState';
import { BottomSheet } from '../components/BottomSheet';
import { FormField, TextField } from '../components/Form';
import { Button } from '../components/Button';
import { Icon } from '../components/Icon';
import { useToast } from '../ui/toast';
import { formatSessionDuration, formatSessionTimeRange, formatStoredDate } from '../utils/date';

interface LinkedFriends {
  groupId: string;
  usernames: string[];
}

/**
 * Detail jedné session: kde a kdy, všechny výstupy, s kým a poznámky.
 *
 * „S kým“ má dva zdroje. Propojená společná session zná přátele s účtem,
 * ale jen online a jen ty, kdo pozvánku přijali. Volný text vyplní uživatel
 * sám a funguje i pro lidi bez aplikace a bez připojení.
 */
export function SessionDetailScreen() {
  const { colors } = useAppTheme();
  const styles = useThemedStyles(createStyles);
  const toast = useToast();
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { sessionId } = useRoute<RouteProp<RootStackParamList, 'SessionDetail'>>().params;

  const [analytics, setAnalytics] = useState<SessionAnalytics | null>(null);
  const [areaName, setAreaName] = useState<string | null>(null);
  const [ascents, setAscents] = useState<SessionAscentEntry[]>([]);
  const [linked, setLinked] = useState<LinkedFriends | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const [editVisible, setEditVisible] = useState(false);
  const [draftName, setDraftName] = useState('');
  const [draftPartners, setDraftPartners] = useState('');
  const [draftNotes, setDraftNotes] = useState('');
  const [saving, setSaving] = useState(false);

  const loadLinkedFriends = useCallback(async () => {
    // Jen online a jen s účtem. Bez připojení se sekce prostě neukáže,
    // detail session na tom nesmí záviset.
    try {
      const link = (await fetchLinkedSessions()).find((item) => item.sessionId === sessionId);
      if (!link) {
        setLinked(null);
        return;
      }
      const detail = await fetchLinkedSessionDetail(link.groupId);
      setLinked({
        groupId: link.groupId,
        usernames: detail.members
          .filter((member) => !member.isMe && member.status === 'joined')
          .map((member) => member.username),
      });
    } catch {
      setLinked(null);
    }
  }, [sessionId]);

  const load = useCallback(async () => {
    const [nextAnalytics, nextAreaName, nextAscents] = await Promise.all([
      getSessionAnalytics(sessionId),
      getSessionAreaName(sessionId),
      getSessionAscents(sessionId),
    ]);
    setAnalytics(nextAnalytics);
    setAreaName(nextAreaName);
    setAscents(nextAscents);
    setLoaded(true);
    void loadLinkedFriends();
  }, [loadLinkedFriends, sessionId]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load])
  );

  const handleRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await load();
    } finally {
      setRefreshing(false);
    }
  }, [load]);

  const session = analytics?.session ?? null;

  const openEdit = useCallback(() => {
    if (!session) {
      return;
    }
    setDraftName(session.name);
    setDraftPartners(session.partners);
    setDraftNotes(session.notes);
    setEditVisible(true);
  }, [session]);

  const handleSave = useCallback(async () => {
    if (!session) {
      return;
    }
    setSaving(true);
    try {
      const name = draftName.trim();
      const nameChanged = name !== session.name;
      await updateSession(session.id, {
        partners: draftPartners,
        notes: draftNotes,
        // Prázdný název vrátí automatické pojmenování, ručně změněný ho vypne.
        ...(name === ''
          ? { auto_name: true }
          : nameChanged
            ? { name, auto_name: false }
            : {}),
      });
      setEditVisible(false);
      await load();
    } catch (error) {
      toast.show({
        title: 'Session se nepodařilo uložit',
        message: error instanceof Error ? error.message : undefined,
      });
    } finally {
      setSaving(false);
    }
  }, [draftName, draftNotes, draftPartners, load, session, toast]);

  if (loaded && !analytics) {
    return (
      <Screen scroll={false}>
        <EmptyState icon="history" title="Session nenalezena" description="Session mezitím byla smazána." />
      </Screen>
    );
  }

  if (!analytics || !session) {
    return <Screen scroll={false}>{null}</Screen>;
  }

  const when = [
    formatStoredDate(session.date),
    formatSessionTimeRange(session.started_at, session.ended_at),
    formatSessionDuration(session.started_at, session.ended_at),
  ]
    .filter(Boolean)
    .join(' · ');
  const maxStyleCount = Math.max(...Object.values(analytics.styleCounts), 1);
  const usedStyles = ASCENT_STYLES.filter(({ value }) => analytics.styleCounts[value] > 0);

  return (
    <Screen onRefresh={handleRefresh} refreshing={refreshing}>
      <View style={styles.card}>
        <View style={styles.titleRow}>
          <Text style={styles.title}>{session.name}</Text>
          {session.active ? (
            <View style={styles.activePill}>
              <Text style={styles.activePillText}>Probíhá</Text>
            </View>
          ) : null}
        </View>
        {when ? <Text style={styles.meta}>{when}</Text> : null}
        {areaName ? (
          <View style={styles.infoLine}>
            <Icon name="pin" size={13} color={colors.textMuted} />
            <Text style={styles.meta}>{areaName}</Text>
          </View>
        ) : null}
        <View style={styles.stats}>
          <StatGrid
            items={[
              { label: 'Výstupů', value: session.ascentCount },
              { label: 'Slezeno', value: analytics.successfulAscents, color: colors.primaryDark },
              { label: 'Cest', value: analytics.uniqueRoutes },
            ]}
          />
        </View>
        {analytics.averageGradeLabel ? (
          <Text style={styles.meta}>Průměrná obtížnost slezených cest: {analytics.averageGradeLabel}</Text>
        ) : null}
        {usedStyles.length > 0 ? (
          <View style={styles.bars}>
            {usedStyles.map(({ value: key, label }) => {
              const value = analytics.styleCounts[key];
              const width = `${Math.max((value / maxStyleCount) * 100, 8)}%` as const;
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
        ) : null}
      </View>

      <SectionLabel>S kým</SectionLabel>
      <ListGroup>
        {linked && linked.usernames.length > 0 ? (
          <ListRow
            icon="friends"
            title="Společná session"
            subtitle={linked.usernames.join(', ')}
            onPress={() => navigation.navigate('LinkedSession', { groupId: linked.groupId })}
          />
        ) : null}
        <ListRow
          icon="pencil"
          title={session.partners || 'Doplnit, s kým jste lezli'}
          subtitle={session.partners ? 'Spolulezci' : undefined}
          onPress={openEdit}
        />
      </ListGroup>

      <SectionLabel>Poznámky</SectionLabel>
      <ListGroup>
        <ListRow
          icon="comment"
          title={session.notes || 'Přidat poznámku k session'}
          onPress={openEdit}
        />
      </ListGroup>

      <SectionLabel>Výstupy</SectionLabel>
      {ascents.length > 0 ? (
        <ListGroup>
          {ascents.map((entry) => (
            <View key={entry.ascent.id}>
              <AscentRow
                ascent={entry.ascent}
                route={{
                  name: entry.routeName,
                  grade: entry.routeGrade,
                  type: entry.routeType,
                  indoorColor: entry.routeIndoorColor,
                }}
                onPress={() => navigation.navigate('RouteDetail', { routeId: entry.ascent.route_id })}
              />
              {/* Session může být ve více oblastech či sektorech, proto u každého výstupu. */}
              {entry.sectorName || (entry.areaName && entry.areaName !== areaName) ? (
                <Text style={styles.ascentPlace} numberOfLines={1}>
                  {[entry.areaName !== areaName ? entry.areaName : null, entry.sectorName]
                    .filter(Boolean)
                    .join(' · ')}
                </Text>
              ) : null}
            </View>
          ))}
        </ListGroup>
      ) : (
        <Text style={styles.empty}>V této session zatím nejsou žádné výstupy.</Text>
      )}

      <BottomSheet
        visible={editVisible}
        title="Upravit session"
        onClose={() => setEditVisible(false)}
        footer={
          <View style={styles.sheetFooter}>
            <Button title="Zrušit" variant="ghost" onPress={() => setEditVisible(false)} style={styles.sheetButton} />
            <Button title="Uložit" onPress={() => void handleSave()} loading={saving} style={styles.sheetButton} />
          </View>
        }
      >
        <FormField label="Název" hint="Když název smažete, aplikace ho zase pojmenuje sama.">
          <TextField value={draftName} onChangeText={setDraftName} placeholder="Název session" />
        </FormField>
        <FormField label="S kým jste lezli" hint="Třeba i lidé, kteří aplikaci nemají.">
          <TextField value={draftPartners} onChangeText={setDraftPartners} placeholder="Jména spolulezců" />
        </FormField>
        <FormField label="Poznámky">
          <TextField
            value={draftNotes}
            onChangeText={setDraftNotes}
            placeholder="Podmínky, forma, co se povedlo…"
            multiline
          />
        </FormField>
      </BottomSheet>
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
      gap: spacing.xs,
    },
    titleRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
    },
    title: {
      ...typography.cardTitle,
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
    meta: {
      ...typography.caption,
      color: colors.textMuted,
    },
    infoLine: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.xs,
    },
    stats: {
      marginVertical: spacing.md,
      // Vnořená StatGrid nemá kreslit druhý okraj uvnitř karty.
      marginHorizontal: -spacing.xs,
    },
    bars: {
      marginTop: spacing.md,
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
    ascentPlace: {
      ...typography.caption,
      color: colors.textMuted,
      paddingHorizontal: spacing.lg,
      paddingBottom: spacing.sm,
      marginTop: -spacing.xs,
    },
    empty: {
      ...typography.caption,
      color: colors.textMuted,
    },
    sheetFooter: {
      flexDirection: 'row',
      gap: spacing.md,
    },
    sheetButton: {
      flex: 1,
    },
  });
}
