import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { AscentStyle } from '../types';
import { AppColors, useAppTheme, useThemedStyles } from '../theme';
import { radius, spacing, typography } from '../theme/tokens';
import { Icon, IconName } from './Icon';

interface Props {
  value: AscentStyle;
  onChange: (style: AscentStyle) => void;
}

const STYLES: Array<{ value: AscentStyle; label: string; icon: IconName }> = [
  { value: 'onsight', label: 'On-sight', icon: 'eye' },
  { value: 'flash', label: 'Flash', icon: 'flash' },
  { value: 'redpoint', label: 'Redpoint', icon: 'dot' },
  { value: 'toprope', label: 'Top rope', icon: 'link' },
  { value: 'project', label: 'Projekt', icon: 'target' },
];

export function AscentStylePicker({ value, onChange }: Props) {
  const { colors } = useAppTheme();
  const styles = useThemedStyles(createStyles);

  return (
    <View style={styles.row}>
      {STYLES.map((option) => {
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
  );
}

function createStyles(colors: AppColors) {
  return StyleSheet.create({
    row: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: spacing.sm,
    },
    chip: {
      flexGrow: 1,
      flexBasis: '30%',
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
