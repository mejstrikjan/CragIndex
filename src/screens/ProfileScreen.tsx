import React, { useState, useCallback } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { countUnreadModerationNotifications } from '../database/moderationNotificationRepository';
import { useModerator } from '../context/ModeratorContext';
import { getAllRoutes } from '../database/routeRepository';
import { getAllAscents } from '../database/ascentRepository';
import { getSessionCount, getActiveSessionSummary } from '../database/sessionRepository';
import { useSyncAuth } from '../auth/SyncAuthContext';
import { getSyncAccount, refreshSyncSession } from '../database/syncRepository';
import { fetchMyPublisherReputation } from '../services/reputationService';
import { fetchFriendsOverview } from '../services/friendsService';
import type { PublisherReputation } from '../types';
import type { RootStackParamList } from '../navigation/AppNavigator';
import { AppColors, useThemedStyles } from '../theme';
import { radius, spacing, typography } from '../theme/tokens';
import { Screen, SectionLabel } from '../components/Screen';
import { ListGroup, ListRow } from '../components/ListRow';
import { StatGrid } from '../components/StatGrid';
import {
  hasChangesRequestedPublishSubmission,
  hasPendingPublishSubmission,
  routeNeedsPublishRefresh,
} from '../utils/publishState';

/**
 * Rozcestník profilu.
 *
 * Dřív tahle obrazovka nesla jedenáct panelů pod sebou (statistiky cest,
 * výstupů i session, moderation inbox, heatmapa aktivity, historie session).
 * Teď ukazuje jen identitu a tři klíčová čísla; detaily mají vlastní
 * substránky, na které se odsud odkazuje.
 */
