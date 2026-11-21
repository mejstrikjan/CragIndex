import React, { useCallback, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Screen, SectionHint, SectionLabel } from '../components/Screen';
import { ListGroup, ListRow } from '../components/ListRow';
import { EmptyState } from '../components/EmptyState';
import { useModerator } from '../context/ModeratorContext';
import { fetchModerationSummary, type ModerationSummary } from '../services/moderationService';
import type { RootStackParamList } from '../navigation/AppNavigator';
import { AppColors, useThemedStyles } from '../theme';
import { typography } from '../theme/tokens';

/**
 * Rozcestník moderace.
 *
 * Záměrně nekopíruje webové administrátorské rozhraní. Na telefonu dává smysl
 * rozhodování ve frontě - schválit návrh, vyřídit report - ne hromadná správa
 * účtů nebo porovnávání verzí vedle sebe. Citlivé agendy (hesla, mazání účtů,
 * provozní sweepy) nejsou dostupné ani na serveru, viz namespace /moderation.
 */
export function ModerationScreen() {
  const styles = useThemedStyles(createStyles);
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { moderator } = useModerator();

  const [summary, setSummary] = useState<ModerationSummary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    try {
      setSummary(await fetchModerationSummary());
      setError(null);
    } catch (loadError) {
      setError(String(loadError instanceof Error ? loadError.message : loadError));
    }
  }, []);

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

  if (!moderator) {
    return (
      <Screen>
        <EmptyState
          icon="lock"
          title="Jen pro moderátory"
          description="Tahle sekce je dostupná účtům s moderátorskou rolí."
        />
      </Screen>
    );
  }

  return (
    <Screen onRefresh={handleRefresh} refreshing={refreshing}>
      <Text style={styles.intro}>
        Přihlášen jako {moderator.name ?? 'moderátor'} ({moderator.role === 'admin' ? 'admin' : 'moderátor'}).
      </Text>

      {error ? <SectionHint>{error}</SectionHint> : null}

      <SectionLabel>Fronty</SectionLabel>
      <ListGroup>
        <ListRow
          icon="upload"
          title="Návrhy na zveřejnění"
          subtitle="Schválit, vrátit k úpravě nebo zamítnout"
          badge={summary?.pendingSubmissions}
          onPress={() => navigation.navigate('ModerationSubmissions')}
        />
        <ListRow
          icon="warning"
          title="Reporty cest"
          subtitle={
            summary && summary.urgentReports > 0
              ? `${summary.urgentReports}× nebezpečná nebo zavřená cesta`
              : 'Nahlášené chyby ve veřejných cestách'
          }
          badge={summary?.openReports}
          onPress={() => navigation.navigate('ModerationReports')}
        />
        <ListRow
          icon="comment"
          title="Zpětná vazba"
          subtitle="Chyby a nápady nahlášené z aplikace"
          badge={summary?.newFeedback}
          onPress={() => navigation.navigate('ModerationFeedback')}
        />
      </ListGroup>

      <SectionLabel>Komunita</SectionLabel>
      <ListGroup>
        <ListRow
          icon="check"
          title="Ověření publisheři"
          subtitle="Doporučení k ověření podle kvality příspěvků"
          onPress={() => navigation.navigate('ModerationPublishers')}
        />
      </ListGroup>
      {moderator.role === 'admin' ? (
        <>
          <SectionLabel>Zprávy</SectionLabel>
          <ListGroup>
            <ListRow
              icon="mail"
              title="Zprávy uživatelům"
              subtitle="Oznámení, plánovaná údržba a zprávy do schránky"
              onPress={() => navigation.navigate('ModerationBroadcast')}
            />
          </ListGroup>
        </>
      ) : null}

      <SectionHint>
        Správa účtů, hesel a hromadné úpravy katalogu zůstávají ve webovém administrátorském
        rozhraní. Na telefonu je schválně jen rozhodování ve frontě.
      </SectionHint>
    </Screen>
  );
}

function createStyles(colors: AppColors) {
  return StyleSheet.create({
    intro: {
      ...typography.caption,
      color: colors.textMuted,
    },
  });
}
