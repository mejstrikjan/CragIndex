import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { ASCENT_STYLES, AscentStyle, RouteType, getAscentStylesForRouteType } from '../types';
import { AppColors, useAppTheme, useThemedStyles } from '../theme';
import { radius, spacing, typography } from '../theme/tokens';
import { Icon } from './Icon';
import { ASCENT_STYLE_ICONS } from './AscentStyleMark';

interface Props {
  value: AscentStyle;
  onChange: (style: AscentStyle) => void;
  /**
   * Typ cesty. Boulder nemá redpoint ani top rope (nejde o lano), lanová
   * cesta nemá solo. Bez typu se nabídne všechno.
   */
  routeType?: RouteType | null;
}

export function AscentStylePicker({ value, onChange, routeType }: Props) {
  const { colors } = useAppTheme();
  const styles = useThemedStyles(createStyles);
  const allowed = getAscentStylesForRouteType(routeType);
  // Aktuální hodnota zůstane vidět, i když k typu cesty nepatří - třeba
  // starší redpoint u boulderu. Jinak by v editaci nebylo nic vybrané.
  const options = ASCENT_STYLES.filter(
    (option) => allowed.includes(option.value) || option.value === value
  ).map((option) => ({ ...option, icon: ASCENT_STYLE_ICONS[option.value] }));

  return (
    <View style={styles.row}>
      {options.map((option) => {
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
