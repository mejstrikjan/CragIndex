import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { AppColors, useAppTheme, useThemedStyles } from '../theme';
import { radius, spacing, typography } from '../theme/tokens';
import { Icon } from './Icon';

interface SessionStripProps {
  /** Název oblasti, ve které uživatel je. */
  areaName: string;
  /** Doba běhu session, už naformátovaná. `null`, když session neběží. */
  runningLabel: string | null;
  ascentCount: number;
  /** Ukončí session. Vynechané, když session neběží. */
  onEndSession?: () => void;
  /** Spustí session. Vynechané, když už běží. */
  onStartSession?: () => void;
  /**
   * Session běží, ale jinde (nebo bez oblasti). Místo „Spustit" se nabídne
   * přesun - nová session by tu běžící ukončila.
   */
  onMoveSessionHere?: () => void;
}

/**
 * Jednořádkový pás „kde jsem a jak dlouho".
 *
 * Nahradil stavovou kartu, která brala ~275 dp, měla vlastní seznam tří cest
 * a vlastní zápis výstupu. Ten obsah převzal rozcestník oblasti, takže tady
 * zbývá jen to, co musí být vidět pořád: oblast, doba, počet výstupů a jedno
 * tlačítko. Na malém displeji je to rozdíl mezi jednou a třemi viditelnými
 * cestami.
 */
export function SessionStrip({
  areaName,
  runningLabel,
  ascentCount,
  onEndSession,
  onStartSession,
  onMoveSessionHere,
}: SessionStripProps) {
  const { colors } = useAppTheme();
  const styles = useThemedStyles(createStyles);
  const running = runningLabel !== null;

  return (
    <View style={[styles.strip, running && styles.stripActive]}>
      {running ? <View style={styles.liveDot} /> : <Icon name="pin" size={14} color={colors.textMuted} />}

      <Text style={styles.areaName} numberOfLines={1}>
        {areaName}
      </Text>

      {running ? (
        <Text style={styles.meta} numberOfLines={1}>
          {runningLabel}
          {ascentCount > 0 ? ` · ${ascentCount}×` : ''}
        </Text>
      ) : null}

      {running && onEndSession ? (
        <TouchableOpacity
          onPress={onEndSession}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityLabel="Ukončit session"
          hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
        >
          <Text style={styles.action}>Ukončit</Text>
        </TouchableOpacity>
      ) : null}

      {!running && onMoveSessionHere ? (
        <TouchableOpacity
          onPress={onMoveSessionHere}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityLabel="Přesunout běžící session do této oblasti"
          hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
          style={styles.actionWrap}
        >
          <Text style={styles.action}>Přesunout session sem</Text>
        </TouchableOpacity>
      ) : null}

      {!running && !onMoveSessionHere && onStartSession ? (
        <TouchableOpacity
          onPress={onStartSession}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityLabel="Spustit session"
          hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
        >
          <Text style={styles.action}>Spustit session</Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

function createStyles(colors: AppColors) {
  return StyleSheet.create({
    strip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      paddingHorizontal: spacing.lg,
      paddingVertical: spacing.md,
      backgroundColor: colors.surface,
      borderBottomWidth: 1,
      borderBottomColor: colors.border,
    },
    stripActive: {
      backgroundColor: colors.primarySoft,
      borderBottomColor: colors.primary,
    },
    liveDot: {
      width: 8,
      height: 8,
      borderRadius: radius.pill,
      backgroundColor: colors.primary,
    },
    areaName: {
      ...typography.rowTitle,
      color: colors.text,
      flexShrink: 1,
    },
    meta: {
      ...typography.caption,
      color: colors.textMuted,
      flex: 1,
    },
    actionWrap: {
      marginLeft: 'auto',
    },
    action: {
      ...typography.caption,
      fontWeight: '800',
      color: colors.primary,
    },
  });
}
