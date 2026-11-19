import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import type { ReleaseNote } from '../config/releaseNotes';
import { AppColors, useAppTheme, useThemedStyles } from '../theme';
import { radius, spacing, typography } from '../theme/tokens';
import { BottomSheet } from './BottomSheet';
import { Button } from './Button';
import { Icon } from './Icon';
import { formatStoredDate } from '../utils/date';

interface Props {
  visible: boolean;
  note: ReleaseNote | null;
  onClose: () => void;
}

/**
 * Panel „Co je nového", který vyskočí jednou po aktualizaci.
 *
 * Je to bottom sheet, ne obrazovka přes celou appku — po aktualizaci chce
 * člověk většinou pokračovat v tom, co dělal, ne se prokousávat changelogem.
 * Zavřít se dá i klepnutím mimo.
 */
export function ReleaseNotesSheet({ visible, note, onClose }: Props) {
  const { colors } = useAppTheme();
  const styles = useThemedStyles(createStyles);

  if (!note) {
    return null;
  }

  return (
    <BottomSheet
      visible={visible}
      title={note.title}
      subtitle={`Verze ${note.version} · ${formatStoredDate(note.date)}`}
      onClose={onClose}
      footer={<Button title="Rozumím" onPress={onClose} fullWidth />}
    >
      <View style={styles.list}>
        {note.highlights.map((highlight, index) => (
          <View key={`${note.version}-${index}`} style={styles.row}>
            <View style={styles.iconTile}>
              {highlight.icon ? (
                <Icon name={highlight.icon} size={16} color={colors.primary} />
              ) : (
                <Icon name="dot" size={10} color={colors.primary} />
              )}
            </View>
            <Text style={styles.text}>{highlight.text}</Text>
          </View>
        ))}
      </View>
    </BottomSheet>
  );
}

function createStyles(colors: AppColors) {
  return StyleSheet.create({
    list: {
      gap: spacing.lg,
    },
    row: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: spacing.md,
    },
    iconTile: {
      width: 32,
      height: 32,
      borderRadius: radius.control,
      backgroundColor: colors.primarySoft,
      alignItems: 'center',
      justifyContent: 'center',
    },
    text: {
      ...typography.body,
      color: colors.text,
      lineHeight: 20,
      flex: 1,
      paddingTop: spacing.xs,
    },
  });
}
