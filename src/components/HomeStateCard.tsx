import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { ClimbingRoute } from '../types';
import { AppColors, useAppTheme, useThemedStyles } from '../theme';
import { radius, spacing, typography } from '../theme/tokens';
import { Icon } from './Icon';
import { formatRunningTime, formatSectorProgress, type HomeState } from '../services/homeStateService';
import { formatStoredDate } from '../utils/date';
import { describeRouteType } from '../utils/routeType';

interface HomeStateCardProps {
  state: HomeState;
  /**
   * Je seznam cest omezený na oblast session? `null` = session oblast nemá,
   * takže není co přepínat.
   */
  contextActive: boolean | null;
  /** Zapne nebo zruší omezení seznamu na oblast session. */
  onToggleContext: () => void;
  /** Otevře detail cesty. */
  onOpenRoute: (routeId: string) => void;
  /** Zapsání výstupu u konkrétní cesty. */
  onAddAscent: (routeId: string) => void;
  /** Odskok do deníku - spustit, ukončit nebo upravit session. */
  onOpenLogbook: () => void;
}

/**
 * Stavový blok nad seznamem cest (krok 3 kontextového UI).
 *
 * Běží session → oblast, jak dlouho se leze, rozlezené sektory a nevylezené
 * cesty tady. Neběží → wishlist a poslední session. Je to vždycky jen jedna
 * karta: obrazovka má zůstat seznamem cest, tohle je kontext nad ním, ne
 * druhá domovská obrazovka.
 *
 * Přepínač omezení seznamu na oblast session je součástí téhle karty, ne
 * vlastní pás nad lištou - jinak by nad seznamem stály dva prvky, které
 * říkají skoro totéž.
 */
export function HomeStateCard({
  state,
  contextActive,
  onToggleContext,
  onOpenRoute,
  onAddAscent,
  onOpenLogbook,
}: HomeStateCardProps) {
  const { colors } = useAppTheme();
  const styles = useThemedStyles(createStyles);

  if (state.kind === 'session') {
    const title = state.areaName ?? state.session.name;
    return (
      <View style={[styles.card, styles.cardActive]}>
        <TouchableOpacity
          style={styles.header}
          onPress={onOpenLogbook}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityLabel={`Session ${state.session.name}, otevřít deník`}
        >
          <View style={styles.liveDot} />
          <View style={styles.headerCopy}>
            <Text style={styles.title} numberOfLines={1}>
              {title}
            </Text>
            <Text style={styles.meta} numberOfLines={1}>
              {`Session běží ${formatRunningTime(state.runningMinutes)} · ${state.session.ascentCount} ${pluralizeAscents(
                state.session.ascentCount
              )}`}
            </Text>
          </View>
          <Icon name="chevron" size={16} color={colors.textMuted} />
        </TouchableOpacity>

        <Text style={styles.sectionLabel}>Rozlezené sektory</Text>
        <Text style={styles.sectionValue}>{formatSectorProgress(state.sectors)}</Text>

        {state.areaId && contextActive !== null ? (
          <TouchableOpacity
            style={styles.contextRow}
            onPress={onToggleContext}
            activeOpacity={0.7}
            accessibilityRole="switch"
            accessibilityState={{ checked: contextActive }}
            accessibilityLabel="Omezit seznam cest na oblast session"
          >
            <Icon
              name={contextActive ? 'check' : 'filter'}
              size={14}
              color={contextActive ? colors.primary : colors.textMuted}
            />
            <Text style={[styles.contextText, contextActive && styles.contextTextActive]}>
              {contextActive
                ? 'Seznam je omezený na tuhle oblast · zrušit'
                : 'Omezit seznam na tuhle oblast'}
            </Text>
          </TouchableOpacity>
        ) : null}

        {state.areaId ? (
          <>
            <Text style={styles.sectionLabel}>
              {state.unclimbedCount > 0
                ? `Nevylezené tady (${state.unclimbedCount})`
                : 'Nevylezené tady'}
            </Text>
            {state.unclimbedRoutes.length === 0 ? (
              <Text style={styles.sectionValue}>
                {state.unclimbedCount === 0
                  ? 'V téhle oblasti máte vylezeno všechno.'
                  : 'Žádná cesta k zobrazení.'}
              </Text>
            ) : (
              state.unclimbedRoutes.map((route) => (
                <RouteRow
                  key={route.id}
                  route={route}
                  styles={styles}
                  colors={colors}
                  onPress={() => onOpenRoute(route.id)}
                  onAddAscent={() => onAddAscent(route.id)}
                />
              ))
            )}
          </>
        ) : (
          <Text style={styles.hint}>
            Session nemá oblast, takže tady nevíme, co je po ruce. Doplnit ji jde v deníku.
          </Text>
        )}
      </View>
    );
  }

  return (
    <View style={styles.card}>
      <TouchableOpacity
        style={styles.header}
        onPress={onOpenLogbook}
        activeOpacity={0.7}
        accessibilityRole="button"
        accessibilityLabel="Spustit session v deníku"
      >
        <Icon name="history" size={18} color={colors.primary} />
        <View style={styles.headerCopy}>
          <Text style={styles.title} numberOfLines={1}>
            {state.todayAscentCount > 0
              ? `Dnes ${state.todayAscentCount} ${pluralizeAscents(state.todayAscentCount)}`
              : 'Dnes nic zapsaného'}
          </Text>
          <Text style={styles.meta} numberOfLines={1}>
            {state.lastSession
              ? `Naposledy ${formatStoredDate(state.lastSession.date)} · ${state.lastSession.ascentCount} ${pluralizeAscents(
                  state.lastSession.ascentCount
                )}`
              : 'Žádná dokončená session'}
          </Text>
        </View>
        <Text style={styles.action}>Spustit</Text>
      </TouchableOpacity>

      <Text style={styles.sectionLabel}>
        {state.wishlistCount > 0 ? `Wishlist (${state.wishlistCount})` : 'Wishlist'}
      </Text>
      {state.wishlistRoutes.length === 0 ? (
        <Text style={styles.sectionValue}>
          Označte cestu hvězdičkou a objeví se tady, dokud ji nevylezete.
        </Text>
      ) : (
        state.wishlistRoutes.map((route) => (
          <RouteRow
            key={route.id}
            route={route}
            styles={styles}
            colors={colors}
            onPress={() => onOpenRoute(route.id)}
            onAddAscent={() => onAddAscent(route.id)}
          />
        ))
      )}
    </View>
  );
}

