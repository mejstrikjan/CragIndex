import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View, ViewStyle } from 'react-native';
import { Image } from 'expo-image';
import { AppColors, useAppTheme, useThemedStyles } from '../theme';
import { radius, spacing, typography } from '../theme/tokens';
import { Icon, IconName } from './Icon';

interface ListRowProps {
  icon?: IconName;
  /**
   * Náhledový obrázek místo ikony, např. fotka oblasti. Když chybí, zůstane
   * ikona, takže řádky s náhledem i bez něj drží stejné zarovnání.
   */
  imageUri?: string | null;
  title: string;
  subtitle?: string;
  /** Číslo vpravo v pilulce, typicky počet nepřečtených. Nula se skryje. */
  badge?: number;
  /** Krátký text vpravo místo badge, např. aktuální hodnota nastavení. */
  value?: string;
  onPress?: () => void;
  /** Skryje šipku u řádku, který nikam nenavigeuje. */
  hideChevron?: boolean;
  /** Vybarví ikonu a nadpis červeně. */
  destructive?: boolean;
  disabled?: boolean;
}

/**
 * Jeden navigační řádek rozcestníku. Nahrazuje panely, které si každá
 * obrazovka kreslila sama.
 */
export function ListRow({
  icon,
  imageUri,
  title,
  subtitle,
  badge,
  value,
  onPress,
  hideChevron = false,
  destructive = false,
  disabled = false,
}: ListRowProps) {
  const { colors } = useAppTheme();
  const styles = useThemedStyles(createStyles);
  const tint = destructive ? colors.danger : colors.primary;

  const content = (
    <>
      {imageUri ? (
        <Image
          source={{ uri: imageUri }}
          style={styles.imageTile}
          contentFit="cover"
          transition={150}
          accessibilityIgnoresInvertColors
        />
      ) : icon ? (
        <View style={[styles.iconTile, destructive && styles.iconTileDestructive]}>
          <Icon name={icon} size={20} color={tint} />
        </View>
      ) : null}
      <View style={styles.copy}>
        <Text style={[styles.title, destructive && styles.titleDestructive]} numberOfLines={1}>
          {title}
        </Text>
        {subtitle ? (
          <Text style={styles.subtitle} numberOfLines={2}>
            {subtitle}
          </Text>
        ) : null}
      </View>
      {badge && badge > 0 ? (
        <View style={styles.badge}>
          <Text style={styles.badgeText}>{badge > 99 ? '99+' : badge}</Text>
        </View>
      ) : null}
      {value ? <Text style={styles.value}>{value}</Text> : null}
      {onPress && !hideChevron ? (
        <Icon name="chevron" size={16} color={colors.textMuted} style={styles.chevron} />
      ) : null}
    </>
  );

  if (!onPress) {
    return <View style={styles.row}>{content}</View>;
  }

  return (
    <TouchableOpacity
      style={[styles.row, disabled && styles.rowDisabled]}
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      activeOpacity={0.6}
    >
      {content}
    </TouchableOpacity>
  );
}

/**
 * Obal pro skupinu řádků. Kreslí jeden okraj okolo celé skupiny a oddělovače
 * mezi řádky, takže skupina působí jako jedna karta, ne jako sada karet.
 */
export function ListGroup({ children, style }: { children: React.ReactNode; style?: ViewStyle }) {
  const styles = useThemedStyles(createStyles);
  const rows = React.Children.toArray(children).filter(Boolean);

  return (
    <View style={[styles.group, style]}>
      {rows.map((row, index) => (
        <View key={index}>
          {index > 0 ? <View style={styles.divider} /> : null}
          {row}
        </View>
      ))}
    </View>
  );
}

/**
 * Položka seskupeného seznamu ve `FlatList`/`SectionList`.
 *
 * `ListGroup` potřebuje všechny řádky najednou, což u virtualizovaného
 * seznamu nejde. Tady si každá položka podle pozice dokreslí svůj kus
 * společné karty: první horní rohy, poslední spodní, mezi nimi oddělovač.
 * Výsledek vypadá stejně jako `ListGroup` na rozcestníku oblasti.
 */
export function GroupedItem({
  index,
  count,
  children,
}: {
  index: number;
  count: number;
  children: React.ReactNode;
}) {
  const styles = useThemedStyles(createStyles);
  const first = index === 0;
  const last = index === count - 1;

  return (
    <View
      style={[
        styles.groupedItem,
        first && styles.groupedItemFirst,
        last && styles.groupedItemLast,
      ]}
    >
      {!first ? <View style={styles.divider} /> : null}
      {children}
    </View>
  );
}

function createStyles(colors: AppColors) {
  return StyleSheet.create({
    group: {
      backgroundColor: colors.surface,
      borderRadius: radius.card,
      borderWidth: 1,
      borderColor: colors.border,
      overflow: 'hidden',
    },
    groupedItem: {
      marginHorizontal: spacing.lg,
      backgroundColor: colors.surface,
      borderLeftWidth: 1,
      borderRightWidth: 1,
      borderColor: colors.border,
      overflow: 'hidden',
    },
    groupedItemFirst: {
      borderTopWidth: 1,
      borderTopLeftRadius: radius.card,
      borderTopRightRadius: radius.card,
    },
    groupedItemLast: {
      borderBottomWidth: 1,
      borderBottomLeftRadius: radius.card,
      borderBottomRightRadius: radius.card,
    },
    divider: {
      height: 1,
      backgroundColor: colors.border,
      // Jednotné odsazení bez ohledu na to, zda řádek má ikonu — skupiny
      // míchají oba typy a odsazení podle ikony vypadalo rozbitě.
      marginLeft: spacing.lg,
    },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      paddingHorizontal: spacing.lg,
      paddingVertical: spacing.md + 2,
      minHeight: 56,
    },
    rowDisabled: {
      opacity: 0.45,
    },
    iconTile: {
      width: 36,
      height: 36,
      borderRadius: radius.control,
      backgroundColor: colors.primarySoft,
      alignItems: 'center',
      justifyContent: 'center',
    },
    imageTile: {
      width: 36,
      height: 36,
      borderRadius: radius.control,
      backgroundColor: colors.primarySoft,
    },
    iconTileDestructive: {
      backgroundColor: colors.surfaceMuted,
    },
    copy: {
      flex: 1,
    },
    title: {
      ...typography.rowTitle,
      color: colors.text,
    },
    titleDestructive: {
      color: colors.danger,
    },
    subtitle: {
      ...typography.caption,
      color: colors.textMuted,
      marginTop: 2,
      lineHeight: 18,
    },
    badge: {
      minWidth: 22,
      height: 22,
      borderRadius: radius.pill,
      backgroundColor: colors.danger,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: 6,
    },
    badgeText: {
      color: colors.textOnDark,
      fontSize: 11,
      fontWeight: '800',
    },
    value: {
      ...typography.caption,
      color: colors.textMuted,
      fontWeight: '600',
    },
    chevron: {
      marginLeft: -spacing.xs,
    },
  });
}
