import React from 'react';
import { ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { AppColors, useAppTheme, useThemedStyles } from '../theme';
import { radius, spacing, typography } from '../theme/tokens';
import { Chip } from './Chip';
import { Icon, IconName } from './Icon';

/** Odebíratelný štítek v liště. */
export interface FilterBarChip {
  key: string;
  label: string;
  onRemove: () => void;
}

/**
 * Přepínač na jedno klepnutí přímo v liště, bez otevírání panelu filtrů.
 * Je pro ty podmínky, které se zapínají a vypínají pořád — u seznamu cest
 * „Skrýt vylezené“.
 */
export interface FilterBarToggle {
  key: string;
  label: string;
  icon?: IconName;
  active: boolean;
  onToggle: () => void;
}

interface FilterBarProps {
  /** Hledání. Vynechané, pokud obrazovka hledání nenabízí (např. mapa). */
  search?: {
    value: string;
    placeholder: string;
    onChange: (value: string) => void;
    onSubmit?: () => void;
  };
  /** Počet aktivních filtrů na odznaku tlačítka. */
  activeCount: number;
  onOpenFilters: () => void;
  /** Přepínače na jedno klepnutí, nad pásem štítků. */
  toggles?: FilterBarToggle[];
  /** Aktivní filtry jako štítky s křížkem. */
  chips: FilterBarChip[];
  onClearAll?: () => void;
  /** Řádek pod lištou, např. informace o aktualizaci na pozadí. */
  statusText?: string | null;
}

/**
 * Lišta nad seznamem: hledání, tlačítko filtrů s počtem a vodorovný pás
 * aktivních filtrů.
 *
 * Štítky jdou odebrat jednotlivě přímo tady, takže na zrušení jedné
 * podmínky není potřeba otevírat panel. Totéž používá seznam cest, katalog
 * i mapa, aby filtrování působilo všude stejně.
 */
export function FilterBar({
  search,
  activeCount,
  onOpenFilters,
  toggles,
  chips,
  onClearAll,
  statusText,
}: FilterBarProps) {
  const { colors } = useAppTheme();
  const styles = useThemedStyles(createStyles);
  const hasChips = chips.length > 0;
  const hasToggles = Boolean(toggles && toggles.length > 0);

  return (
    <View style={styles.container}>
      <View style={styles.topRow}>
        {search ? (
          <View style={styles.searchField}>
            <Icon name="search" size={18} color={colors.textMuted} />
            <TextInput
              style={styles.searchInput}
              placeholder={search.placeholder}
              placeholderTextColor={colors.textMuted}
              value={search.value}
              onChangeText={search.onChange}
              onSubmitEditing={search.onSubmit}
              returnKeyType="search"
            />
            {search.value ? (
              <TouchableOpacity
                onPress={() => search.onChange('')}
                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                activeOpacity={0.6}
                accessibilityRole="button"
                accessibilityLabel="Smazat hledaný text"
              >
                <Icon name="close" size={14} color={colors.textMuted} />
              </TouchableOpacity>
            ) : null}
          </View>
        ) : null}

        <TouchableOpacity
          style={[
            styles.filterButton,
            !search && styles.filterButtonWide,
            activeCount > 0 && styles.filterButtonActive,
          ]}
          onPress={onOpenFilters}
          activeOpacity={0.8}
          accessibilityRole="button"
          accessibilityLabel={
            activeCount > 0
              ? `Filtry, aktivních: ${activeCount}`
              : 'Filtry'
          }
        >
          <Icon
            name="filter"
            size={18}
            color={activeCount > 0 ? colors.textOnDark : colors.text}
          />
          {!search ? (
            <Text style={[styles.filterButtonLabel, activeCount > 0 && styles.filterButtonLabelActive]}>
              Filtry
            </Text>
          ) : null}
          {activeCount > 0 ? (
            <View style={styles.countBubble}>
              <Text style={styles.countBubbleText}>{activeCount}</Text>
            </View>
          ) : null}
        </TouchableOpacity>
      </View>

      {hasToggles ? (
        <View style={styles.toggleRow}>
          {toggles!.map((toggle) => (
            <TouchableOpacity
              key={toggle.key}
              style={[styles.toggle, toggle.active && styles.toggleActive]}
              onPress={toggle.onToggle}
              activeOpacity={0.8}
              accessibilityRole="switch"
              accessibilityState={{ checked: toggle.active }}
              accessibilityLabel={toggle.label}
            >
              {toggle.icon ? (
                <Icon
                  name={toggle.icon}
                  size={14}
                  color={toggle.active ? colors.textOnDark : colors.textMuted}
                />
              ) : null}
              <Text style={[styles.toggleText, toggle.active && styles.toggleTextActive]}>
                {toggle.label}
              </Text>
            </TouchableOpacity>
          ))}
        </View>
      ) : null}

      {hasChips ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.chipRow}
          keyboardShouldPersistTaps="handled"
        >
          {chips.map((chip) => (
            <Chip key={chip.key} label={chip.label} active onRemove={chip.onRemove} />
          ))}
          {onClearAll && chips.length > 1 ? (
            <TouchableOpacity
              style={styles.clearAll}
              onPress={onClearAll}
              activeOpacity={0.7}
              accessibilityRole="button"
            >
              <Text style={styles.clearAllText}>Zrušit vše</Text>
            </TouchableOpacity>
          ) : null}
        </ScrollView>
      ) : null}

      {statusText ? <Text style={styles.statusText}>{statusText}</Text> : null}
    </View>
  );
}

