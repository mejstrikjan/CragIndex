import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { AscentStyle, getAscentStyleLabel } from '../types';
import { AppColors, useAppTheme } from '../theme';
import { typography } from '../theme/tokens';
import { Icon, IconName } from './Icon';

/** Ikona stylu výstupu. Jediné místo - používá ji výběr stylu i řádky. */
export const ASCENT_STYLE_ICONS: Record<AscentStyle, IconName> = {
  onsight: 'eye',
  flash: 'flash',
  redpoint: 'dot',
  pinkpoint: 'bolt',
  solo: 'check',
  toprope: 'link',
  project: 'target',
};

export function getAscentStyleColor(style: AscentStyle, colors: AppColors): string {
  switch (style) {
    case 'onsight':
      return colors.labelViolet;
    case 'flash':
      return colors.star;
    case 'redpoint':
      return colors.danger;
    case 'pinkpoint':
      return colors.labelPink;
    case 'solo':
      return colors.primaryDark;
    case 'toprope':
      return colors.labelBlue;
    case 'project':
      return colors.warning;
    default:
      return colors.textMuted;
  }
}

/**
 * Styl výstupu jako barevná ikona s textem. Nahradila plnou pilulku
 * „● Redpoint“ - stejná informace, polovina vizuální váhy.
 */
export function AscentStyleMark({ style }: { style: AscentStyle }) {
  const { colors } = useAppTheme();
  // Neznámý styl (z novější verze přes sync) se ukáže jako redpoint.
  const known = style in ASCENT_STYLE_ICONS ? style : 'redpoint';
  const tint = getAscentStyleColor(known, colors);

  return (
    <View style={styles.mark}>
      <Icon name={ASCENT_STYLE_ICONS[known]} size={14} color={tint} />
      <Text style={[styles.label, { color: tint }]} numberOfLines={1}>
        {getAscentStyleLabel(known)}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  mark: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  label: {
    ...typography.caption,
    fontWeight: '700',
  },
});
