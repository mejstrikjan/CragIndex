import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View, ViewStyle } from 'react-native';
import { AppColors, useAppTheme, useThemedStyles } from '../theme';
import { radius, spacing, typography } from '../theme/tokens';
import { Icon, IconName } from './Icon';

interface ChipProps {
  label: string;
  active?: boolean;
  onPress?: () => void;
  disabled?: boolean;
  /** Malé číslo za textem, např. počet výsledků. */
  count?: number;
  /** Glyf za textem, např. směr řazení. */
  icon?: IconName;
  /** Glyf před textem, např. ikona stavu cesty. */
  leadingIcon?: IconName;
  /** Rotace glyfu, aby šel chevron použít jako šipka nahoru i dolů. */
  iconStyle?: ViewStyle;
  /**
   * Udělá z chipu odebíratelný štítek s křížkem. Používá se v liště
   * aktivních filtrů nad seznamem.
   */
  onRemove?: () => void;
}

/** Přepínatelný chip pro filtry. Jediná varianta pro celou aplikaci. */
export function Chip({
  label,
  active = false,
  onPress,
  disabled = false,
  count,
  icon,
  leadingIcon,
  iconStyle,
  onRemove,
}: ChipProps) {
  const { colors } = useAppTheme();
  const styles = useThemedStyles(createStyles);
  const text = count === undefined ? label : `${label} ${count}`;

  const content = (
    <>
      {leadingIcon ? (
        <Icon name={leadingIcon} size={12} color={active ? colors.textOnDark : colors.textMuted} />
      ) : null}
      <Text style={[styles.text, active && styles.textActive]}>{text}</Text>
      {icon ? (
        <Icon
          name={icon}
          size={12}
          color={active ? colors.textOnDark : colors.textMuted}
          style={iconStyle}
        />
      ) : null}
      {onRemove ? (
        <TouchableOpacity
          onPress={onRemove}
          hitSlop={{ top: 10, bottom: 10, left: 6, right: 10 }}
          activeOpacity={0.6}
          accessibilityRole="button"
          accessibilityLabel={`Odebrat filtr ${text}`}
        >
          <Icon name="close" size={11} color={active ? colors.textOnDark : colors.textMuted} />
        </TouchableOpacity>
      ) : null}
    </>
  );

  if (!onPress) {
    return <View style={[styles.chip, active && styles.chipActive]}>{content}</View>;
  }

  return (
    <TouchableOpacity
      style={[styles.chip, active && styles.chipActive, disabled && styles.chipDisabled]}
      onPress={onPress}
      disabled={disabled}
      activeOpacity={0.7}
      accessibilityRole="button"
      accessibilityState={{ selected: active, disabled }}
    >
      {content}
    </TouchableOpacity>
  );
}

/** Obal pro zalamovanou řadu chipů. */
export function ChipRow({ children, style }: { children: React.ReactNode; style?: ViewStyle }) {
  const styles = useThemedStyles(createStyles);
  return <View style={[styles.row, style]}>{children}</View>;
}

/**
 * Segmentový přepínač pro vzájemně se vylučující režimy. Vizuálně odlišený
 * od chipů, aby bylo poznat, že je vybraná vždy právě jedna možnost.
 */
export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
}: {
  options: Array<{ value: T; label: string }>;
  value: T;
  onChange: (value: T) => void;
}) {
  const styles = useThemedStyles(createStyles);

  return (
    <View style={styles.segmentTrack}>
      {options.map((option) => {
        const active = option.value === value;
        return (
          <TouchableOpacity
            key={option.value}
            style={[styles.segment, active && styles.segmentActive]}
            onPress={() => onChange(option.value)}
            activeOpacity={0.8}
          >
            <Text style={[styles.segmentText, active && styles.segmentTextActive]} numberOfLines={1}>
              {option.label}
            </Text>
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
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.xs,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.sm,
      borderRadius: radius.chip,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surfaceMuted,
    },
    chipActive: {
      backgroundColor: colors.primary,
      borderColor: colors.primary,
    },
    chipDisabled: {
      opacity: 0.45,
    },
    text: {
      ...typography.caption,
      fontWeight: '600',
      color: colors.text,
    },
    textActive: {
      color: colors.textOnDark,
    },
    segmentTrack: {
      flexDirection: 'row',
      backgroundColor: colors.surfaceMuted,
      borderRadius: radius.control,
      borderWidth: 1,
      borderColor: colors.border,
      padding: 3,
      gap: 3,
    },
    segment: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      paddingVertical: spacing.sm + 2,
      borderRadius: radius.control - 3,
    },
    segmentActive: {
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
    },
    segmentText: {
      ...typography.caption,
      fontWeight: '700',
      color: colors.textMuted,
    },
    segmentTextActive: {
      color: colors.text,
    },
  });
}
