import React, { useEffect, useState } from 'react';
import { StyleSheet, Switch, Text, TouchableOpacity, View } from 'react-native';
import { GradeSystem, ROUTE_TYPE_OPTIONS, RouteType } from '../types';
import { AppColors, useAppTheme, useThemedStyles } from '../theme';
import { radius, spacing, typography } from '../theme/tokens';
import { BottomSheet } from './BottomSheet';
import { SegmentedControl } from './Chip';
import { Icon } from './Icon';
import { formatRouteCountAccusative } from '../utils/plural';

const GRADE_SYSTEM_OPTIONS: GradeSystem[] = ['French', 'Česká', 'UIAA', 'V-scale'];

export interface CatalogUiFilters {
  queryText: string;
  type: RouteType | '';
  gradeSystem: GradeSystem | '';
  hasDescription: boolean;
  undownloadedOnly: boolean;
}

export const DEFAULT_CATALOG_FILTERS: CatalogUiFilters = {
  queryText: '',
  type: '',
  gradeSystem: '',
  hasDescription: false,
  undownloadedOnly: false,
};

interface CatalogFilterSheetProps {
  visible: boolean;
  filter: CatalogUiFilters;
  /**
   * Počet výsledků pro rozpracovaný stav. Katalog ho odhaduje z už
   * načtených cest, takže se nemusí čekat na server.
   */
  resultCount: number | null;
  onDraftChange: (filter: CatalogUiFilters) => void;
  onApply: (filter: CatalogUiFilters) => void;
  onClose: () => void;
}

/**
 * Filtry katalogu.
 *
 * Stejná stavba jako u vlastních cest: rozpracovaný stav, počet výsledků
 * na potvrzovacím tlačítku a reset. Typ cesty je mřížka s ikonami,
 * protože se vybírá nejčastěji.
 */
