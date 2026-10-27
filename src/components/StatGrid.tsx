import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { AppColors, useThemedStyles } from '../theme';
import { radius, spacing, typography } from '../theme/tokens';

export interface StatItem {
  label: string;
  value: string | number;
  /** Přebarví číslo, např. akcentem pro položky, které vyžadují pozornost. */
  color?: string;
}

interface StatGridProps {
  items: StatItem[];
  /** `row` je jeden pás bez okrajů do karty, `grid` je mřížka 2xN. */
  variant?: 'row' | 'grid';
}

/**
 * Jednotné zobrazení číselných statistik. Nahrazuje quickStatsPanel,
 * statsRow, moderationStatsGrid, activityStatsGrid a summaryGrid, které
 * dřív existovaly paralelně a lišily se velikostí písma i odsazením.
 */
export function StatGrid({ items, variant = 'row' }: StatGridProps) {
  const styles = useThemedStyles(createStyles);

  if (variant === 'grid') {
    return (
      <View style={styles.grid}>
        {items.map((item) => (
          <View key={item.label} style={styles.gridCell}>
            <Text style={[styles.value, item.color ? { color: item.color } : null]}>{item.value}</Text>
            <Text style={styles.label}>{item.label}</Text>
          </View>
        ))}
      </View>
    );
  }

  return (
    <View style={styles.row}>
      {items.map((item, index) => (
        <React.Fragment key={item.label}>
          {index > 0 ? <View style={styles.divider} /> : null}
          <View style={styles.rowCell}>
            <Text style={[styles.value, item.color ? { color: item.color } : null]}>{item.value}</Text>
            <Text style={styles.label}>{item.label}</Text>
          </View>
        </React.Fragment>
      ))}
    </View>
  );
}

function createStyles(colors: AppColors) {
  return StyleSheet.create({
    row: {
      flexDirection: 'row',
      backgroundColor: colors.surface,
      borderRadius: radius.card,
      borderWidth: 1,
      borderColor: colors.border,
      paddingVertical: spacing.lg,
    },
    rowCell: {
      flex: 1,
      alignItems: 'center',
    },
    divider: {
      width: 1,
      backgroundColor: colors.border,
      marginVertical: spacing.xs,
    },
    grid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: spacing.sm,
    },
    gridCell: {
      // Dvě dlaždice na řádek s osmipixelovou mezerou mezi nimi.
      flexBasis: '48%',
      flexGrow: 1,
      alignItems: 'center',
      backgroundColor: colors.surface,
      borderRadius: radius.control,
      borderWidth: 1,
      borderColor: colors.border,
      paddingVertical: spacing.md,
      paddingHorizontal: spacing.sm,
    },
    value: {
      ...typography.metric,
      color: colors.text,
    },
    label: {
      ...typography.caption,
      color: colors.textMuted,
      marginTop: 2,
      textAlign: 'center',
    },
  });
}
