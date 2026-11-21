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
  fetchModerationFeedback,
  updateFeedbackStatus,
  type FeedbackStatus,
  type ModerationFeedback,
} from '../services/moderationService';
import { AppColors, useAppTheme, useThemedStyles } from '../theme';
import { radius, spacing, typography } from '../theme/tokens';

const KIND_LABELS: Record<string, string> = {
  bug: 'Chyba',
  idea: 'Nápad',
  other: 'Jiné',
};

export function ModerationFeedbackScreen() {
  const { colors } = useAppTheme();
  const styles = useThemedStyles(createStyles);
  const toast = useToast();

  const [filter, setFilter] = useState<'new' | 'all'>('new');
  const [items, setItems] = useState<ModerationFeedback[]>([]);
  const [selected, setSelected] = useState<ModerationFeedback | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setItems(await fetchModerationFeedback(filter));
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
    async (status: FeedbackStatus) => {
      if (!selected) {
        return;
      }
      setBusy(true);
      try {
        await updateFeedbackStatus(selected.id, status, note.trim() || undefined);
        toast.show({ title: 'Zpětná vazba aktualizována' });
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
        <SegmentedControl<'new' | 'all'>
          options={[
            { value: 'new', label: 'Nové' },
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
                icon={item.kind === 'idea' ? 'bolt' : 'warning'}
                title={item.message.length > 60 ? `${item.message.slice(0, 60)}…` : item.message}
                subtitle={`${KIND_LABELS[item.kind] ?? item.kind}${
                  item.appVersion ? ` · verze ${item.appVersion}` : ''
                }`}
                value={item.status === 'new' ? undefined : item.status}
                onPress={() => {
                  setSelected(item);
                  setNote(item.adminNote ?? '');
                }}
              />
            </ListGroup>
          </View>
        )}
        ListEmptyComponent={
          <EmptyState
            icon="check"
            title={error ? 'Nepovedlo se načíst' : 'Nic nového'}
            description={error ?? 'Žádná nová zpětná vazba.'}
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
        title={selected ? KIND_LABELS[selected.kind] ?? selected.kind : 'Zpětná vazba'}
        subtitle={selected?.contactEmail ?? undefined}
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
        <Text style={styles.detailLine}>{selected?.message}</Text>
        {selected?.platform || selected?.appVersion ? (
          <Text style={styles.mutedLine}>
            {[selected?.platform, selected?.appVersion].filter(Boolean).join(' · ')}
          </Text>
        ) : null}

        <Text style={styles.sectionTitle}>INTERNÍ POZNÁMKA</Text>
        <TextInput
          style={styles.input}
          value={note}
          onChangeText={setNote}
          placeholder="Nevidí ji ten, kdo zpětnou vazbu poslal"
          placeholderTextColor={colors.textMuted}
          multiline
        />
        {selected?.status === 'new' ? (
          <Button
            title="Zatřídit"
            variant="secondary"
            onPress={() => void setStatus('triaged')}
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
    mutedLine: { ...typography.caption, color: colors.textMuted },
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
