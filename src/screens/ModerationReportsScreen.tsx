import React, { useCallback, useState } from 'react';
import { Alert, FlatList, RefreshControl, StyleSheet, Text, TextInput, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { ListGroup, ListRow } from '../components/ListRow';
import { BottomSheet } from '../components/BottomSheet';
import { Button } from '../components/Button';
import { EmptyState } from '../components/EmptyState';
import { SegmentedControl } from '../components/Chip';
import { useToast } from '../ui/toast';
import {
  fetchModerationReports,
  updateReportStatus,
  type ModerationReport,
  type ReportStatus,
} from '../services/moderationService';
import { AppColors, useAppTheme, useThemedStyles } from '../theme';
import { radius, spacing, typography } from '../theme/tokens';

const REASON_LABELS: Record<string, string> = {
  incorrect: 'Nesprávné údaje',
  unsafe: 'Nebezpečná cesta',
  duplicate: 'Duplicita',
  closed: 'Zavřená cesta',
  other: 'Jiné',
};

/** Reporty, u kterých může prodleva někomu ublížit. */
const URGENT_REASONS = new Set(['unsafe', 'closed']);

export function ModerationReportsScreen() {
  const { colors } = useAppTheme();
  const styles = useThemedStyles(createStyles);
  const toast = useToast();

  const [filter, setFilter] = useState<'open' | 'all'>('open');
  const [items, setItems] = useState<ModerationReport[]>([]);
  const [selected, setSelected] = useState<ModerationReport | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setItems(await fetchModerationReports(filter));
      setError(null);
    } catch (loadError) {
      setError(String(loadError instanceof Error ? loadError.message : loadError));
    }
  }, [filter]);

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

  const setStatus = useCallback(
    async (status: ReportStatus) => {
      if (!selected) {
        return;
      }
      setBusy(true);
      try {
        await updateReportStatus(selected.id, status, note.trim() || undefined);
        toast.show({ title: 'Report aktualizován' });
        setSelected(null);
        setNote('');
        await load();
      } catch (actionError) {
        Alert.alert('Nepovedlo se', String(actionError instanceof Error ? actionError.message : actionError));
      } finally {
        setBusy(false);
      }
    },
    [load, note, selected, toast]
  );

  return (
    <View style={styles.container}>
      <View style={styles.filterRow}>
        <SegmentedControl<'open' | 'all'>
          options={[
            { value: 'open', label: 'Otevřené' },
            { value: 'all', label: 'Vše' },
          ]}
          value={filter}
          onChange={setFilter}
        />
      </View>

      <FlatList
        data={items}
        keyExtractor={(item) => item.id}
        renderItem={({ item }) => (
          <View style={styles.rowWrap}>
            <ListGroup>
              <ListRow
                icon={URGENT_REASONS.has(item.reasonCode) ? 'warning' : 'comment'}
                title={item.routeName ?? item.catalogRouteId}
                subtitle={`${REASON_LABELS[item.reasonCode] ?? item.reasonCode}${
                  item.locationLabel ? ` · ${item.locationLabel}` : ''
                }`}
                value={item.status === 'open' ? undefined : item.status}
                onPress={() => {
                  setSelected(item);
                  setNote(item.resolutionNote ?? '');
                }}
              />
            </ListGroup>
          </View>
        )}
        ListEmptyComponent={
          <EmptyState
            icon="check"
            title={error ? 'Nepovedlo se načíst' : 'Žádné reporty'}
            description={error ?? 'Ve frontě nic nečeká.'}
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
        title={selected?.routeName ?? 'Report'}
        subtitle={selected ? REASON_LABELS[selected.reasonCode] ?? selected.reasonCode : undefined}
        onClose={() => setSelected(null)}
        footer={
          <>
            <Button
              title="Zamítnout"
              variant="secondary"
              onPress={() => void setStatus('rejected')}
              disabled={busy}
              style={styles.footerButton}
            />
            <Button
              title="Vyřešeno"
              onPress={() => void setStatus('resolved')}
              loading={busy}
              style={styles.footerButton}
            />
          </>
        }
      >
        {selected?.comment ? (
          <Text style={styles.detailLine}>„{selected.comment}“</Text>
        ) : (
          <Text style={styles.mutedLine}>Reportér nenapsal podrobnosti.</Text>
        )}
        <Text style={styles.mutedLine}>
          Nahlásil: {selected?.reporterUsername ?? 'neznámý'}
          {selected?.locationLabel ? ` · ${selected.locationLabel}` : ''}
        </Text>

        <Text style={styles.sectionTitle}>POZNÁMKA K ŘEŠENÍ</Text>
        <TextInput
          style={styles.input}
          value={note}
          onChangeText={setNote}
          placeholder="Co se s tím udělalo"
          placeholderTextColor={colors.textMuted}
          multiline
        />
        {selected?.status === 'open' ? (
          <Button
            title="Označit, že se tím zabývám"
            variant="secondary"
            onPress={() => void setStatus('reviewing')}
            disabled={busy}
          />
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
    input: {
      minHeight: 72,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: radius.control,
      backgroundColor: colors.surface,
      padding: spacing.md,
      color: colors.text,
      textAlignVertical: 'top',
    },
    footerButton: { flex: 1 },
  });
}