export function CatalogFilterSheet({
  visible,
  filter,
  resultCount,
  onDraftChange,
  onApply,
  onClose,
}: CatalogFilterSheetProps) {
  const { colors } = useAppTheme();
  const styles = useThemedStyles(createStyles);
  const [draft, setDraft] = useState(filter);

  useEffect(() => {
    if (visible) {
      setDraft(filter);
    }
  }, [filter, visible]);

  const update = <K extends keyof CatalogUiFilters>(key: K, value: CatalogUiFilters[K]) => {
    const next = { ...draft, [key]: value };
    setDraft(next);
    onDraftChange(next);
  };

  const handleReset = () => {
    // Hledání patří do lišty nad seznamem, reset filtrů ho nemaže.
    const next = { ...DEFAULT_CATALOG_FILTERS, queryText: draft.queryText };
    setDraft(next);
    onDraftChange(next);
  };

  const activeCount = countCatalogFilters(draft);
  const applyLabel =
    resultCount === null
      ? 'Zobrazit výsledky'
      : resultCount === 0
        ? 'Žádná cesta neodpovídá'
        : `Zobrazit ${formatRouteCountAccusative(resultCount)}`;

  return (
    <BottomSheet
      visible={visible}
      title="Filtry katalogu"
      subtitle={activeCount > 0 ? `${activeCount} aktivních podmínek` : 'Zatím bez omezení'}
      onClose={onClose}
      footer={
        <>
          <TouchableOpacity
            style={[styles.resetButton, activeCount === 0 && styles.resetButtonDisabled]}
            onPress={handleReset}
            disabled={activeCount === 0}
            activeOpacity={0.8}
          >
            <Text style={styles.resetButtonText}>Resetovat</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.applyButton, resultCount === 0 && styles.applyButtonEmpty]}
            onPress={() => onApply(draft)}
            activeOpacity={0.85}
          >
            <Text style={styles.applyButtonText}>{applyLabel}</Text>
          </TouchableOpacity>
        </>
      }
    >
      <View>
        <Text style={styles.groupLabel}>Typ cesty</Text>
        <View style={styles.typeGrid}>
          <TouchableOpacity
            style={[styles.typeCard, draft.type === '' && styles.typeCardActive]}
            onPress={() => update('type', '')}
            activeOpacity={0.8}
          >
            <Icon
              name="catalog"
              size={22}
              color={draft.type === '' ? colors.textOnDark : colors.primary}
            />
            <Text style={[styles.typeCardLabel, draft.type === '' && styles.typeCardLabelActive]}>
              Vše
            </Text>
          </TouchableOpacity>
          {ROUTE_TYPE_OPTIONS.map((option) => {
            const active = draft.type === option.value;
            return (
              <TouchableOpacity
                key={option.value}
                style={[styles.typeCard, active && styles.typeCardActive]}
                onPress={() => update('type', option.value)}
                activeOpacity={0.8}
              >
                <Icon
                  name={option.icon}
                  size={22}
                  color={active ? colors.textOnDark : colors.primary}
                />
                <Text style={[styles.typeCardLabel, active && styles.typeCardLabelActive]}>
                  {option.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
      </View>

      <View style={styles.divider} />

      <View>
        <Text style={styles.groupLabel}>Systém obtížnosti</Text>
        <SegmentedControl
          options={[
            { value: '', label: 'Vše' },
            ...GRADE_SYSTEM_OPTIONS.map((system) => ({ value: system, label: system })),
          ]}
          value={draft.gradeSystem}
          onChange={(value) => update('gradeSystem', value as GradeSystem | '')}
        />
      </View>

      <View style={styles.divider} />

      <View style={styles.switchGroup}>
        <View style={styles.switchRow}>
          <View style={styles.switchCopy}>
            <Text style={styles.switchLabel}>Jen cesty s popisem</Text>
            <Text style={styles.switchHint}>Skryje záznamy bez textového popisu linky.</Text>
          </View>
          <Switch
            value={draft.hasDescription}
            onValueChange={(value) => update('hasDescription', value)}
            trackColor={{ false: colors.border, true: colors.primary }}
            thumbColor={colors.surface}
          />
        </View>
        <View style={styles.switchRow}>
          <View style={styles.switchCopy}>
            <Text style={styles.switchLabel}>Jen nové pro mě</Text>
            <Text style={styles.switchHint}>Skryje cesty, které už máte stažené.</Text>
          </View>
          <Switch
            value={draft.undownloadedOnly}
            onValueChange={(value) => update('undownloadedOnly', value)}
            trackColor={{ false: colors.border, true: colors.primary }}
            thumbColor={colors.surface}
          />
        </View>
      </View>
    </BottomSheet>
  );
}

/** Počet aktivních podmínek. Hledaný text se nepočítá, ten je v liště. */
export function countCatalogFilters(filter: CatalogUiFilters): number {
  return [
    filter.type ? 1 : 0,
    filter.gradeSystem ? 1 : 0,
    filter.hasDescription ? 1 : 0,
    filter.undownloadedOnly ? 1 : 0,
  ].reduce((sum, value) => sum + value, 0);
}

function createStyles(colors: AppColors) {
  return StyleSheet.create({
    groupLabel: {
      ...typography.overline,
      color: colors.textMuted,
      textTransform: 'uppercase',
      marginBottom: spacing.md,
    },
    divider: {
      height: 1,
      backgroundColor: colors.border,
    },
    typeGrid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: spacing.sm,
    },
    typeCard: {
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
    typeCardActive: {
      backgroundColor: colors.primary,
      borderColor: colors.primary,
    },
    typeCardLabel: {
      ...typography.caption,
      fontWeight: '700',
      color: colors.text,
    },
    typeCardLabelActive: {
      color: colors.textOnDark,
    },
    switchGroup: {
      gap: spacing.lg,
    },
    switchRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
    },
    switchCopy: {
      flex: 1,
    },
    switchLabel: {
      ...typography.rowTitle,
      color: colors.text,
    },
    switchHint: {
      ...typography.caption,
      color: colors.textMuted,
      marginTop: 2,
      lineHeight: 18,
    },
    resetButton: {
      paddingHorizontal: spacing.lg,
      paddingVertical: spacing.md + 2,
      borderRadius: radius.control,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surfaceMuted,
      alignItems: 'center',
      justifyContent: 'center',
    },
    resetButtonDisabled: {
      opacity: 0.45,
    },
    resetButtonText: {
      ...typography.body,
      fontWeight: '700',
      color: colors.text,
    },
    applyButton: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      paddingVertical: spacing.md + 2,
      borderRadius: radius.control,
      backgroundColor: colors.primary,
    },
    applyButtonEmpty: {
      backgroundColor: colors.textMuted,
    },
    applyButtonText: {
      ...typography.body,
      fontWeight: '700',
      color: colors.textOnDark,
    },
  });
}
