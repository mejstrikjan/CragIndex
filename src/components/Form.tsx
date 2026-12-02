import React, { forwardRef } from 'react';
import { StyleSheet, Switch, Text, TextInput, TextInputProps, View, ViewStyle } from 'react-native';
import { AppColors, useAppTheme, useThemedStyles } from '../theme';
import { radius, spacing, typography } from '../theme/tokens';
import { Icon, IconName } from './Icon';

/**
 * Sdílené prvky formulářů.
 *
 * Každý formulář (výstup, cesta, oblast, přihlášení, zpětná vazba) si dřív
 * kreslil vlastní popisky a inputy s vlastními rádiusy (10, 12, 14) a
 * velikostmi písma. Tady je jedna podoba pro celou aplikaci.
 */

interface FormFieldProps {
  label: string;
  /** Vysvětlivka pod polem. */
  hint?: string | null;
  /** Chybová hláška pod polem. Má přednost před vysvětlivkou. */
  error?: string | null;
  /** Prvek vpravo od popisku, třeba odkaz „Jsem tady“. */
  accessory?: React.ReactNode;
  children: React.ReactNode;
  style?: ViewStyle;
}

export function FormField({ label, hint, error, accessory, children, style }: FormFieldProps) {
  const styles = useThemedStyles(createStyles);
  return (
    <View style={[styles.field, style]}>
      <View style={styles.labelRow}>
        <Text style={styles.label}>{label}</Text>
        {accessory}
      </View>
      {children}
      {error ? (
        <Text style={styles.error}>{error}</Text>
      ) : hint ? (
        <Text style={styles.hint}>{hint}</Text>
      ) : null}
    </View>
  );
}

interface TextFieldProps extends TextInputProps {
  invalid?: boolean;
}

export const TextField = forwardRef<TextInput, TextFieldProps>(function TextField(
  { invalid, style, multiline, ...props },
  ref
) {
  const { colors } = useAppTheme();
  const styles = useThemedStyles(createStyles);
  return (
    <TextInput
      ref={ref}
      placeholderTextColor={colors.textMuted}
      multiline={multiline}
      textAlignVertical={multiline ? 'top' : 'center'}
      style={[styles.input, multiline && styles.inputMultiline, invalid && styles.inputInvalid, style]}
      {...props}
    />
  );
});

interface SwitchRowProps {
  icon?: IconName;
  title: string;
  subtitle?: string;
  value: boolean;
  onValueChange: (value: boolean) => void;
}

/** Řádek s přepínačem. Patří do `ListGroup`, stejně jako `ListRow`. */
export function SwitchRow({ icon, title, subtitle, value, onValueChange }: SwitchRowProps) {
  const { colors } = useAppTheme();
  const styles = useThemedStyles(createStyles);
  return (
    <View style={styles.switchRow}>
      {icon ? (
        <View style={styles.switchTile}>
          <Icon name={icon} size={20} color={colors.primary} />
        </View>
      ) : null}
      <View style={styles.switchCopy}>
        <Text style={styles.switchTitle}>{title}</Text>
        {subtitle ? <Text style={styles.switchSubtitle}>{subtitle}</Text> : null}
      </View>
      <Switch
        value={value}
        onValueChange={onValueChange}
        trackColor={{ false: colors.border, true: colors.primary }}
        thumbColor={colors.surface}
        accessibilityLabel={title}
      />
    </View>
  );
}

function createStyles(colors: AppColors) {
  return StyleSheet.create({
    field: {
      gap: spacing.sm,
    },
    labelRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.md,
      marginHorizontal: spacing.xs,
    },
    label: {
      ...typography.overline,
      color: colors.textMuted,
      textTransform: 'uppercase',
    },
    hint: {
      ...typography.caption,
      color: colors.textMuted,
      lineHeight: 18,
      marginHorizontal: spacing.xs,
    },
    error: {
      ...typography.caption,
      color: colors.danger,
      marginHorizontal: spacing.xs,
    },
    input: {
      backgroundColor: colors.surface,
      borderRadius: radius.control,
      borderWidth: 1,
      borderColor: colors.border,
      paddingHorizontal: spacing.lg,
      paddingVertical: spacing.md,
      fontSize: 16,
      color: colors.text,
      minHeight: 48,
    },
    inputMultiline: {
      minHeight: 96,
      paddingTop: spacing.md,
    },
    inputInvalid: {
      borderColor: colors.danger,
    },
    switchRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      paddingHorizontal: spacing.lg,
      paddingVertical: spacing.md,
      minHeight: 56,
    },
    switchTile: {
      width: 36,
      height: 36,
      borderRadius: radius.control,
      backgroundColor: colors.primarySoft,
      alignItems: 'center',
      justifyContent: 'center',
    },
    switchCopy: {
      flex: 1,
      gap: 2,
    },
    switchTitle: {
      ...typography.rowTitle,
      color: colors.text,
    },
    switchSubtitle: {
      ...typography.caption,
      color: colors.textMuted,
    },
  });
}
