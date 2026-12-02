import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ascent, ASCENT_CATEGORIES, IndoorColor, RouteType } from '../types';
import { AppColors, useAppTheme, useThemedStyles } from '../theme';
import { spacing, typography } from '../theme/tokens';
import { formatStoredDate } from '../utils/date';
import { AscentStyleMark } from './AscentStyleMark';
import { HoldTile } from './HoldTile';
import { Icon } from './Icon';

interface AscentRowProps {
  ascent: Ascent;
  /**
   * Cesta výstupu. V deníku se ukáže dlaždice a název cesty, v detailu
   * cesty se vynechá - tam je cesta známá a řádek začíná datem.
   */
  route?: {
    name: string;
    grade: string;
    type: RouteType | null;
    indoorColor: IndoorColor | null;
  };
  onPress?: () => void;
  onDelete?: () => void;
}

/**
 * Řádek výstupu. Nahradil `AscentCard` s plnou pilulkou stylu a velkým
 * červeným tlačítkem „Smazat záznam“, které na každé kartě křičelo víc než
 * výstup sám.
 */
export function AscentRow({ ascent, route, onPress, onDelete }: AscentRowProps) {
  const { colors } = useAppTheme();
  const styles = useThemedStyles(createStyles);
  const category = ASCENT_CATEGORIES.find((item) => item.value === ascent.category && item.value);

  const meta: string[] = [];
  // Datum se v deníku neopakuje - výstupy jsou seskupené pod nadpisem dne.
  if (route) {
    if (route.grade) {
      meta.push(route.grade);
    }
  }
  if (category) {
    meta.push(category.label);
  }

  const body = (
    <>
      {route ? <HoldTile routeType={route.type} indoorColor={route.indoorColor} size={36} /> : null}
      <View style={styles.copy}>
        <Text style={styles.title} numberOfLines={1}>
          {route ? route.name : formatStoredDate(ascent.date)}
        </Text>
        {meta.length > 0 || !ascent.success ? (
          <View style={styles.metaLine}>
            {!ascent.success ? (
              <View style={styles.attempt}>
                <Icon name="sync" size={11} color={colors.textMuted} />
                <Text style={styles.meta}>Pokus</Text>
              </View>
            ) : null}
            {meta.length > 0 ? (
              <Text style={styles.meta} numberOfLines={1}>
                {meta.join(' · ')}
              </Text>
            ) : null}
          </View>
        ) : null}
        {ascent.notes ? (
          <Text style={styles.notes} numberOfLines={2}>
            {ascent.notes}
          </Text>
        ) : null}
      </View>
      <AscentStyleMark style={ascent.style} />
    </>
  );

  return (
    <View style={styles.row}>
      {onPress ? (
        <TouchableOpacity style={styles.main} onPress={onPress} activeOpacity={0.6} accessibilityRole="button">
          {body}
        </TouchableOpacity>
      ) : (
        <View style={styles.main}>{body}</View>
      )}
      {onDelete ? (
        <TouchableOpacity
          style={styles.deleteButton}
          onPress={onDelete}
          hitSlop={{ top: 8, bottom: 8, left: 4, right: 8 }}
          accessibilityRole="button"
          accessibilityLabel="Smazat záznam výstupu"
        >
          <Icon name="trash" size={15} color={colors.textMuted} />
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

function createStyles(colors: AppColors) {
  return StyleSheet.create({
    row: {
      flexDirection: 'row',
      alignItems: 'center',
    },
    main: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      paddingHorizontal: spacing.lg,
      paddingVertical: spacing.md,
      minHeight: 56,
    },
    copy: {
      flex: 1,
      gap: 2,
    },
    title: {
      ...typography.rowTitle,
      color: colors.text,
    },
    metaLine: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
    },
    attempt: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 3,
    },
    meta: {
      ...typography.caption,
      fontSize: 12,
      color: colors.textMuted,
      flexShrink: 1,
    },
    notes: {
      ...typography.caption,
      color: colors.textMuted,
      fontStyle: 'italic',
      marginTop: 2,
    },
    deleteButton: {
      width: 40,
      height: 44,
      alignItems: 'center',
      justifyContent: 'center',
      marginRight: spacing.xs,
    },
  });
}
