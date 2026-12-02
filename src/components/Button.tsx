import React from 'react';
import { TouchableOpacity, Text, StyleSheet, ActivityIndicator, ViewStyle, TextStyle } from 'react-native';
import { AppColors, useAppTheme, useThemedStyles } from '../theme';
import { elevation, radius, spacing, typography } from '../theme/tokens';

type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'accent';
type ButtonSize = 'small' | 'medium' | 'large';

interface ButtonProps {
  title: string;
  onPress: () => void;
  variant?: ButtonVariant;
  size?: ButtonSize;
  disabled?: boolean;
  loading?: boolean;
  fullWidth?: boolean;
  style?: ViewStyle;
  textStyle?: TextStyle;
}

export function Button({
  title,
  onPress,
  variant = 'primary',
  size = 'medium',
  disabled = false,
  loading = false,
  fullWidth = false,
  style,
  textStyle,
}: ButtonProps) {
  const { colors } = useAppTheme();
  const styles = useThemedStyles(createStyles);

  const isDisabled = disabled || loading;

  const buttonStyles: ViewStyle[] = [
    styles.base,
    styles[`${variant}Button` as keyof typeof styles] as ViewStyle,
    styles[`${size}Size` as keyof typeof styles] as ViewStyle,
    fullWidth && styles.fullWidth,
    isDisabled && styles.disabled,
    style,
  ].filter(Boolean) as ViewStyle[];

  const textStyles: TextStyle[] = [
    styles.baseText,
    styles[`${variant}Text` as keyof typeof styles] as TextStyle,
    styles[`${size}Text` as keyof typeof styles] as TextStyle,
    isDisabled && styles.disabledText,
    textStyle,
  ].filter(Boolean) as TextStyle[];

  return (
    <TouchableOpacity
      style={buttonStyles}
      onPress={onPress}
      disabled={isDisabled}
      activeOpacity={0.8}
    >
      {loading ? (
        <ActivityIndicator
          size="small"
          color={variant === 'primary' || variant === 'danger' || variant === 'accent' ? colors.textOnDark : colors.primary}
        />
      ) : (
        <Text style={textStyles}>{title}</Text>
      )}
    </TouchableOpacity>
  );
}

function createStyles(colors: AppColors) {
  return StyleSheet.create({
    base: {
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: radius.control,
    },
    baseText: {
      fontWeight: '700',
    },
    fullWidth: {
      width: '100%',
    },
    disabled: {
      opacity: 0.5,
    },
    disabledText: {
      opacity: 0.8,
    },

    primaryButton: {
      backgroundColor: colors.primary,
      ...elevation(colors.primary, 'floating'),
    },
    primaryText: {
      color: colors.textOnDark,
    },

    secondaryButton: {
      backgroundColor: colors.surfaceMuted,
      borderWidth: 1,
      borderColor: colors.border,
    },
    secondaryText: {
      color: colors.text,
    },

    ghostButton: {
      backgroundColor: 'transparent',
    },
    ghostText: {
      color: colors.primary,
    },

    dangerButton: {
      backgroundColor: colors.danger,
      ...elevation(colors.danger, 'floating'),
    },
    dangerText: {
      color: colors.textOnDark,
    },

    accentButton: {
      backgroundColor: colors.primary,
      ...elevation(colors.primary, 'floating'),
    },
    accentText: {
      color: colors.textOnDark,
    },

    // Výšku drží minHeight, ne padding: tokeny odsazení jdou po čtyřech
    // pixelech a dřívější 14/18 px by se jinak nedalo trefit. Střední
    // tlačítko je tak vysoké jako TextField, takže spolu ve formuláři lícují.
    smallSize: {
      paddingVertical: spacing.sm,
      paddingHorizontal: spacing.md,
      borderRadius: radius.chip,
    },
    smallText: {
      fontSize: typography.overline.fontSize,
    },

    mediumSize: {
      paddingVertical: spacing.md,
      paddingHorizontal: spacing.xl,
      minHeight: 48,
      borderRadius: radius.control,
    },
    mediumText: {
      fontSize: typography.body.fontSize,
    },

    largeSize: {
      paddingVertical: spacing.lg,
      paddingHorizontal: spacing.xl,
      minHeight: 56,
      borderRadius: radius.card,
    },
    largeText: {
      fontSize: typography.cardTitle.fontSize,
    },
  });
}
