import React, { useCallback, useMemo, useState } from 'react';
import { Alert, RefreshControl, StyleSheet, Text, TextInput, View, FlatList } from 'react-native';
import { useFocusOrMountEffect } from '../navigation/useFocusOrMountEffect';
import { ListGroup, ListRow } from '../components/ListRow';
import { BottomSheet } from '../components/BottomSheet';
import { Button } from '../components/Button';
import { EmptyState } from '../components/EmptyState';
import { SegmentedControl } from '../components/Chip';
import { useToast } from '../ui/toast';
import {
  fetchModerationSubmissions,
  reviewSubmission,
  type ModerationSubmission,
} from '../services/moderationService';
import { AppColors, useAppTheme, useThemedStyles } from '../theme';
import { radius, spacing, typography } from '../theme/tokens';

type Filter = 'pending' | 'all';

/**
 * Fronta návrhů na zveřejnění.
 *
 * Na telefonu se rozhoduje celý návrh naráz. Výběr jednotlivých polí, která
 * se propíšou do katalogu, zůstal webu - je to práce pro velkou obrazovku
 * a pod skalami ji nikdo dělat nebude.
 */
export function ModerationSubmissionsScreen() {
  const { colors } = useAppTheme();
  const styles = useThemedStyles(createStyles);
  const toast = useToast();

  const [filter, setFilter] = useState<Filter>('pending');
  const [items, setItems] = useState<ModerationSubmission[]>([]);
  const [selected, setSelected] = useState<ModerationSubmission | null>(null);
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setItems(await fetchModerationSubmissions(filter === 'all' ? 'all' : 'pending'));
      setError(null);
    } catch (loadError) {
      setError(String(loadError instanceof Error ? loadError.message : loadError));
    }
  }, [filter]);

  useFocusOrMountEffect(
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

  const decide = useCallback(
    async (action: 'approve' | 'changes-requested' | 'reject') => {
      if (!selected) {
        return;
      }
      // Vrácení i zamítnutí bez zdůvodnění je pro autora k ničemu - neví,
      // co má opravit. Server to vyžaduje taky, tohle je jen dřívější a
      // srozumitelnější hláška.
      if (action !== 'approve' && !comment.trim()) {
        Alert.alert('Chybí zdůvodnění', 'Napište autorovi, co je potřeba upravit.');
        return;
      }

      setBusy(true);
      try {
        await reviewSubmission(selected.id, action, { comment: comment.trim() || undefined });
        toast.show({
          title:
            action === 'approve'
              ? 'Návrh schválen'
              : action === 'reject'
                ? 'Návrh zamítnut'
                : 'Vráceno k úpravě',
        });
        setSelected(null);
        setComment('');
        await load();
      } catch (actionError) {
        Alert.alert('Nepovedlo se', String(actionError instanceof Error ? actionError.message : actionError));
      } finally {
        setBusy(false);
      }
    },
    [comment, load, selected, toast]
  );

  const subtitleFor = useCallback((item: ModerationSubmission) => {
    const parts = [item.username ?? item.userId];
    if (item.locationLabel) {
      parts.push(item.locationLabel);
    }
    if (item.duplicateCatalogId) {
      parts.push('možný duplikát');
    }
    if (item.revisionNumber && item.revisionNumber > 1) {
      parts.push(`${item.revisionNumber}. verze`);
    }
    return parts.join(' · ');
  }, []);

  const diffLines = useMemo(() => {
    if (!selected?.diff || selected.diff.length === 0) {
      return [];
    }
    return selected.diff.slice(0, 8);
  }, [selected]);

  return (
    <View style={styles.container}>
      <View style={styles.filterRow}>
        <SegmentedControl<Filter>
          options={[
            { value: 'pending', label: 'Čeká' },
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
                icon="upload"
                title={item.routeName ?? 'Cesta bez názvu'}
                subtitle={subtitleFor(item)}
                value={item.routeGrade ?? undefined}
                onPress={() => {
                  setSelected(item);
                  setComment('');
                }}
              />
            </ListGroup>
          </View>
        )}
        ListEmptyComponent={
          <EmptyState
            icon="check"
            title={error ? 'Nepovedlo se načíst' : 'Fronta je prázdná'}
            description={error ?? 'Žádné návrhy nečekají na rozhodnutí.'}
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
        title={selected?.routeName ?? 'Návrh'}
        subtitle={selected ? subtitleFor(selected) : undefined}
        onClose={() => setSelected(null)}
        footer={
          <>
            <Button
              title="Zamítnout"
              variant="danger"
              onPress={() => void decide('reject')}
              disabled={busy}
              style={styles.footerButton}
            />
            <Button
              title="Schválit"
              onPress={() => void decide('approve')}
              loading={busy}
              style={styles.footerButton}
            />
          </>
        }
      >
        {selected?.routeGrade ? (
          <Text style={styles.detailLine}>Obtížnost: {selected.routeGrade}</Text>
        ) : null}
        {selected?.verificationStatus ? (
          <Text style={styles.detailLine}>
            Autor: {selected.username ?? selected.userId} (
            {selected.verificationStatus === 'verified' ? 'ověřený' : 'neověřený'})
          </Text>
        ) : null}
        {selected?.duplicateCatalogId ? (
          <Text style={styles.warningLine}>
            Server označil návrh jako možný duplikát. Sloučení do existující cesty jde udělat jen
            ve webovém rozhraní.
          </Text>
        ) : null}

        {diffLines.length > 0 ? (
          <View>
            <Text style={styles.sectionTitle}>ZMĚNY PROTI KATALOGU</Text>
            {diffLines.map((entry, index) => (
              <Text key={index} style={styles.diffLine}>
                {entry.label ?? entry.fieldCode}: {entry.before || '—'} → {entry.after || '—'}
              </Text>
            ))}
          </View>
        ) : null}

        <Text style={styles.sectionTitle}>ZPRÁVA PRO AUTORA</Text>
        <TextInput
          style={styles.input}
          value={comment}
          onChangeText={setComment}
          placeholder="Povinné u vrácení i zamítnutí"
          placeholderTextColor={colors.textMuted}
          multiline
        />
        <Button
          title="Vrátit k úpravě"
          variant="secondary"
          onPress={() => void decide('changes-requested')}
          disabled={busy}
        />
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
    detailLine: { ...typography.body, color: colors.text },
    warningLine: { ...typography.caption, color: colors.warning, lineHeight: 19 },
    sectionTitle: { ...typography.overline, color: colors.textMuted, marginBottom: -spacing.sm },
    diffLine: { ...typography.caption, color: colors.textMuted, lineHeight: 19, marginTop: 2 },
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
