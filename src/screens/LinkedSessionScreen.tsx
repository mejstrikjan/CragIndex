import React, { useCallback, useState } from 'react';
import { Alert, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { RouteProp, useFocusEffect, useNavigation, useRoute } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { RootStackParamList } from '../navigation/AppNavigator';
import { AscentStyle } from '../types';
import { AppColors, useAppTheme, useThemedStyles } from '../theme';
import { radius, spacing, typography } from '../theme/tokens';
import { AscentStyleMark } from '../components/AscentStyleMark';
import { BottomSheet } from '../components/BottomSheet';
import { Button } from '../components/Button';
import { EmptyState } from '../components/EmptyState';
import { Icon } from '../components/Icon';
import { Screen, SectionHint, SectionLabel } from '../components/Screen';
import { SkeletonRowList } from '../components/Skeleton';
import { useToast } from '../ui/toast';
import { formatSessionTimeRange, formatStoredDate } from '../utils/date';
import { formatAscentCount } from '../utils/plural';
import { syncNow } from '../services/syncService';
import {
  fetchFriendsOverview,
  fetchLinkedSessionDetail,
  fetchLinkedSessions,
  Friend,
  inviteFriendsToSession,
  leaveLinkedSession,
  LinkedSessionDetail,
  LinkedSessionMember,
} from '../services/friendsService';

/**
 * Společná session: vlastní výstupy a výstupy přátel vedle sebe.
 *
 * Cizí výstupy jsou jen ke čtení a nikam se neukládají - při každém otevření
 * se načtou ze serveru. Bez připojení se proto obrazovka neukáže; vlastní
 * session je dál celá v deníku.
 */
export function LinkedSessionScreen() {
  const { colors } = useAppTheme();
  const styles = useThemedStyles(createStyles);
  const toast = useToast();
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { groupId } = useRoute<RouteProp<RootStackParamList, 'LinkedSession'>>().params;

  const [detail, setDetail] = useState<LinkedSessionDetail | null>(null);
  const [mySessionId, setMySessionId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState('');

  const [inviteVisible, setInviteVisible] = useState(false);
  const [friends, setFriends] = useState<Friend[]>([]);
  const [selected, setSelected] = useState<Record<string, boolean>>({});
  const [inviting, setInviting] = useState(false);

  const load = useCallback(
    async (options: { syncFirst?: boolean } = {}) => {
      try {
        if (options.syncFirst) {
          // Ať server zná i výstupy zapsané před chvílí. Když sync selže,
          // zobrazí se aspoň to, co už na serveru je.
          await syncNow().catch(() => undefined);
        }
        const [nextDetail, linked] = await Promise.all([
          fetchLinkedSessionDetail(groupId),
          fetchLinkedSessions(),
        ]);
        setDetail(nextDetail);
        setMySessionId(linked.find((item) => item.groupId === groupId)?.sessionId ?? null);
        setLoadError('');
      } catch (error) {
        setLoadError(error instanceof Error ? error.message : String(error));
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [groupId]
  );

  useFocusEffect(
    useCallback(() => {
      void load({ syncFirst: true });
    }, [load])
  );

  const openInvite = useCallback(async () => {
    try {
      const overview = await fetchFriendsOverview();
      const memberIds = new Set((detail?.members ?? []).map((member) => member.userId));
      setFriends(overview.friends.filter((friend) => !memberIds.has(friend.userId)));
      setSelected({});
      setInviteVisible(true);
    } catch (error) {
      toast.show({
        title: 'Přátele se nepovedlo načíst',
        message: error instanceof Error ? error.message : String(error),
        variant: 'error',
      });
    }
  }, [detail, toast]);

  const handleInvite = useCallback(async () => {
    const ids = Object.keys(selected).filter((id) => selected[id]);
    if (!mySessionId || ids.length === 0) {
      return;
    }
    setInviting(true);
    try {
      const result = await inviteFriendsToSession(mySessionId, ids);
      setInviteVisible(false);
      toast.show({
        title: result.invitedUserIds.length > 0 ? 'Pozvánky odeslány' : 'Nikdo nový nepřibyl',
        variant: 'success',
      });
      await load();
    } catch (error) {
      toast.show({
        title: 'Pozvání se nepovedlo',
        message: error instanceof Error ? error.message : String(error),
        variant: 'error',
      });
    } finally {
      setInviting(false);
    }
  }, [load, mySessionId, selected, toast]);

  const handleLeave = useCallback(() => {
    Alert.alert(
      'Odejít ze společné session?',
      'Vaše session i výstupy vám v deníku zůstanou. Ostatní je přestanou vidět a vy přestanete vidět jejich.',
      [
        { text: 'Zrušit', style: 'cancel' },
        {
          text: 'Odejít',
          style: 'destructive',
          onPress: async () => {
            try {
              await leaveLinkedSession(groupId);
              navigation.goBack();
            } catch (error) {
              toast.show({
                title: 'Odchod se nepovedl',
                message: error instanceof Error ? error.message : String(error),
                variant: 'error',
              });
            }
          },
        },
      ]
    );
  }, [groupId, navigation, toast]);

  if (loading) {
    return (
      <Screen>
        <SkeletonRowList rows={5} />
      </Screen>
    );
  }

  if (!detail) {
    return (
      <Screen scroll={false}>
        <EmptyState
          icon="cloud"
          title="Společnou session se nepovedlo načíst"
          description={loadError || 'Výstupy přátel se načítají ze serveru a potřebují připojení.'}
          actionTitle="Zkusit znovu"
          onAction={() => {
            setLoading(true);
            void load();
          }}
        />
      </Screen>
    );
  }

  return (
    <Screen
      onRefresh={() => {
        setRefreshing(true);
        return load({ syncFirst: true });
      }}
      refreshing={refreshing}
    >
      {detail.members.map((member) => (
        <MemberCard key={member.userId} member={member} />
      ))}

      {detail.hiddenMemberCount > 0 ? (
        <SectionHint>
          {`Dalších účastníků: ${detail.hiddenMemberCount}. Nejsou mezi vašimi přáteli, takže se navzájem nevidíte.`}
        </SectionHint>
      ) : null}

      <View style={styles.footer}>
        <Button title="Pozvat přátele" variant="secondary" onPress={() => void openInvite()} />
        <Button title="Odejít ze společné session" variant="ghost" onPress={handleLeave} />
      </View>
      <SectionHint>
        Výstupy přátel jsou jen ke čtení. Sdílí se cesta, obtížnost a styl, poznámky ne.
      </SectionHint>

      <BottomSheet
        visible={inviteVisible}
        title="Pozvat přátele"
        subtitle="Pozvaní uvidí vaše výstupy z této session"
        onClose={() => setInviteVisible(false)}
        footer={
          <Button
            title="Pozvat"
            fullWidth
            loading={inviting}
            disabled={!Object.values(selected).some(Boolean)}
            onPress={() => void handleInvite()}
          />
        }
      >
        {friends.length === 0 ? (
          <SectionHint>Všichni vaši přátelé už tu jsou, nebo zatím žádné nemáte.</SectionHint>
        ) : (
          <View style={styles.choices}>
            {friends.map((friend) => {
              const active = Boolean(selected[friend.userId]);
              return (
                <TouchableOpacity
                  key={friend.userId}
                  style={[styles.choice, active && styles.choiceActive]}
                  onPress={() =>
                    setSelected((current) => ({ ...current, [friend.userId]: !current[friend.userId] }))
                  }
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: active }}
                  activeOpacity={0.7}
                >
                  <Text style={styles.choiceText} numberOfLines={1}>
                    {friend.username}
                  </Text>
                  {active ? <Icon name="check" size={16} color={colors.primary} /> : null}
                </TouchableOpacity>
              );
            })}
          </View>
        )}
      </BottomSheet>
    </Screen>
  );
}

function MemberCard({ member }: { member: LinkedSessionMember }) {
  const { colors } = useAppTheme();
  const styles = useThemedStyles(createStyles);
  const sent = member.ascents.filter((ascent) => ascent.success).length;

  let status: string;
  if (member.status === 'invited') {
    status = 'Pozvánka čeká na přijetí';
  } else if (!member.session) {
    status = 'Session se zatím nesynchronizovala';
  } else {
    status = [
      member.session.areaName,
      formatStoredDate(member.session.date),
      member.session.startedAt
        ? formatSessionTimeRange(member.session.startedAt, member.session.endedAt)
        : null,
      member.session.active ? 'právě leze' : null,
    ]
      .filter(Boolean)
      .join(' · ');
  }

  return (
    <View style={styles.member}>
      <SectionLabel>{member.isMe ? `${member.username} (vy)` : member.username}</SectionLabel>
      <View style={styles.card}>
        <Text style={styles.status}>{status}</Text>
        {member.status === 'joined' && member.session ? (
          <Text style={styles.summary}>
            {member.ascents.length === 0
              ? 'Zatím žádný výstup'
              : `${formatAscentCount(member.ascents.length)} · slezeno ${sent}`}
          </Text>
        ) : null}
        {member.ascents.map((ascent) => (
          <View key={ascent.id} style={styles.ascent}>
            <Icon
              name={ascent.success ? 'check' : 'close'}
              size={14}
              color={ascent.success ? colors.success : colors.textMuted}
            />
            <View style={styles.ascentCopy}>
              <Text style={styles.ascentName} numberOfLines={1}>
                {ascent.routeName || 'Cesta bez názvu'}
              </Text>
              <AscentStyleMark style={ascent.style as AscentStyle} />
            </View>
            <Text style={styles.grade}>{ascent.grade}</Text>
          </View>
        ))}
      </View>
    </View>
  );
}

function createStyles(colors: AppColors) {
  return StyleSheet.create({
    member: {
      marginBottom: spacing.sm,
    },
    card: {
      backgroundColor: colors.surface,
      borderRadius: radius.card,
      borderWidth: 1,
      borderColor: colors.border,
      padding: spacing.lg,
      gap: spacing.sm,
    },
    status: {
      ...typography.caption,
      color: colors.textMuted,
    },
    summary: {
      ...typography.rowTitle,
      color: colors.text,
    },
    ascent: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      paddingTop: spacing.sm,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: colors.border,
    },
    ascentCopy: {
      flex: 1,
      gap: 2,
    },
    ascentName: {
      ...typography.rowTitle,
      color: colors.text,
    },
    grade: {
      ...typography.cardTitle,
      color: colors.text,
    },
    footer: {
      gap: spacing.sm,
      marginTop: spacing.lg,
    },
    choices: {
      gap: spacing.sm,
    },
    choice: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.md,
      paddingHorizontal: spacing.lg,
      paddingVertical: spacing.md,
      borderRadius: radius.control,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surface,
    },
    choiceActive: {
      borderColor: colors.primary,
      backgroundColor: colors.primarySoft,
    },
    choiceText: {
      ...typography.rowTitle,
      color: colors.text,
      flex: 1,
    },
  });
}
