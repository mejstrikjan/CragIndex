import React, { useEffect, useMemo, useState } from 'react';
import { Platform, StyleSheet, Switch, Text, TouchableOpacity, View } from 'react-native';
import DateTimePicker, {
  DateTimePickerAndroid,
  type DateTimePickerEvent,
} from '@react-native-community/datetimepicker';
import {
  DEFAULT_GRADE_SYSTEM_BY_TYPE,
  DateAddedPreset,
  FilterState,
  ROUTE_STATUS_OPTIONS,
  ROUTE_TYPE_OPTIONS,
  SortField,
  SortState,
  getGradesForSystem,
} from '../types';
import { resolveAreaIds, resolveSectorIds } from '../utils/routeFilters';
import { AppColors, useAppTheme, useThemedStyles } from '../theme';
import { radius, spacing, typography } from '../theme/tokens';
import { BottomSheet } from './BottomSheet';
import { Chip, ChipRow, SegmentedControl } from './Chip';
import { Icon } from './Icon';
import { RangeSlider } from './RangeSlider';
import { StarRating } from './StarRating';
import {
  ASCENT_FILTER_OPTIONS,
  DATE_ADDED_PRESETS,
  DEFAULT_ROUTE_FILTER,
  DEFAULT_ROUTE_SORT,
  GRADE_SYSTEMS,
  ROUTE_SORT_OPTIONS,
  countActiveRouteFilters,
  getTodayFilterDate,
  resolveAscentFilter,
  toggleRouteStatus,
  toggleRouteType,
} from '../utils/routeFilters';
import { formatStoredDate, parseStoredDate, toStoredDate } from '../utils/date';
import { formatRouteCountAccusative } from '../utils/plural';

interface RouteFilterSheetProps {
  visible: boolean;
  /** Potvrzený stav. Panel si z něj při otevření udělá kopii. */
  filter: FilterState;
  sort: SortState;
  /**
   * Počet výsledků pro rozpracovaný stav. Rodič ho dopočítá dotazem nad
   * databází, aby šlo tlačítko popsat konkrétním číslem.
   */
  resultCount: number | null;
  /**
   * Oblasti, které jde vybrat. Stejně jako u sektorů je načítá rodič.
   * Při běžící session je oblast předvybraná jako kontext.
   */
  areaOptions: Array<{ id: string; name: string }>;
  /**
   * Sektory, které jde vybrat. Rodič je načítá z databáze, panel je jen
   * zobrazuje. Prázdný seznam sekci schová.
   */
  sectorOptions: Array<{ id: string; name: string; parentName: string | null }>;
  /** Hlásí rozpracovaný stav nahoru, aby mohl rodič spočítat `resultCount`. */
  onDraftChange: (filter: FilterState, sort: SortState) => void;
  onApply: (filter: FilterState, sort: SortState) => void;
  onClose: () => void;
}

/**
 * Panel filtrů a řazení.
 *
 * Úpravy se drží v rozpracovaném stavu a potvrzují tlačítkem, které průběžně
 * ukazuje počet výsledků — nejdřív se tedy vidí dopad, pak se teprve zavře.
 * Obtížnost se nastavuje posuvníkem rozsahu místo dvou tlačítek otevírajících
 * dlouhý seznam stupňů.
 */
