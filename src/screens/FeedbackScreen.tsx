import React, { useCallback, useMemo, useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { AppColors, useAppTheme, useThemedStyles } from '../theme';
import { radius, spacing, typography } from '../theme/tokens';
import { Screen, SectionHint, SectionLabel } from '../components/Screen';
import { Button } from '../components/Button';
import { Chip, ChipRow } from '../components/Chip';
import { Icon } from '../components/Icon';
import { useToast } from '../ui/toast';
import { useUnsavedChangesGuard } from '../hooks/useUnsavedChangesGuard';
import {
  FEEDBACK_MAX_MESSAGE_LENGTH,
  FeedbackKind,
  collectDiagnostics,
  sendFeedback,
} from '../services/feedbackService';

const KIND_OPTIONS: Array<{ value: FeedbackKind; label: string; hint: string }> = [
  {
    value: 'bug',
    label: 'Chyba',
    hint: 'Napište prosím, co jste dělali, co se stalo a co jste čekali. Čím konkrétněji, tím lépe se to hledá.',
  },
  {
    value: 'idea',
    label: 'Nápad',
    hint: 'Co v aplikaci chybí nebo co by šlo udělat jinak?',
  },
  {
    value: 'other',
    label: 'Jiné',
    hint: 'Cokoli dalšího, co nám chcete vzkázat.',
  },
];

/**
 * Nahlášení chyby a zpětná vazba.
 *
 * Odeslání nevyžaduje přihlášení — kdo narazí na chybu, nemá kvůli jejímu
 * nahlášení nejdřív zakládat účet. Diagnostika se přikládá automaticky a je
 * vypsaná na obrazovce, aby bylo vidět, co se odesílá.
 */
export function FeedbackScreen() {
  const { colors } = useAppTheme();
  const styles = useThemedStyles(createStyles);
  const navigation = useNavigation();
  const toast = useToast();

  const [kind, setKind] = useState<FeedbackKind>('bug');
  const [message, setMessage] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [sending, setSending] = useState(false);

  const diagnostics = useMemo(() => collectDiagnostics(), []);
  const activeOption = KIND_OPTIONS.find((option) => option.value === kind) ?? KIND_OPTIONS[0];
  const trimmedMessage = message.trim();

  const { markSaved } = useUnsavedChangesGuard({
    dirty: trimmedMessage.length > 0 && !sending,
    message: 'Rozepsaná zpráva se neodešle. Opravdu chcete odejít?',
  });

  const handleSend = useCallback(async () => {
    if (!trimmedMessage) {
      toast.show({
        title: 'Zpráva je prázdná',
        message: 'Napište prosím aspoň pár slov o tom, co se stalo.',
        variant: 'info',
      });
      return;
    }

    setSending(true);
    try {
      await sendFeedback({ kind, message: trimmedMessage, contactEmail, appScreen: 'settings' });
      // Guard musí povolit odchod ještě před navigací, jinak se zeptá na
      // neuloženou zprávu, kterou jsme právě odeslali.
      markSaved();
      toast.show({
        title: 'Děkujeme!',
        message: contactEmail.trim()
          ? 'Zprávu jsme dostali. Kdyby bylo potřeba, ozveme se na zadaný e-mail.'
          : 'Zprávu jsme dostali.',
        variant: 'success',
        durationMs: 4600,
      });
      navigation.goBack();
    } catch (error) {
      toast.show({
        title: 'Zprávu se nepovedlo odeslat',
        message: error instanceof Error ? error.message : String(error),
        variant: 'error',
        durationMs: 5600,
      });
    } finally {
      setSending(false);
    }
  }, [contactEmail, kind, markSaved, navigation, toast, trimmedMessage]);

  return (
    <Screen>
      <SectionLabel>O co jde</SectionLabel>
      <ChipRow>
        {KIND_OPTIONS.map((option) => (
          <Chip
            key={option.value}
            label={option.label}
            active={kind === option.value}
            onPress={() => setKind(option.value)}
          />
        ))}
      </ChipRow>
      <SectionHint>{activeOption.hint}</SectionHint>

      <SectionLabel>Zpráva</SectionLabel>
      <TextInput
        style={styles.messageInput}
        placeholder={
          kind === 'bug'
            ? 'Např.: Po uložení výstupu se cesta pořád ukazuje jako nevylezená…'
            : 'Sem napište svůj text…'
        }
        placeholderTextColor={colors.textMuted}
        value={message}
        onChangeText={setMessage}
        multiline
        maxLength={FEEDBACK_MAX_MESSAGE_LENGTH}
        textAlignVertical="top"
        autoFocus
      />
      <Text style={styles.counter}>
        {`${trimmedMessage.length} / ${FEEDBACK_MAX_MESSAGE_LENGTH}`}
      </Text>

      <SectionLabel>E-mail pro odpověď</SectionLabel>
      <TextInput
        style={styles.emailInput}
        placeholder="Nepovinné"
        placeholderTextColor={colors.textMuted}
        value={contactEmail}
        onChangeText={setContactEmail}
        keyboardType="email-address"
        autoCapitalize="none"
        autoCorrect={false}
      />
      <SectionHint>
        Bez e-mailu je zpráva anonymní a nemůžeme se zpětně doptat. Vyplňte ho, jen pokud
        chcete odpověď.
      </SectionHint>

      <SectionLabel>Co se přiloží</SectionLabel>
      <View style={styles.diagnosticsCard}>
        <View style={styles.diagnosticsHeader}>
          <Icon name="info" size={16} color={colors.primary} />
          <Text style={styles.diagnosticsTitle}>Technické údaje</Text>
        </View>
        <DiagnosticRow label="Verze aplikace" value={diagnostics.appVersion} />
        <DiagnosticRow label="Platforma" value={diagnostics.platform} />
        <DiagnosticRow label="Verze systému" value={diagnostics.osVersion || '—'} />
        <DiagnosticRow label="Zařízení" value={diagnostics.deviceModel || '—'} />
      </View>
      <SectionHint>
        Posílá se jen tohle a text zprávy. Vaše cesty, výstupy ani fotky se neodesílají.
      </SectionHint>

      <Button
        title="Odeslat"
        onPress={handleSend}
        loading={sending}
        disabled={!trimmedMessage}
        fullWidth
        style={styles.sendButton}
      />
    </Screen>
  );
}

function DiagnosticRow({ label, value }: { label: string; value: string }) {
  const styles = useThemedStyles(createStyles);
  return (
    <View style={styles.diagnosticsRow}>
      <Text style={styles.diagnosticsLabel}>{label}</Text>
      <Text style={styles.diagnosticsValue} numberOfLines={1}>
        {value}
      </Text>
    </View>
  );
}

function createStyles(colors: AppColors) {
  return StyleSheet.create({
    messageInput: {
      minHeight: 160,
      borderRadius: radius.control,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surface,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.md,
      color: colors.text,
      fontSize: 15,
      lineHeight: 21,
    },
    counter: {
      ...typography.caption,
      color: colors.textMuted,
      textAlign: 'right',
      marginTop: -spacing.sm,
    },
    emailInput: {
      borderRadius: radius.control,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surface,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.md,
      color: colors.text,
      fontSize: 15,
    },
    diagnosticsCard: {
      backgroundColor: colors.surface,
      borderRadius: radius.card,
      borderWidth: 1,
      borderColor: colors.border,
      padding: spacing.lg,
      gap: spacing.sm,
    },
    diagnosticsHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      marginBottom: spacing.xs,
    },
    diagnosticsTitle: {
      ...typography.rowTitle,
      color: colors.text,
    },
    diagnosticsRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.md,
    },
    diagnosticsLabel: {
      ...typography.caption,
      color: colors.textMuted,
    },
    diagnosticsValue: {
      ...typography.caption,
      fontWeight: '700',
      color: colors.text,
      flexShrink: 1,
    },
    sendButton: {
      marginTop: spacing.sm,
    },
  });
}
