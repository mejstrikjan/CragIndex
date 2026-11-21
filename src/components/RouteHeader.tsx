import React from 'react';
import { Image, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { AppColors, useAppTheme, useThemedStyles } from '../theme';
import { radius, spacing, typography } from '../theme/tokens';
import { Icon, IconName } from './Icon';
import { StarRating } from './StarRating';

interface RouteHeaderProps {
  /** Úvodní fotka. U vlastní cesty lokální soubor, u veřejné adresa z katalogu. */
  photoUri?: string | null;
  name: string;
  grade?: string | null;
  gradeSystem?: string | null;
  typeLabel?: string | null;
  typeIcon?: IconName;
  /** Hodnocení 0–5. `null` ho skryje. */
  rating?: number | null;
  /** Breadcrumb oblast > skála > sektor. */
  locationLabel?: string | null;
  /** Když je vyplněné, je místo odkaz na cesty v té lokalitě. */
  onPressLocation?: () => void;
}

/**
 * Hlavička cesty, společná pro vlastní i veřejnou cestu.
 *
 * Vznikla ze zpětné vazby: „otvíraly se mi dva pohledy na tu cestu a viděla
 * jsem je jen v jednom z nich". Obrazovky zůstaly dvě, protože dělají jiné
 * věci - u vlastní cesty se zapisují výstupy, u veřejné se hodnotí a
 * komentuje - ale ta část, která popisuje cestu samotnou, má vypadat stejně.
 *
 * Katalogová obrazovka dřív název cesty vůbec neukazovala; měla jen lokaci
 * a typ. Tady ho má, protože jméno cesty je to první, co lezec hledá.
 */
export function RouteHeader({
  photoUri,
  name,
  grade,
  gradeSystem,
  typeLabel,
  typeIcon,
  rating,
  locationLabel,
  onPressLocation,
}: RouteHeaderProps) {
  const { colors } = useAppTheme();
  const styles = useThemedStyles(createStyles);

  const gradeText = grade?.trim() || '?';
  const gradeSuffix = gradeSystem?.trim() ? ` (${gradeSystem.trim()})` : '';

  const location = locationLabel?.trim() ? (
    <View style={styles.locationRow}>
      <Icon name="pin" size={14} color={colors.primary} />
      <Text style={styles.location} numberOfLines={2}>
        {locationLabel}
      </Text>
      {onPressLocation ? <Icon name="chevron" size={13} color={colors.textMuted} /> : null}
    </View>
  ) : null;

  return (
    <View style={styles.wrap}>
      {photoUri ? <Image source={{ uri: photoUri }} style={styles.photo} /> : null}

      <View style={styles.titleRow}>
        <Text style={styles.name} numberOfLines={3}>
          {name}
        </Text>
        <View style={styles.gradeBadge}>
          <Text style={styles.gradeText}>
            {gradeText}
            {gradeSuffix}
          </Text>
        </View>
      </View>

      {typeLabel || rating !== null && rating !== undefined ? (
        <View style={styles.metaRow}>
          {typeLabel ? (
            <View style={styles.typeRow}>
              {typeIcon ? <Icon name={typeIcon} size={16} color={colors.textMuted} /> : null}
              <Text style={styles.typeLabel}>{typeLabel}</Text>
            </View>
          ) : (
            <View />
          )}
          {rating !== null && rating !== undefined ? (
            <StarRating rating={rating} size={20} readonly label="Kvalita cesty" />
          ) : null}
        </View>
      ) : null}

      {location
        ? onPressLocation
          ? (
            <TouchableOpacity
              onPress={onPressLocation}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel={`Zobrazit cesty: ${locationLabel}`}
            >
              {location}
            </TouchableOpacity>
          )
          : location
        : null}
    </View>
  );
}

function createStyles(colors: AppColors) {
  return StyleSheet.create({
    wrap: {
      gap: spacing.md,
    },
    photo: {
      width: '100%',
      height: 200,
      borderRadius: radius.card,
      backgroundColor: colors.surfaceMuted,
    },
    titleRow: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      justifyContent: 'space-between',
      gap: spacing.md,
    },
    name: {
      ...typography.screenTitle,
      color: colors.text,
      flex: 1,
    },
    gradeBadge: {
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.xs,
      borderRadius: radius.pill,
      backgroundColor: colors.primarySoft,
      borderWidth: 1,
      borderColor: colors.primary,
    },
    gradeText: {
      ...typography.caption,
      fontWeight: '800',
      color: colors.primaryDark,
    },
    metaRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.md,
    },
    typeRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
    },
    typeLabel: {
      ...typography.caption,
      color: colors.textMuted,
    },
    locationRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
    },
    location: {
      ...typography.caption,
      color: colors.text,
      flex: 1,
    },
  });
}
