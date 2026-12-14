import React, { useCallback, useState } from 'react';
import { Alert, Share, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { RootStackParamList } from '../navigation/AppNavigator';
import { AppColors, useThemedStyles } from '../theme';
import { radius, spacing, typography } from '../theme/tokens';
import { BottomSheet } from '../components/BottomSheet';
import { Button } from '../components/Button';
import { EmptyState } from '../components/EmptyState';
import { FormField, TextField } from '../components/Form';
import { ListGroup, ListRow } from '../components/ListRow';
import { QrCode } from '../components/QrCode';
import { Screen, SectionHint, SectionLabel } from '../components/Screen';
import { SkeletonRowList } from '../components/Skeleton';
import { useToast } from '../ui/toast';
import { formatStoredDate } from '../utils/date';
import { getAllSessionSummaries, SessionSummary } from '../database/sessionRepository';
import { syncNow } from '../services/syncService';
import {
  addFriendByCode,
  blockUser,
  fetchFriendsOverview,
  fetchLinkedSessions,
  formatFriendCode,
  Friend,
  FriendsOverview,
  getSessionToLink,
  inviteFriendsToSession,
  joinLinkedSession,
  leaveLinkedSession,
  LinkedSessionSummary,
  regenerateFriendCode,
  removeFriend,
  reportUser,
  SessionInvite,
  unblockUser,
} from '../services/friendsService';

/**
 * Přátelé: vlastní kód, přidání kódem nebo QR, pozvánky a společné session.
 *
 * Uživatelé se nedají vyhledat. Jediná cesta k přátelství je kód, který si
 * dva lidé předají sami, takže se tu nikdy neobjeví žádost od cizího člověka.
 */
export function FriendsScreen() {
  const styles = useThemedStyles(createStyles);
  const toast = useToast();
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();

  const [overview, setOverview] = useState<FriendsOverview | null>(null);
  const [linked, setLinked] = useState<LinkedSessionSummary[]>([]);
  const [localSessions, setLocalSessions] = useState<Record<string, SessionSummary>>({});
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState('');

  const [codeInput, setCodeInput] = useState('');
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState(false);

  const [selectedFriend, setSelectedFriend] = useState<Friend | null>(null);
  const [reportTarget, setReportTarget] = useState<Friend | null>(null);
  const [reportReason, setReportReason] = useState('');

  const load = useCallback(async () => {
    try {
      const [nextOverview, nextLinked, sessions] = await Promise.all([
        fetchFriendsOverview(),
        fetchLinkedSessions(),
        getAllSessionSummaries(),
      ]);
      setOverview(nextOverview);
      setLinked(nextLinked);
      setLocalSessions(Object.fromEntries(sessions.map((session) => [session.id, session])));
      setLoadError('');
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : String(error));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load])
  );

  const showError = useCallback(
    (title: string, error: unknown) => {
      toast.show({
        title,
        message: error instanceof Error ? error.message : String(error),
        variant: 'error',
        durationMs: 5200,
      });
    },
    [toast]
  );

  const handleAddByCode = useCallback(async () => {
    if (!codeInput.trim()) {
      return;
    }
    setAdding(true);
    try {
      const result = await addFriendByCode(codeInput);
      setCodeInput('');
      toast.show({
        title: result.created ? 'Přítel přidán' : 'Už jste přátelé',
        message: result.friend.username,
        variant: 'success',
      });
      await load();
    } catch (error) {
      showError('Přidání se nepovedlo', error);
    } finally {
      setAdding(false);
    }
  }, [codeInput, load, showError, toast]);

  const handleShareCode = useCallback(async () => {
    if (!overview) {
      return;
    }
    await Share.share({
      message: `Přidej si mě v CragIndexu mezi přátele. Můj kód: ${formatFriendCode(overview.code)}`,
    }).catch(() => undefined);
  }, [overview]);

  const handleRegenerateCode = useCallback(() => {
    Alert.alert(
      'Vytvořit nový kód?',
      'Starý kód i QR přestanou platit. Stávající přátelé vám zůstanou.',
      [
        { text: 'Zrušit', style: 'cancel' },
        {
          text: 'Vytvořit nový',
          onPress: async () => {
            try {
              const next = await regenerateFriendCode();
              setOverview((current) => (current ? { ...current, ...next } : current));
              toast.show({ title: 'Máte nový kód', variant: 'success' });
            } catch (error) {
              showError('Kód se nepovedlo vyměnit', error);
            }
          },
        },
      ]
    );
  }, [showError, toast]);

  /** Pozve přítele do běžící (nebo poslední) session. */
  const handleInvite = useCallback(
    async (friend: Friend) => {
      setSelectedFriend(null);
      const session = await getSessionToLink();
      if (!session) {
        Alert.alert('Žádná session', 'Nejdřív začněte session v deníku, pak do ní můžete někoho pozvat.');
        return;
      }

      Alert.alert(
        `Pozvat do session „${session.name}“?`,
        `${friend.username} uvidí cesty a styl vašich výstupů z této session. Poznámky ani zbytek deníku ne.`,
        [
          { text: 'Zrušit', style: 'cancel' },
          {
            text: 'Pozvat',
            onPress: async () => {
              setBusy(true);
              try {
                const result = await inviteFriendsToSession(session.id, [friend.userId]);
                // Session musí být na serveru, aby ji přítel uviděl.
                void syncNow().catch(() => undefined);
                toast.show({
                  title: result.invitedUserIds.length > 0 ? 'Pozvánka odeslána' : 'Pozvánka už čeká',
                  message: friend.username,
                  variant: 'success',
                });
                await load();
              } catch (error) {
                showError('Pozvání se nepovedlo', error);
              } finally {
                setBusy(false);
              }
            },
          },
        ]
      );
    },
    [load, showError, toast]
  );

  const handleAcceptInvite = useCallback(
    async (invite: SessionInvite) => {
      const session = await getSessionToLink();
      if (!session) {
        Alert.alert(
          'Žádná session',
          'Pozvánku přijmete tím, že k ní připojíte svoji session. Nejdřív ji začněte v deníku.'
        );
        return;
      }
      if (linked.some((item) => item.sessionId === session.id)) {
        Alert.alert(
          'Session už je propojená',
          `Session „${session.name}“ už patří k jiné společné session. Začněte novou, nebo z té původní odejděte.`
        );
        return;
      }

      Alert.alert(
        'Přijmout pozvánku?',
        `Propojí se vaše session „${session.name}“ (${formatStoredDate(session.date)}). Účastníci z řad vašich přátel uvidí cesty a styl výstupů z ní, poznámky ne.`,
        [
          { text: 'Zrušit', style: 'cancel' },
          {
            text: 'Propojit',
            onPress: async () => {
              setBusy(true);
              try {
                await joinLinkedSession(invite.groupId, session.id);
                void syncNow().catch(() => undefined);
                navigation.navigate('LinkedSession', { groupId: invite.groupId });
              } catch (error) {
                showError('Propojení se nepovedlo', error);
              } finally {
                setBusy(false);
              }
            },
          },
        ]
      );
    },
    [linked, navigation, showError]
  );

  const handleDeclineInvite = useCallback(
    async (invite: SessionInvite) => {
      try {
        await leaveLinkedSession(invite.groupId);
        await load();
      } catch (error) {
        showError('Odmítnutí se nepovedlo', error);
      }
    },
    [load, showError]
  );

  const handleRemove = useCallback(
    (friend: Friend) => {
      setSelectedFriend(null);
      Alert.alert(
        'Odebrat z přátel?',
        `${friend.username} přestane vidět vaše propojené session a vy jeho. Dozvědět se to nemusí.`,
        [
          { text: 'Zrušit', style: 'cancel' },
          {
            text: 'Odebrat',
            style: 'destructive',
            onPress: async () => {
              try {
                await removeFriend(friend.userId);
                await load();
              } catch (error) {
                showError('Odebrání se nepovedlo', error);
              }
            },
          },
        ]
      );
    },
    [load, showError]
  );

  const handleBlock = useCallback(
    (friend: Friend) => {
      setSelectedFriend(null);
      Alert.alert(
        'Zablokovat uživatele?',
        `${friend.username} zmizí z přátel a už si vás nepřidá, ani kdyby měl váš kód.`,
        [
          { text: 'Zrušit', style: 'cancel' },
          {
            text: 'Zablokovat',
            style: 'destructive',
            onPress: async () => {
              try {
                await blockUser(friend.userId);
                await load();
              } catch (error) {
                showError('Zablokování se nepovedlo', error);
              }
            },
          },
        ]
      );
    },
    [load, showError]
  );

  const handleUnblock = useCallback(
    async (user: Friend) => {
      try {
        await unblockUser(user.userId);
        await load();
      } catch (error) {
        showError('Odblokování se nepovedlo', error);
      }
    },
    [load, showError]
  );

  const handleSendReport = useCallback(async () => {
    if (!reportTarget) {
      return;
    }
    setBusy(true);
    try {
      await reportUser(reportTarget.userId, reportReason);
      setReportTarget(null);
      setReportReason('');
      toast.show({
        title: 'Nahlášení odesláno',
        message: 'Podíváme se na to. Uživatele můžete mezitím zablokovat.',
        variant: 'success',
        durationMs: 4200,
      });
    } catch (error) {
      showError('Nahlášení se nepovedlo', error);
    } finally {
      setBusy(false);
    }
  }, [reportReason, reportTarget, showError, toast]);

  if (loading) {
    return (
      <Screen>
        <SkeletonRowList rows={4} />
      </Screen>
    );
  }

  if (!overview) {
    return (
      <Screen scroll={false}>
        <EmptyState
          icon="cloud"
          title="Přátele se nepovedlo načíst"
          description={loadError || 'Přátelé a společné session potřebují připojení.'}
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
        return load();
      }}
      refreshing={refreshing}
    >
      {overview.invites.length > 0 ? (
        <>
          <SectionLabel>Pozvánky do session</SectionLabel>
          <View style={styles.stack}>
            {overview.invites.map((invite) => (
              <View key={invite.groupId} style={styles.card}>
                <Text style={styles.cardTitle}>{invite.invitedBy.username}</Text>
                <Text style={styles.cardText}>Zve vás, abyste propojili společné lezení.</Text>
                <View style={styles.actions}>
                  <Button
                    title="Přijmout"
                    size="small"
                    disabled={busy}
                    onPress={() => void handleAcceptInvite(invite)}
                  />
                  <Button
                    title="Odmítnout"
                    size="small"
                    variant="ghost"
                    disabled={busy}
                    onPress={() => void handleDeclineInvite(invite)}
                  />
                </View>
              </View>
            ))}
          </View>
        </>
      ) : null}

      <SectionLabel>Můj kód</SectionLabel>
      <View style={[styles.card, styles.codeCard]}>
        <QrCode value={overview.qrPayload} size={200} />
        <Text style={styles.code} selectable>
          {formatFriendCode(overview.code)}
        </Text>
        <View style={styles.actions}>
          <Button title="Sdílet kód" size="small" variant="secondary" onPress={() => void handleShareCode()} />
          <Button title="Nový kód" size="small" variant="ghost" onPress={handleRegenerateCode} />
        </View>
      </View>
      <SectionHint>
        Kód dejte jen lidem, které chcete mít mezi přáteli. Kdo ho zná, může si vás přidat.
      </SectionHint>

      <SectionLabel>Přidat přítele</SectionLabel>
      <FormField label="Kód přítele">
        <TextField
          value={codeInput}
          onChangeText={setCodeInput}
          placeholder="ABCD-EFGH"
          autoCapitalize="characters"
          autoCorrect={false}
          maxLength={32}
          returnKeyType="done"
          onSubmitEditing={() => void handleAddByCode()}
        />
      </FormField>
      <View style={styles.actions}>
        <Button
          title="Přidat"
          size="small"
          loading={adding}
          disabled={!codeInput.trim()}
          onPress={() => void handleAddByCode()}
        />
        <Button
          title="Naskenovat QR"
          size="small"
          variant="secondary"
          onPress={() => navigation.navigate('ScanFriendCode')}
        />
      </View>

      <SectionLabel>{`Přátelé (${overview.friends.length})`}</SectionLabel>
      {overview.friends.length === 0 ? (
        <SectionHint>Zatím tu nikdo není. Ukažte kamarádovi svůj QR kód, nebo načtěte jeho.</SectionHint>
      ) : (
        <ListGroup>
          {overview.friends.map((friend) => (
            <ListRow
              key={friend.userId}
              icon="profile"
              title={friend.username}
              onPress={() => setSelectedFriend(friend)}
            />
          ))}
        </ListGroup>
      )}

      {linked.length > 0 ? (
        <>
          <SectionLabel>Společné session</SectionLabel>
          <ListGroup>
            {linked.map((item) => {
              const session = localSessions[item.sessionId];
              return (
                <ListRow
                  key={item.groupId}
                  icon="friends"
                  title={session?.name ?? 'Session z jiného zařízení'}
                  subtitle={[
                    session ? formatStoredDate(session.date) : null,
                    item.friendCount > 0 ? `přátel: ${item.friendCount}` : 'čeká se na přátele',
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                  onPress={() => navigation.navigate('LinkedSession', { groupId: item.groupId })}
                />
              );
            })}
          </ListGroup>
        </>
      ) : null}

      {overview.blocked.length > 0 ? (
        <>
          <SectionLabel>Blokovaní</SectionLabel>
          <ListGroup>
            {overview.blocked.map((user) => (
              <ListRow
                key={user.userId}
                icon="ban"
                title={user.username}
                value="Odblokovat"
                onPress={() => void handleUnblock(user)}
                hideChevron
              />
            ))}
          </ListGroup>
        </>
      ) : null}

      <SectionHint>
        Přátelé nevidí váš deník. Uvidí jen cesty a styl výstupů ze session, kterou s nimi sami
        propojíte. Poznámky se nesdílí nikdy.
      </SectionHint>

      <BottomSheet
        visible={selectedFriend !== null}
        title={selectedFriend?.username ?? ''}
        onClose={() => setSelectedFriend(null)}
      >
        {selectedFriend ? (
          <ListGroup>
            <ListRow
              icon="friends"
              title="Pozvat do session"
              subtitle="Propojí vaši běžící nebo poslední session"
              onPress={() => void handleInvite(selectedFriend)}
              hideChevron
            />
            <ListRow
              icon="warning"
              title="Nahlásit"
              onPress={() => {
                setReportTarget(selectedFriend);
                setSelectedFriend(null);
              }}
              hideChevron
            />
            <ListRow
              icon="close"
              title="Odebrat z přátel"
              onPress={() => handleRemove(selectedFriend)}
              destructive
              hideChevron
            />
            <ListRow
              icon="ban"
              title="Zablokovat"
              onPress={() => handleBlock(selectedFriend)}
              destructive
              hideChevron
            />
          </ListGroup>
        ) : null}
      </BottomSheet>

      <BottomSheet
        visible={reportTarget !== null}
        title="Nahlásit uživatele"
        subtitle={reportTarget?.username}
        onClose={() => setReportTarget(null)}
        footer={
          <Button
            title="Odeslat nahlášení"
            fullWidth
            loading={busy}
            disabled={reportReason.trim().length < 5}
            onPress={() => void handleSendReport()}
          />
        }
      >
        <FormField label="Co se stalo" hint="Nahlášení čte správce aplikace. Uživatel se o něm nedozví.">
          <TextField
            value={reportReason}
            onChangeText={setReportReason}
            placeholder="Například nevhodný název session nebo obtěžování"
            multiline
            maxLength={500}
          />
        </FormField>
      </BottomSheet>
    </Screen>
  );
}

function createStyles(colors: AppColors) {
  return StyleSheet.create({
    stack: {
      gap: spacing.md,
    },
    card: {
      backgroundColor: colors.surface,
      borderRadius: radius.card,
      borderWidth: 1,
      borderColor: colors.border,
      padding: spacing.lg,
      gap: spacing.sm,
    },
    codeCard: {
      alignItems: 'center',
      gap: spacing.md,
    },
    cardTitle: {
      ...typography.cardTitle,
      color: colors.text,
    },
    cardText: {
      ...typography.body,
      color: colors.textMuted,
    },
    code: {
      ...typography.metric,
      color: colors.text,
      letterSpacing: 3,
    },
    actions: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: spacing.sm,
      marginTop: spacing.xs,
    },
  });
}