function RouteRow({
  route,
  styles,
  colors,
  onPress,
  onAddAscent,
}: {
  route: ClimbingRoute;
  styles: ReturnType<typeof createStyles>;
  colors: AppColors;
  onPress: () => void;
  onAddAscent: () => void;
}) {
  return (
    <View style={styles.routeRow}>
      <TouchableOpacity
        style={styles.routeCopy}
        onPress={onPress}
        activeOpacity={0.7}
        accessibilityRole="button"
        accessibilityLabel={`${route.name}, ${route.grade || 'bez obtížnosti'}`}
      >
        <Text style={styles.routeName} numberOfLines={1}>
          {route.name}
        </Text>
        <Text style={styles.routeMeta} numberOfLines={1}>
          {[route.grade || 'bez obtížnosti', describeRouteType(route.type)]
            .filter(Boolean)
            .join(' · ')}
        </Text>
      </TouchableOpacity>
      <TouchableOpacity
        style={styles.routeAction}
        onPress={onAddAscent}
        activeOpacity={0.7}
        accessibilityRole="button"
        accessibilityLabel={`Zapsat výstup u ${route.name}`}
      >
        <Icon name="plus" size={16} color={colors.primary} />
      </TouchableOpacity>
    </View>
  );
}

function pluralizeAscents(count: number): string {
  if (count === 1) {
    return 'výstup';
  }
  if (count >= 2 && count <= 4) {
    return 'výstupy';
  }
  return 'výstupů';
}

function createStyles(colors: AppColors) {
  return StyleSheet.create({
    card: {
      marginHorizontal: spacing.lg,
      marginTop: spacing.sm,
      padding: spacing.md,
      borderRadius: radius.card,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surface,
      gap: spacing.xs,
    },
    cardActive: {
      borderColor: colors.primary,
    },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
    },
    headerCopy: {
      flex: 1,
    },
    liveDot: {
      width: 10,
      height: 10,
      borderRadius: 5,
      backgroundColor: colors.success,
    },
    title: {
      ...typography.rowTitle,
      color: colors.text,
    },
    meta: {
      fontSize: 11,
      color: colors.textMuted,
      marginTop: 1,
    },
    action: {
      ...typography.caption,
      fontWeight: '800',
      color: colors.primary,
    },
    sectionLabel: {
      ...typography.overline,
      color: colors.textMuted,
      textTransform: 'uppercase',
      marginTop: spacing.sm,
    },
    sectionValue: {
      ...typography.caption,
      color: colors.text,
      lineHeight: 18,
    },
    hint: {
      ...typography.caption,
      color: colors.textMuted,
      lineHeight: 18,
      marginTop: spacing.sm,
    },
    routeRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      paddingVertical: spacing.xs,
    },
    routeCopy: {
      flex: 1,
    },
    routeName: {
      ...typography.caption,
      fontWeight: '700',
      color: colors.text,
    },
    routeMeta: {
      fontSize: 11,
      color: colors.textMuted,
      marginTop: 1,
    },
    contextRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      marginTop: spacing.sm,
      paddingVertical: spacing.xs,
    },
    contextText: {
      ...typography.caption,
      color: colors.textMuted,
      flex: 1,
    },
    contextTextActive: {
      color: colors.primary,
      fontWeight: '700',
    },
    routeAction: {
      width: 32,
      height: 32,
      borderRadius: 16,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.primarySoft,
    },
  });
}