export function RouteFilterSheet({
  visible,
  filter,
  sort,
  resultCount,
  areaOptions,
  sectorOptions,
  onDraftChange,
  onApply,
  onClose,
}: RouteFilterSheetProps) {
  const { colors } = useAppTheme();
  const styles = useThemedStyles(createStyles);
  const [draftFilter, setDraftFilter] = useState(filter);
  const [draftSort, setDraftSort] = useState(sort);
  // Na iOS se picker vykresluje inline, na Androidu přes dialog.
  const [iosDatePicker, setIosDatePicker] = useState<'from' | 'to' | null>(null);

  // Při každém otevření se vychází z aktuálně potvrzeného stavu, aby
  // zavření bez potvrzení nezanechalo rozpracované změny.
  useEffect(() => {
    if (visible) {
      setDraftFilter(filter);
      setDraftSort(sort);
    }
  }, [filter, sort, visible]);

  const updateFilter = (next: FilterState) => {
    setDraftFilter(next);
    onDraftChange(next, draftSort);
  };

  const updateSort = (next: SortState) => {
    setDraftSort(next);
    onDraftChange(draftFilter, next);
  };

  const grades = useMemo(() => getGradesForSystem(draftFilter.gradeSystem), [draftFilter.gradeSystem]);
  const lastGradeIndex = Math.max(grades.length - 1, 0);

  // Prázdná hranice znamená „bez omezení“, což je na stupnici její okraj.
  const gradeMinIndex = draftFilter.gradeMin ? Math.max(grades.indexOf(draftFilter.gradeMin), 0) : 0;
  const gradeMaxIndex = draftFilter.gradeMax
    ? Math.max(grades.indexOf(draftFilter.gradeMax), 0)
    : lastGradeIndex;

  const handleGradeChange = (minIndex: number, maxIndex: number) => {
    updateFilter({
      ...draftFilter,
      // Celý rozsah se ukládá jako prázdno, aby filtr nezůstal „aktivní“
      // jen proto, že se posuvníkem hýbalo tam a zpět.
      gradeMin: minIndex === 0 ? '' : grades[minIndex],
      gradeMax: maxIndex === lastGradeIndex ? '' : grades[maxIndex],
    });
  };

  const handleSortPress = (field: SortField) => {
    if (draftSort.field === field) {
      updateSort({ field, direction: draftSort.direction === 'asc' ? 'desc' : 'asc' });
      return;
    }

    // U hodnocení a datumů se čeká „nejvyšší / nejnovější první“, u názvu a
    // obtížnosti naopak vzestupně.
    updateSort({ field, direction: field === 'name' || field === 'grade' ? 'asc' : 'desc' });
  };

  const handleDatePresetChange = (preset: DateAddedPreset) => {
    setIosDatePicker(null);
    updateFilter({
      ...draftFilter,
      dateAddedPreset: preset,
      // Předvolby se počítají ke dnešku, vlastní hranice tedy nejsou potřeba.
      dateAddedFrom: preset === 'custom' ? draftFilter.dateAddedFrom : '',
      dateAddedTo: preset === 'custom' ? draftFilter.dateAddedTo : '',
    });
  };

  const setCustomBound = (bound: 'from' | 'to', value: string) => {
    const next =
      bound === 'from'
        ? { ...draftFilter, dateAddedFrom: value }
        : { ...draftFilter, dateAddedTo: value };

    // Obrácený rozsah nic nevrátí, takže se druhá hranice dorovná.
    if (next.dateAddedFrom && next.dateAddedTo && next.dateAddedFrom > next.dateAddedTo) {
      if (bound === 'from') {
        next.dateAddedTo = value;
      } else {
        next.dateAddedFrom = value;
      }
    }

    updateFilter(next);
  };

  const openDatePicker = (bound: 'from' | 'to') => {
    const currentValue =
      bound === 'from'
        ? draftFilter.dateAddedFrom || getTodayFilterDate()
        : draftFilter.dateAddedTo || getTodayFilterDate();

    if (Platform.OS === 'android') {
      DateTimePickerAndroid.open({
        value: parseStoredDate(currentValue),
        mode: 'date',
        is24Hour: true,
        onChange: (event: DateTimePickerEvent, picked?: Date) => {
          if (event.type === 'set' && picked) {
            setCustomBound(bound, toStoredDate(picked));
          }
        },
      });
      return;
    }

    setIosDatePicker((current) => (current === bound ? null : bound));
  };

  const handleIosDateChange = (event: DateTimePickerEvent, picked?: Date) => {
    if (event.type === 'dismissed') {
      setIosDatePicker(null);
      return;
    }
    if (picked && iosDatePicker) {
      setCustomBound(iosDatePicker, toStoredDate(picked));
    }
  };

  const handleReset = () => {
    setIosDatePicker(null);
    setDraftFilter(DEFAULT_ROUTE_FILTER);
    setDraftSort(DEFAULT_ROUTE_SORT);
    onDraftChange(DEFAULT_ROUTE_FILTER, DEFAULT_ROUTE_SORT);
  };

  const activeCount = countActiveRouteFilters(draftFilter);
  const applyLabel =
    resultCount === null
      ? 'Zobrazit výsledky'
      : resultCount === 0
        ? 'Žádná cesta neodpovídá'
        : `Zobrazit ${formatRouteCountAccusative(resultCount)}`;

  return (
    <BottomSheet
      visible={visible}
      title="Filtry"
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
            onPress={() => onApply(draftFilter, draftSort)}
            activeOpacity={0.85}
          >
            <Text style={styles.applyButtonText}>{applyLabel}</Text>
          </TouchableOpacity>
        </>
      }
    >
      <View>
        <Text style={styles.groupLabel}>Řazení</Text>
        <ChipRow>
          {ROUTE_SORT_OPTIONS.map((option) => {
            const active = draftSort.field === option.field;
            return (
              <Chip
                key={option.field}
                label={option.label}
                active={active}
                icon={active ? 'chevron' : undefined}
                iconStyle={draftSort.direction === 'asc' ? styles.sortArrowUp : styles.sortArrowDown}
                onPress={() => handleSortPress(option.field)}
              />
            );
          })}
        </ChipRow>
        <Text style={styles.groupHint}>
          Opakovaným klepnutím na aktivní řazení přepnete směr.
        </Text>
      </View>

      {areaOptions.length > 1 ? (
        <>
          <View style={styles.divider} />

          <View>
            <Text style={styles.groupLabel}>Oblast</Text>
            <ChipRow>
              {areaOptions.map((option) => {
                const selected = resolveAreaIds(draftFilter).includes(option.id);
                return (
                  <Chip
                    key={option.id}
                    label={option.name}
                    active={selected}
                    onPress={() =>
                      updateFilter({
                        ...draftFilter,
                        areaIds: selected
                          ? resolveAreaIds(draftFilter).filter((item) => item !== option.id)
                          : [...resolveAreaIds(draftFilter), option.id],
                      })
                    }
                  />
                );
              })}
            </ChipRow>
            <Text style={styles.groupHint}>
              Při běžící session je tady předvybraná oblast, ve které lezete.
            </Text>
          </View>
        </>
      ) : null}

      {sectorOptions.length > 0 ? (
        <>
          <View style={styles.divider} />

          <View>
            <Text style={styles.groupLabel}>Sektor</Text>
            <ChipRow>
              {sectorOptions.map((option) => {
                const selected = resolveSectorIds(draftFilter).includes(option.id);
                return (
                  <Chip
                    key={option.id}
                    label={option.parentName ? `${option.name} · ${option.parentName}` : option.name}
                    active={selected}
                    onPress={() =>
                      updateFilter({
                        ...draftFilter,
                        sectorIds: selected
                          ? resolveSectorIds(draftFilter).filter((item) => item !== option.id)
                          : [...resolveSectorIds(draftFilter), option.id],
                      })
                    }
                  />
                );
              })}
            </ChipRow>
            <Text style={styles.groupHint}>
              Bez výběru se zobrazují cesty ze všech sektorů.
            </Text>
          </View>
        </>
      ) : null}

      <View style={styles.divider} />

      <View>
        <Text style={styles.groupLabel}>Typ cesty</Text>
        <View style={styles.typeGrid}>
          {ROUTE_TYPE_OPTIONS.map((option) => {
            const active = draftFilter.types.includes(option.value);
            return (
              <TouchableOpacity
                key={option.value}
                style={[styles.typeCard, active && styles.typeCardActive]}
                onPress={() =>
                  updateFilter(toggleRouteType(draftFilter, option.value, DEFAULT_GRADE_SYSTEM_BY_TYPE))
                }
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
        <Text style={styles.groupLabel}>Obtížnost</Text>
        <SegmentedControl
          options={GRADE_SYSTEMS.map((system) => ({ value: system, label: system }))}
          value={draftFilter.gradeSystem}
          onChange={(system) =>
            updateFilter({ ...draftFilter, gradeSystem: system, gradeMin: '', gradeMax: '' })
          }
        />
        <View style={styles.sliderWrap}>
          <RangeSlider
            steps={grades}
            minIndex={gradeMinIndex}
            maxIndex={gradeMaxIndex}
            onChange={handleGradeChange}
            fullRangeLabel="Všechny obtížnosti"
            label="Obtížnost"
          />
        </View>
      </View>

      <View style={styles.divider} />

      <View>
        <Text style={styles.groupLabel}>Minimální hodnocení</Text>
        <View style={styles.ratingRow}>
          <StarRating
            rating={draftFilter.minRating}
            onRate={(value) =>
              updateFilter({
                ...draftFilter,
                minRating: value === draftFilter.minRating ? 0 : value,
              })
            }
            size={28}
            label="Minimální hodnocení"
          />
          <Text style={styles.ratingHint}>
            {draftFilter.minRating > 0 ? `${draftFilter.minRating} a výš` : 'Bez omezení'}
          </Text>
        </View>
      </View>

      <View style={styles.divider} />

      <View>
        <Text style={styles.groupLabel}>Datum přidání</Text>
        <ChipRow>
          {DATE_ADDED_PRESETS.map((option) => (
            <Chip
              key={option.value}
              label={option.label}
              active={draftFilter.dateAddedPreset === option.value}
              onPress={() => handleDatePresetChange(option.value)}
            />
          ))}
        </ChipRow>

        {draftFilter.dateAddedPreset === 'custom' ? (
          <View style={styles.dateRange}>
            <View style={styles.dateRow}>
              <TouchableOpacity
                style={[styles.dateButton, iosDatePicker === 'from' && styles.dateButtonActive]}
                onPress={() => openDatePicker('from')}
                activeOpacity={0.8}
              >
                <Text style={styles.dateButtonLabel}>Od</Text>
                <Text style={styles.dateButtonValue}>
                  {draftFilter.dateAddedFrom
                    ? formatStoredDate(draftFilter.dateAddedFrom)
                    : 'Neomezeno'}
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.dateButton, iosDatePicker === 'to' && styles.dateButtonActive]}
                onPress={() => openDatePicker('to')}
                activeOpacity={0.8}
              >
                <Text style={styles.dateButtonLabel}>Do</Text>
                <Text style={styles.dateButtonValue}>
                  {draftFilter.dateAddedTo ? formatStoredDate(draftFilter.dateAddedTo) : 'Neomezeno'}
                </Text>
              </TouchableOpacity>
            </View>

            {draftFilter.dateAddedFrom || draftFilter.dateAddedTo ? (
              <TouchableOpacity
                onPress={() => updateFilter({ ...draftFilter, dateAddedFrom: '', dateAddedTo: '' })}
                activeOpacity={0.7}
              >
                <Text style={styles.clearRange}>Vymazat rozsah</Text>
              </TouchableOpacity>
            ) : null}

            {Platform.OS === 'ios' && iosDatePicker ? (
              <DateTimePicker
                value={parseStoredDate(
                  (iosDatePicker === 'from' ? draftFilter.dateAddedFrom : draftFilter.dateAddedTo) ||
                    getTodayFilterDate()
                )}
                mode="date"
                display="spinner"
                onChange={handleIosDateChange}
              />
            ) : null}
          </View>
        ) : null}
      </View>

      <View style={styles.divider} />

      <View>
        <Text style={styles.groupLabel}>Osobní stav</Text>
        <ChipRow>
          {ROUTE_STATUS_OPTIONS.filter(
            (
              option
            ): option is (typeof ROUTE_STATUS_OPTIONS)[number] & {
              value: 'wishlist' | 'project' | 'sent' | 'retired';
            } => Boolean(option.value)
          ).map((option) => (
            <Chip
              key={option.value}
              label={option.label}
              active={draftFilter.statuses.includes(option.value)}
              onPress={() => updateFilter(toggleRouteStatus(draftFilter, option.value))}
            />
          ))}
        </ChipRow>
      </View>

      <View style={styles.divider} />

      <View>
        <Text style={styles.groupLabel}>Vylezené</Text>
        <SegmentedControl
          options={ASCENT_FILTER_OPTIONS}
          value={resolveAscentFilter(draftFilter)}
          onChange={(value) => updateFilter({ ...draftFilter, ascentState: value })}
        />
        <Text style={styles.groupHint}>
          „Nevylezené“ schová cesty, na kterých už máte zapsaný výstup.
        </Text>
      </View>

      <View style={styles.divider} />

      <View style={styles.switchRow}>
        <View style={styles.switchCopy}>
          <Text style={styles.switchLabel}>Jen oblíbené</Text>
          <Text style={styles.switchHint}>Zobrazí cesty označené hvězdou.</Text>
        </View>
        <Switch
          value={draftFilter.favoritesOnly}
          onValueChange={(value) => updateFilter({ ...draftFilter, favoritesOnly: value })}
          trackColor={{ false: colors.border, true: colors.primary }}
          thumbColor={colors.surface}
        />
      </View>
    </BottomSheet>
  );
}

function createStyles(colors: AppColors) {
  return StyleSheet.create({
    groupLabel: {
      ...typography.overline,
      color: colors.textMuted,
      textTransform: 'uppercase',
      marginBottom: spacing.md,
    },
    groupHint: {
      ...typography.caption,
      color: colors.textMuted,
      marginTop: spacing.sm,
    },
    divider: {
      height: 1,
      backgroundColor: colors.border,
    },
    sortArrowUp: {
      transform: [{ rotate: '-90deg' }],
    },
    sortArrowDown: {
      transform: [{ rotate: '90deg' }],
    },
    typeGrid: {
      flexDirection: 'row',
      gap: spacing.sm,
    },
    typeCard: {
      flex: 1,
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
    sliderWrap: {
      marginTop: spacing.lg,
    },
    ratingRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.md,
    },
    ratingHint: {
      ...typography.caption,
      color: colors.textMuted,
    },
    dateRange: {
      marginTop: spacing.md,
      gap: spacing.sm,
    },
    dateRow: {
      flexDirection: 'row',
      gap: spacing.md,
    },
    dateButton: {
      flex: 1,
      paddingVertical: spacing.md,
      paddingHorizontal: spacing.md,
      borderRadius: radius.control,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surfaceMuted,
    },
    dateButtonActive: {
      borderColor: colors.primary,
    },
    dateButtonLabel: {
      ...typography.overline,
      fontSize: 11,
      color: colors.textMuted,
      textTransform: 'uppercase',
    },
    dateButtonValue: {
      ...typography.rowTitle,
      color: colors.text,
      marginTop: 2,
    },
    clearRange: {
      ...typography.caption,
      fontWeight: '700',
      color: colors.primary,
      alignSelf: 'flex-start',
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
