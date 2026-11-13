import React, { useCallback, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { AppColors, ThemePreference, useAppTheme, useThemedStyles } from '../../theme';
import { radius, spacing, typography } from '../../theme/tokens';
import { Screen, SectionHint, SectionLabel } from '../../components/Screen';
import { Icon, IconName } from '../../components/Icon';
import { useToast } from '../../ui/toast';

const THEME_OPTIONS: Array<{ value: ThemePreference; label: string; icon: IconName; hint: string }> = [
  {
    value: 'system',
    label: 'Podle systému',
    icon: 'sync',
    hint: 'Přepíná se spolu s nastavením telefonu.',
  },
  { value: 'light', label: 'Světlý', icon: 'sun', hint: 'Výchozí vzhled, vhodný na denní světlo.' },
  { value: 'dark', label: 'Tmavý', icon: 'moon', hint: 'Tlumené barvy pro lezení za šera a v hale.' },
];

/** Volba barevného režimu. */
export function AppearanceSettingsScreen() {
  const { colors, themePreference, resolvedTheme, setThemePreference } = useAppTheme();
  const styles = useThemedStyles(createStyles);
  const toast = useToast();
  const [updating, setUpdating] = useState(false);

  const handleThemeChange = useCallback(
    async (nextTheme: ThemePreference) => {
      if (nextTheme === themePreference) {
        return;
      }

      setUpdating(true);
      try {
        await setThemePreference(nextTheme);
      } catch (error) {
        toast.show({ title: 'Vzhled', message: String(error), variant: 'error' });
      } finally {
        setUpdating(false);
      }
    },
    [setThemePreference, themePreference, toast]
  );

  return (
    <Screen>
      <SectionLabel>Barevný režim</SectionLabel>
      <View style={styles.options}>
        {THEME_OPTIONS.map((option) => {
          const active = themePreference === option.value;
          return (
            <TouchableOpacity
              key={option.value}
              style={[styles.option, active && styles.optionActive]}
              onPress={() => handleThemeChange(option.value)}
              disabled={updating}
              activeOpacity={0.8}
              accessibilityRole="radio"
              accessibilityState={{ checked: active, disabled: updating }}
              accessibilityLabel={option.label}
              accessibilityHint={option.hint}
            >
              <View style={[styles.optionIcon, active && styles.optionIconActive]}>
                <Icon name={option.icon} size={22} color={active ? colors.textOnDark : colors.primary} />
              </View>
              <View style={styles.optionCopy}>
                <Text style={styles.optionLabel}>{option.label}</Text>
                <Text style={styles.optionHint}>{option.hint}</Text>
              </View>
              <View style={[styles.radio, active && styles.radioActive]}>
                {active ? <Icon name="check" size={12} color={colors.textOnDark} /> : null}
              </View>
            </TouchableOpacity>
          );
        })}
      </View>
      <SectionHint>
        {themePreference === 'system'
          ? `Podle systému je teď zapnutý ${resolvedTheme === 'dark' ? 'tmavý' : 'světlý'} režim.`
          : 'Volba se ukládá do zařízení a platí i po restartu aplikace.'}
      </SectionHint>
    </Screen>
  );
}

function createStyles(colors: AppColors) {
  return StyleSheet.create({
    options: {
      gap: spacing.md,
    },
    option: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      backgroundColor: colors.surface,
      borderRadius: radius.card,
      borderWidth: 1,
      borderColor: colors.border,
      padding: spacing.lg,
    },
    optionActive: {
      borderColor: colors.primary,
      backgroundColor: colors.primarySoft,
    },
    optionIcon: {
      width: 40,
      height: 40,
      borderRadius: radius.control,
      backgroundColor: colors.primarySoft,
      alignItems: 'center',
      justifyContent: 'center',
    },
    optionIconActive: {
      backgroundColor: colors.primary,
    },
    optionCopy: {
      flex: 1,
    },
    optionLabel: {
      ...typography.rowTitle,
      color: colors.text,
    },
    optionHint: {
      ...typography.caption,
      color: colors.textMuted,
      marginTop: 2,
      lineHeight: 18,
    },
    radio: {
      width: 22,
      height: 22,
      borderRadius: 11,
      borderWidth: 1.5,
      borderColor: colors.border,
      alignItems: 'center',
      justifyContent: 'center',
    },
    radioActive: {
      backgroundColor: colors.primary,
      borderColor: colors.primary,
    },
  });
}
