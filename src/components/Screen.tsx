import React from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, View, ViewStyle } from 'react-native';
import { AppColors, useAppTheme, useThemedStyles } from '../theme';
import { spacing, typography } from '../theme/tokens';

interface ScreenProps {
  children: React.ReactNode;
  /** Zapne pull-to-refresh. Bez callbacku se gesto nenabízí. */
  onRefresh?: () => Promise<void> | void;
  refreshing?: boolean;
  /** Vypne vnitřní ScrollView pro obrazovky s vlastním seznamem. */
  scroll?: boolean;
  contentStyle?: ViewStyle;
}

/**
 * Obal obrazovky: pozadí z tématu, jednotný padding a refresh control se
 * stejným nastavením barev všude.
 */
export function Screen({ children, onRefresh, refreshing = false, scroll = true, contentStyle }: ScreenProps) {
  const { colors } = useAppTheme();
  const styles = useThemedStyles(createStyles);

  if (!scroll) {
    return <View style={styles.container}>{children}</View>;
  }

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={[styles.content, contentStyle]}
      refreshControl={
        onRefresh ? (
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            colors={[colors.primary]}
            tintColor={colors.primary}
            progressBackgroundColor={colors.surface}
          />
        ) : undefined
      }
    >
      {children}
    </ScrollView>
  );
}

/**
 * Verzálkový popisek nad skupinou. Drží konzistentní odsazení, takže mezi
 * sekcemi nevznikají nestejné mezery.
 */
export function SectionLabel({ children, style }: { children: string; style?: ViewStyle }) {
  const styles = useThemedStyles(createStyles);
  return (
    <Text style={[styles.sectionLabel, style]}>{children.toUpperCase()}</Text>
  );
}

/** Vysvětlující text pod skupinou, menší a tlumený. */
export function SectionHint({ children }: { children: React.ReactNode }) {
  const styles = useThemedStyles(createStyles);
  return <Text style={styles.sectionHint}>{children}</Text>;
}

function createStyles(colors: AppColors) {
  return StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: colors.background,
    },
    content: {
      padding: spacing.lg,
      paddingBottom: spacing.xxl,
      gap: spacing.lg,
    },
    sectionLabel: {
      ...typography.overline,
      color: colors.textMuted,
      textTransform: 'uppercase',
      marginBottom: -spacing.sm,
      marginLeft: spacing.xs,
    },
    sectionHint: {
      ...typography.caption,
      color: colors.textMuted,
      lineHeight: 19,
      marginTop: -spacing.sm,
      marginHorizontal: spacing.xs,
    },
  });
}
