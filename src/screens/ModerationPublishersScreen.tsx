import React, { useCallback, useState } from 'react';
import { Alert, FlatList, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { PublisherReputation } from '../types';
import { ListGroup, ListRow } from '../components/ListRow';
import { BottomSheet } from '../components/BottomSheet';
import { Button } from '../components/Button';
import { EmptyState } from '../components/EmptyState';
import { SegmentedControl } from '../components/Chip';
import { useToast } from '../ui/toast';
import { fetchPublisherCandidates, verifyPublisher } from '../services/moderationService';
import { AppColors, useAppTheme, useThemedStyles } from '../theme';
import { spacing, typography } from '../theme/tokens';

/**
 * Ověřování publisherů.
 *
 * Do téhle změny měl moderátor smůlu: doporučení viděl, ale ověření šlo jen
 * přes admin endpoint, takže mu skončilo na 403. Namespace /moderation to
 * povoluje i moderátorovi - je to rozhodnutí o kvalitě příspěvků, tedy přesně
 * jeho agenda.
 */
export function ModerationPublishersScreen() {
  const { colors } = useAppTheme();
  const styles = useThemedStyles(createStyles);
  const toast = useToast();

  const [recommendedOnly, setRecommendedOnly] = useState<'recommended' | 'all'>('recommended');
  const [items, setItems] = useState<PublisherReputation[]>([]);
  const [selected, setSelected] = useState<PublisherReputation | null>(null);
  const [busy, setBusy] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setItems(await fetchPublisherCandidates(recommendedOnly === 'recommended'));
      setError(null);
    } catch (loadError) {
      setError(String(loadError instanceof Error ? loadError.message : loadError));
    }
  }, [recommendedOnly]);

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

  const handleVerify = useCallback(
    async (verified: boolean) => {
      if (!selected) {
        return;
      }
      setBusy(true);
      try {
        await verifyPublisher(selected.userId, verified);
        toast.show({ title: verified ? 'Publisher ověřen' : 'Ověření zrušeno' });
        setSelected(null);
        await load();
      } catch (actionError) {
        Alert.alert('Nepovedlo se', String(actionError instanceof Error ? actionError.message : actionError));
      } finally {
        setBusy(false);
      }
    },
    [load, selected, toast]
  );

  return (
    <View style={styles.container}>
      <View style={styles.filterRow}>
        <SegmentedControl<'recommended' | 'all'>
          options={[
            { value: 'recommended', label: 'Doporučení' },
            { value: 'all', label: 'Všichni' },
          ]}
          value={recommendedOnly}
          onChange={setRecommendedOnly}
        />
      </View>

      <FlatList
        data={items}
        keyExtractor={(item) => item.userId}
        renderItem={({ item }) => (
          <View style={styles.rowWrap}>
            <ListGroup>
              <ListRow
                icon="profile"
                title={item.username ?? item.email ?? item.userId}
                subtitle={`${item.level.label} · ${item.stats.approvedCount} schváleno, ${item.stats.rejectedCount} zamítnuto`}
                value={item.verificationStatus === 'verified' ? 'ověřen' : undefined}
                onPress={() => setSelected(item)}
              />
            </ListGroup>
          </View>
        )}
        ListEmptyComponent={
          <EmptyState
            icon="profile"
            title={error ? 'Nepovedlo se načíst' : 'Nikdo k ověření'}
            description={error ?? 'Zatím nikdo nesplňuje podmínky pro doporučení.'}
          />
        }
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={handleRefresh}
            colors={[colors.primary]}
            tintColor={colors.primary}
            progressBackgroundColor={colors.surface}
          />
        }
        contentContainerStyle={items.length === 0 ? styles.emptyList : styles.list}
      />

      <BottomSheet
        visible={selected !== null}
        title={selected?.username ?? selected?.email ?? 'Publisher'}
        subtitle={selected?.level.label}
        onClose={() => setSelected(null)}
        footer={
          selected?.verificationStatus === 'verified' ? (
            <Button
              title="Zrušit ověření"
              variant="secondary"
              onPress={() => void handleVerify(false)}
              loading={busy}
              style={styles.footerButton}
            />
          ) : (
            <Button
              title="Ověřit publishera"
              onPress={() => void handleVerify(true)}
              loading={busy}
              style={styles.footerButton}
            />
          )
        }
      >
        {selected ? (
          <>
            <Text style={styles.detailLine}>
              Schváleno {selected.stats.approvedCount} · zamítnuto {selected.stats.rejectedCount} ·
              čeká {selected.stats.pendingCount}
            </Text>
            <Text style={styles.mutedLine}>
              Cest v katalogu: {selected.stats.ownedRouteCount} · otevřené reporty:{' '}
              {selected.stats.openReportCount}
            </Text>
            {selected.recommendation.reasons.length > 0 ? (
              <View>
                <Text style={styles.sectionTitle}>PROČ</Text>
                {selected.recommendation.reasons.map((reason, index) => (
                  <Text key={index} style={styles.mutedLine}>
                    · {reason}
                  </Text>
                ))}
              </View>
            ) : null}
          </>
        ) : null}
      </BottomSheet>
    </View>
  );
}

function createStyles(colors: AppColors) {
  return StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.background },
    filterRow: { paddingHorizontal: spacing.lg, paddingTop: spacing.md },
    list: { paddingTop: spacing.md, paddingBottom: spacing.xxl },
    emptyList: { flexGrow: 1 },
    rowWrap: { paddingHorizontal: spacing.lg, paddingBottom: spacing.sm },
    detailLine: { ...typography.body, color: colors.text, lineHeight: 20 },
    mutedLine: { ...typography.caption, color: colors.textMuted, lineHeight: 19 },
    sectionTitle: { ...typography.overline, color: colors.textMuted, marginBottom: -spacing.sm },
    footerButton: { flex: 1 },
  });
}