export function ProfileScreen() {
  const styles = useThemedStyles(createStyles);
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const [refreshing, setRefreshing] = useState(false);
  const [username, setUsername] = useState('');
  const [authenticated, setAuthenticated] = useState(false);
  const [verified, setVerified] = useState(false);
  const [routeCount, setRouteCount] = useState(0);
  const [ascentCount, setAscentCount] = useState(0);
  const [sessionCount, setSessionCount] = useState(0);
  const [activeSessionName, setActiveSessionName] = useState<string | null>(null);
  const { moderator, adminMode, setAdminMode } = useModerator();
  const { reloadAuthState, isAuthenticated: appAuthenticated } = useSyncAuth();
  const [unreadNotifications, setUnreadNotifications] = useState(0);
  const [publishSummary, setPublishSummary] = useState({ published: 0, needsAttention: 0 });
  const [reputation, setReputation] = useState<PublisherReputation | null>(null);
  const [sessionInviteCount, setSessionInviteCount] = useState(0);

  const loadProfileData = useCallback(async () => {
    const [routes, ascents, sessions, activeSession, account, unread] = await Promise.all([
      getAllRoutes(),
      getAllAscents(),
      getSessionCount(),
      getActiveSessionSummary(),
      // Nepovedené ověření na serveru nesmí shodit celý profil: ukáže se
      // účet uložený v telefonu.
      refreshSyncSession().catch(() => getSyncAccount()),
      countUnreadModerationNotifications(),
    ]);

    setRouteCount(routes.length);
    setAscentCount(ascents.length);
    setSessionCount(sessions);
    setActiveSessionName(activeSession?.name ?? null);
    setUsername(account.profile?.username ?? '');
    setAuthenticated(account.isAuthenticated);
    setVerified(account.profile?.verification_status === 'verified');
    setUnreadNotifications(unread);

    // Server přihlášení odmítl a uložená session se smazala. Bez tohohle by
    // aplikace dál ukazovala přihlášené rozhraní a k přihlášení nepustila.
    if (!account.isAuthenticated && appAuthenticated) {
      await reloadAuthState();
      return;
    }

    // Reputace je doplňková informace ze serveru: offline nebo nepřihlášený
    // profil se kvůli ní nesmí rozbít, jen ji nezobrazí.
    if (account.isAuthenticated) {
      try {
        setReputation(await fetchMyPublisherReputation());
      } catch {
        setReputation(null);
      }
      // Počet čekajících pozvánek do společné session. Stejně jako reputace
      // je to jen doplněk, bez signálu se prostě neukáže.
      try {
        setSessionInviteCount((await fetchFriendsOverview()).invites.length);
      } catch {
        setSessionInviteCount(0);
      }
    } else {
      setReputation(null);
      setSessionInviteCount(0);
    }

    setPublishSummary({
      published: routes.filter((route) => route.published_to_catalog).length,
      // Vše, co po uživateli něco chce: čeká na review, vyžaduje úpravu
      // nebo má lokální změny neodeslané do katalogu.
      needsAttention: routes.filter(
        (route) =>
          hasPendingPublishSubmission(route) ||
          hasChangesRequestedPublishSubmission(route) ||
          routeNeedsPublishRefresh(route)
      ).length,
    });
  }, [appAuthenticated, reloadAuthState]);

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

  return (
    <Screen onRefresh={handleRefresh} refreshing={refreshing}>
      <View style={styles.identity}>
        <View style={styles.avatar}>
          <Text style={styles.avatarText}>
            {username ? username.charAt(0).toUpperCase() : '?'}
          </Text>
        </View>
        <Text style={styles.username} numberOfLines={1}>
          {username || 'Lokální uživatel'}
        </Text>
        <View style={[styles.statusBadge, authenticated && styles.statusBadgeActive]}>
          <Text style={[styles.statusBadgeText, authenticated && styles.statusBadgeTextActive]}>
            {authenticated ? (verified ? 'Přihlášen · ověřený' : 'Přihlášen') : 'Nepřihlášen'}
          </Text>
        </View>
      </View>

      <StatGrid
        items={[
          { label: 'Cest', value: routeCount },
          { label: 'Výstupů', value: ascentCount },
          { label: 'Session', value: sessionCount },
        ]}
      />

      <SectionLabel>Přehledy</SectionLabel>
      <ListGroup>
        <ListRow
          icon="chart"
          title="Statistiky a aktivita"
          subtitle="Styly výstupů, úspěšnost, streaky a heatmapa"
          onPress={() => navigation.navigate('Stats')}
        />
        <ListRow
          icon="history"
          title="Historie session"
          subtitle={activeSessionName ? `Aktivní: ${activeSessionName}` : `${sessionCount} dokončených session`}
          onPress={() => navigation.navigate('SessionHistory')}
        />
        <ListRow
          icon="friends"
          title="Přátelé"
          subtitle="Přidání kódem nebo QR a společné session"
          badge={sessionInviteCount}
          onPress={() => navigation.navigate('Friends')}
        />
      </ListGroup>

      <SectionLabel>Katalog</SectionLabel>
      <ListGroup>
        <ListRow
          icon="upload"
          title="Zveřejňování a review"
          subtitle={`${publishSummary.published}/${routeCount} zveřejněno`}
          badge={publishSummary.needsAttention}
          onPress={() => navigation.navigate('Publishing')}
        />
        <ListRow
          icon="bell"
          title="Notifikace"
          subtitle="Výsledky review a novinky ve sledovaných oblastech"
          badge={unreadNotifications}
          onPress={() => navigation.navigate('Notifications')}
        />
        <ListRow
          icon="eye"
          title="Sledované"
          subtitle="Novinky v oblastech, skálách a cestách, které sledujete"
          onPress={() => navigation.navigate('Watchlist')}
        />
      </ListGroup>

      {/*
        Moderace se nabídne jen tomu, kdo na ni má právo. Server to odvozuje
        ze shody e-mailu s admin účtem, takže běžný uživatel řádek nikdy
        neuvidí - a kdyby se na obrazovku přesto dostal, endpointy ho odmítnou.
      */}
      {moderator ? (
        <>
          <SectionLabel>Moderace</SectionLabel>
          <ListGroup>
            {/*
              Přepínač režimu, ne odkaz na obrazovku. V admin režimu se změní
              celá spodní lišta na moderační agendy; zpátky se jde tímhle
              stejným řádkem, který v profilu zůstává i v admin režimu - jinak
              by z něj nevedla cesta ven.
            */}
            <ListRow
              icon={adminMode ? 'profile' : 'lock'}
              title={adminMode ? 'Zpět do aplikace' : 'Přepnout do moderace'}
              subtitle={
                adminMode
                  ? 'Vrátí oblasti, deník a mapu'
                  : 'Lišta se přepne na frontu návrhů, reporty a moderaci'
              }
              onPress={() => {
                void setAdminMode(!adminMode);
              }}
            />
            {adminMode ? null : (
              <ListRow
                icon="chevron"
                title="Moderace jednorázově"
                subtitle="Návrhy, reporty, zpětná vazba a ověřování publisherů"
                onPress={() => navigation.navigate('Moderation')}
              />
            )}
          </ListGroup>
        </>
      ) : null}

      {reputation ? (
        <>
          <SectionLabel>Reputace publishera</SectionLabel>
          <View style={styles.reputationCard}>
            <View style={styles.reputationHeader}>
              <Text style={styles.reputationLevel}>{reputation.level.label}</Text>
              <Text style={styles.reputationMeta}>
                {reputation.stats.approvedCount} schválených ·{' '}
                {reputation.stats.pendingCount} ve frontě
              </Text>
            </View>
            {reputation.level.nextLevel && reputation.level.approvedToNext > 0 ? (
              <Text style={styles.reputationNext}>
                {`Do úrovně ${reputation.level.nextLevel} chybí ${reputation.level.approvedToNext} schválených návrhů.`}
              </Text>
            ) : null}
            {reputation.recommendation.recommended ? (
              <Text style={styles.reputationGood}>
                Splňujete podmínky pro ověření publishera. Rozhodnutí je na moderátorech.
              </Text>
            ) : null}
            {reputation.improvements.map((hint) => (
              <Text key={hint} style={styles.reputationHint}>
                {`• ${hint}`}
              </Text>
            ))}
          </View>
        </>
      ) : null}

      <SectionLabel>Aplikace</SectionLabel>
      <ListGroup>
        <ListRow
          icon="settings"
          title="Nastavení"
          subtitle="Vzhled, synchronizace a účet"
          onPress={() => navigation.navigate('Settings')}
        />
      </ListGroup>
    </Screen>
  );
}