function createStyles(colors: AppColors) {
  return StyleSheet.create({
    container: {
      paddingTop: spacing.md,
      paddingBottom: spacing.md,
      gap: spacing.md,
      borderBottomWidth: 1,
      borderBottomColor: colors.border,
      backgroundColor: colors.background,
    },
    topRow: {
      flexDirection: 'row',
      gap: spacing.md,
      paddingHorizontal: spacing.lg,
    },
    searchField: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      backgroundColor: colors.surface,
      borderRadius: radius.control,
      borderWidth: 1,
      borderColor: colors.border,
      paddingHorizontal: spacing.md,
    },
    searchInput: {
      flex: 1,
      paddingVertical: spacing.md,
      fontSize: 15,
      color: colors.text,
    },
    filterButton: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      paddingHorizontal: spacing.lg,
      paddingVertical: spacing.md,
      borderRadius: radius.control,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surface,
    },
    filterButtonWide: {
      flex: 1,
      justifyContent: 'center',
    },
    filterButtonActive: {
      backgroundColor: colors.primary,
      borderColor: colors.primary,
    },
    filterButtonLabel: {
      ...typography.caption,
      fontWeight: '700',
      color: colors.text,
    },
    filterButtonLabelActive: {
      color: colors.textOnDark,
    },
    countBubble: {
      minWidth: 18,
      height: 18,
      borderRadius: radius.pill,
      backgroundColor: colors.surface,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: 5,
    },
    countBubbleText: {
      fontSize: 11,
      fontWeight: '800',
      color: colors.primary,
    },
    toggleRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'center',
      gap: spacing.sm,
      paddingHorizontal: spacing.lg,
    },
    toggle: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.xs,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.sm,
      borderRadius: radius.chip,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surface,
    },
    toggleActive: {
      backgroundColor: colors.primary,
      borderColor: colors.primary,
    },
    toggleText: {
      ...typography.caption,
      fontWeight: '700',
      color: colors.textMuted,
    },
    toggleTextActive: {
      color: colors.textOnDark,
    },
    chipRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      paddingHorizontal: spacing.lg,
    },
    clearAll: {
      paddingHorizontal: spacing.sm,
      paddingVertical: spacing.sm,
    },
    clearAllText: {
      ...typography.caption,
      fontWeight: '700',
      color: colors.primary,
    },
    statusText: {
      ...typography.caption,
      color: colors.primary,
      fontWeight: '600',
      paddingHorizontal: spacing.lg,
    },
  });
}
