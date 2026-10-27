import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { RouteType, ROUTE_TYPE_OPTIONS } from '../types';
import { AppColors, useAppTheme, useThemedStyles } from '../theme';
import { radius, spacing, typography } from '../theme/tokens';
import { Icon } from './Icon';

interface Props {
  value: RouteType;
  onChange: (type: RouteType) => void;
  label?: string;
}

export function RouteTypePicker({ value, onChange, label = 'Typ cesty' }: Props) {
  const { colors } = useAppTheme();
  const styles = useThemedStyles(createStyles);

  return (
    <View style={styles.container}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <View style={styles.row}>
      {ROUTE_TYPE_OPTIONS.map((option) => {
        const active = value === option.value;
        return (
          <TouchableOpacity
            key={option.value}
            style={[styles.chip, active && styles.chipActive]}
            onPress={() => onChange(option.value)}
            activeOpacity={0.8}
          >
            <Icon name={option.icon} size={20} color={active ? colors.textOnDark : colors.text} />
            <Text style={[styles.label, active && styles.labelActive]}>{option.label}</Text>
          </TouchableOpacity>
        );
        })}
      </View>
    </View>
  );
}

function createStyles(colors: AppColors) {
  return StyleSheet.create({
    container: {
      gap: spacing.sm,
    },
    fieldLabel: {
      ...typography.caption,
      fontWeight: '700',
      color: colors.text,
    },
    row: {
      flexDirection: 'row',
      gap: spacing.sm,
    },
    chip: {
      flex: 1,
      alignItems: 'center',
      gap: spacing.xs,
      paddingVertical: spacing.md,
      borderRadius: radius.control,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surfaceMuted,
    },
    chipActive: {
      backgroundColor: colors.primary,
      borderColor: colors.primary,
    },
    label: {
      ...typography.caption,
      fontWeight: '700',
      color: colors.text,
    },
    labelActive: {
      color: colors.textOnDark,
    },
  });
}