function createStyles(colors: AppColors) {
  return StyleSheet.create({
    reputationCard: {
      backgroundColor: colors.surface,
      borderRadius: radius.card,
      borderWidth: 1,
      borderColor: colors.border,
      padding: spacing.lg,
      gap: spacing.xs,
    },
    reputationHeader: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'baseline',
      gap: spacing.sm,
      marginBottom: spacing.xs,
    },
    reputationLevel: {
      ...typography.cardTitle,
      color: colors.text,
    },
    reputationMeta: {
      ...typography.caption,
      color: colors.textMuted,
    },
    reputationNext: {
      ...typography.caption,
      color: colors.text,
      lineHeight: 19,
    },
    reputationGood: {
      ...typography.caption,
      color: colors.success,
      lineHeight: 19,
    },
    reputationHint: {
      ...typography.caption,
      color: colors.textMuted,
      lineHeight: 19,
    },
    identity: {
      alignItems: 'center',
      gap: spacing.sm,
      paddingTop: spacing.sm,
    },
    avatar: {
      width: 72,
      height: 72,
      borderRadius: 36,
      backgroundColor: colors.primarySoft,
      borderWidth: 2,
      borderColor: colors.primary,
      alignItems: 'center',
      justifyContent: 'center',
    },
    avatarText: {
      fontSize: 28,
      fontWeight: '800',
      color: colors.primary,
    },
    username: {
      ...typography.screenTitle,
      color: colors.text,
    },
    statusBadge: {
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.xs + 2,
      borderRadius: radius.pill,
      backgroundColor: colors.surfaceMuted,
      borderWidth: 1,
      borderColor: colors.border,
    },
    statusBadgeActive: {
      backgroundColor: colors.primarySoft,
      borderColor: colors.primarySoft,
    },
    statusBadgeText: {
      ...typography.caption,
      fontWeight: '700',
      color: colors.textMuted,
    },
    statusBadgeTextActive: {
      color: colors.primary,
    },
  });
}
