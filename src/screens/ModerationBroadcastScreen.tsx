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
  fetchBroadcasts,
  sendBroadcast,
  type BroadcastRecord,
  type BroadcastType,
} from '../services/moderationService';
import { AppColors, useAppTheme, useThemedStyles } from '../theme';
import { radius, spacing, typography } from '../theme/tokens';

const TYPE_LABELS: Record<BroadcastType, string> = {
  announcement: 'Oznámení',
  maintenance: 'Údržba',
  admin_message: 'Zpráva',
};

/**
 * Rozesílání zpráv do schránek uživatelů.
 *
 * Zpráva se zakládá jako běžná notifikace, takže se uživateli objeví ve
 * stejné schránce jako výsledky review nebo novinky ve sledovaných oblastech.
 * Nemá vlastní kanál ani vlastní nastavení - jedno místo, kam se dívat.
 *
 * Zprávu nejde vzít zpět: jakmile se rozešle, leží lidem ve schránce. Proto
 * je před odesláním potvrzení s počtem příjemců.
 */
export function ModerationBroadcastScreen() {
  const { colors } = useAppTheme();
  const styles = useThemedStyles(createStyles);
  const toast = useToast();

  const [items, setItems] = useState<BroadcastRecord[]>([]);
  const [composerVisible, setComposerVisible] = useState(false);
  const [type, setType] = useState<BroadcastType>('announcement');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setItems(await fetchBroadcasts());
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

  const submit = useCallback(async () => {
    if (!title.trim()) {
      Alert.alert('Chybí předmět', 'Napište, čeho se zpráva týká.');
      return;
    }

    Alert.alert(
      'Rozeslat všem?',
      'Zpráva se objeví ve schránce všech aktivních uživatelů a nejde vzít zpět.',
      [
        { text: 'Zpět', style: 'cancel' },
        {
          text: 'Rozeslat',
          onPress: () => {
            void (async () => {
              setBusy(true);
              try {
                const result = await sendBroadcast({
                  type,
                  title: title.trim(),
                  body: body.trim() || undefined,
                });
                toast.show({
                  title: 'Rozesláno',
                  message: `Doručeno ${result.recipientCount} uživatelům.`,
                });
                setComposerVisible(false);
                setTitle('');
                setBody('');
                await load();
              } catch (sendError) {
                Alert.alert('Nepovedlo se', String(sendError instanceof Error ? sendError.message : sendError));
              } finally {
                setBusy(false);
              }
            })();
          },
        },
      ]
    );
  }, [body, load, title, toast, type]);

  return (
    <View style={styles.container}>
      <View style={styles.actionRow}>
        <Button title="Napsat zprávu" onPress={() => setComposerVisible(true)} fullWidth />
      </View>

      <FlatList
        data={items}
        keyExtractor={(item) => item.id}
        renderItem={({ item }) => (
          <View style={styles.rowWrap}>
            <ListGroup>
              <ListRow
                icon="mail"
                title={item.title}
                subtitle={`${TYPE_LABELS[item.type] ?? item.type} · ${item.recipientCount} příjemců${
                  item.createdByName ? ` · ${item.createdByName}` : ''
                }`}
                hideChevron
              />
            </ListGroup>
          </View>
        )}
        ListEmptyComponent={
          <EmptyState
            icon="mail"
            title={error ? 'Nepovedlo se načíst' : 'Zatím nic rozeslaného'}
            description={
              error ?? 'Tady uvidíte, co už jste uživatelům poslali, ať nepošlete totéž dvakrát.'
            }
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
        visible={composerVisible}
        title="Zpráva uživatelům"
        subtitle="Objeví se ve schránce všech aktivních účtů."
        onClose={() => setComposerVisible(false)}
        footer={
          <>
            <Button
              title="Zrušit"
              variant="secondary"
              onPress={() => setComposerVisible(false)}
              style={styles.footerButton}
            />
            <Button title="Rozeslat" onPress={() => void submit()} loading={busy} style={styles.footerButton} />
          </>
        }
      >
        <SegmentedControl<BroadcastType>
          options={[
            { value: 'announcement', label: 'Oznámení' },
            { value: 'maintenance', label: 'Údržba' },
            { value: 'admin_message', label: 'Zpráva' },
          ]}
          value={type}
          onChange={setType}
        />
        <Text style={styles.hint}>
          {type === 'maintenance'
            ? 'Pro plánované odstávky. Napište, kdy a jak dlouho, a co bude mezitím fungovat.'
            : type === 'announcement'
              ? 'Pro novinky, které není potřeba vynucovat — nová verze, redesign.'
              : 'Běžná zpráva od správce.'}
        </Text>

        <TextInput
          style={styles.input}
          value={title}
          onChangeText={setTitle}
          placeholder="Předmět"
          placeholderTextColor={colors.textMuted}
        />
        <TextInput
          style={[styles.input, styles.inputMultiline]}
          value={body}
          onChangeText={setBody}
          placeholder="Text zprávy"
          placeholderTextColor={colors.textMuted}
          multiline
        />
      </BottomSheet>
    </View>
  );
}

function createStyles(colors: AppColors) {
  return StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.background },
    actionRow: { paddingHorizontal: spacing.lg, paddingTop: spacing.md },
    list: { paddingTop: spacing.md, paddingBottom: spacing.xxl },
    emptyList: { flexGrow: 1 },
    rowWrap: { paddingHorizontal: spacing.lg, paddingBottom: spacing.sm },
    hint: { ...typography.caption, color: colors.textMuted, lineHeight: 19 },
    input: {
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: radius.control,
      backgroundColor: colors.surface,
      padding: spacing.md,
      color: colors.text,
    },
    inputMultiline: { minHeight: 110, textAlignVertical: 'top' },
    footerButton: { flex: 1 },
  });
}
