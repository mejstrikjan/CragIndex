import React, { useContext } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
  ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BottomTabBarHeightContext } from '@react-navigation/bottom-tabs';
import { AppColors, useAppTheme, useThemedStyles } from '../theme';
import { spacing, typography } from '../theme/tokens';

/**
 * Kolik místa si dole ukousne systém.
 *
 * Android od 15 kreslí appku pod navigační lištu (edge-to-edge) a vypnout to
 * nejde, takže spodek obsahu je potřeba odsadit ručně. Uvnitř záložkové
 * navigace to ale dělat nesmíme: tab bar sám stojí nad lištou a inset má
 * započítaný, takže bychom odsadili dvakrát. `BottomTabBarHeightContext` je
 * `undefined` všude mimo záložky, což je přesně ta informace, kterou
 * potřebujeme - `useBottomTabBarHeight()` by mimo ně vyhodil výjimku.
 */
function useBottomSystemInset(): number {
  const insets = useSafeAreaInsets();
  const tabBarHeight = useContext(BottomTabBarHeightContext);
  return tabBarHeight == null ? insets.bottom : 0;
}

interface ScreenProps {
  children: React.ReactNode;
  /** Zapne pull-to-refresh. Bez callbacku se gesto nenabízí. */
  onRefresh?: () => Promise<void> | void;
  refreshing?: boolean;
  /** Vypne vnitřní ScrollView pro obrazovky s vlastním seznamem. */
  scroll?: boolean;
  contentStyle?: ViewStyle;
}

/**
 * Obal obrazovky: pozadí z tématu, jednotný padding a refresh control se
 * stejným nastavením barev všude.
 */
export function Screen({ children, onRefresh, refreshing = false, scroll = true, contentStyle }: ScreenProps) {
  const { colors } = useAppTheme();
  const styles = useThemedStyles(createStyles);
  const bottomInset = useBottomSystemInset();
  const insets = useSafeAreaInsets();

  if (!scroll) {
    // Stejné postranní odsazení jako u scrollovací varianty. Bez něj seděl
    // obsah nescrollovacích obrazovek nalepený na kraji displeje.
    return (
      <View
        style={[
          styles.container,
          styles.staticContent,
          { paddingLeft: spacing.lg + insets.left, paddingRight: spacing.lg + insets.right },
          { paddingBottom: spacing.lg + bottomInset },
        ]}
      >
        {children}
      </View>
    );
  }

  return (
    // Na iOSu musí obsah uhnout klávesnici sám; na Androidu to dělá systém
    // (`adjustResize`), takže tam by druhé odsazení obsah jen zdvojilo.
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView
        style={styles.container}
        contentContainerStyle={[
          styles.content,
          {
            paddingBottom: spacing.xxl + bottomInset,
            // V na šířku otočeném telefonu a na displejích s výřezem sedí
            // navigační lišta po straně; bez toho by jí obsah zmizel pod ní.
            paddingLeft: spacing.lg + insets.left,
            paddingRight: spacing.lg + insets.right,
          },
          contentStyle,
        ]}
        // Bez tohohle první klepnutí při otevřené klávesnici jen zavře
        // klávesnici a tlačítko se netrefí napoprvé.
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        refreshControl={
          onRefresh ? (
            <RefreshControl
              refreshing={refreshing}
              onRefresh={onRefresh}
              colors={[colors.primary]}
              tintColor={colors.primary}
              progressBackgroundColor={colors.surface}
            />
          ) : undefined
        }
      >
        {children}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

/**
 * Verzálkový popisek nad skupinou. Drží konzistentní odsazení, takže mezi
 * sekcemi nevznikají nestejné mezery.
 */
export function SectionLabel({ children, style }: { children: string; style?: ViewStyle }) {
  const styles = useThemedStyles(createStyles);
  return (
    <Text style={[styles.sectionLabel, style]}>{children.toUpperCase()}</Text>
  );
}

/** Vysvětlující text pod skupinou, menší a tlumený. */
export function SectionHint({ children }: { children: React.ReactNode }) {
  const styles = useThemedStyles(createStyles);
  return <Text style={styles.sectionHint}>{children}</Text>;
}

function createStyles(colors: AppColors) {
  return StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: colors.background,
    },
    content: {
      padding: spacing.lg,
      paddingBottom: spacing.xxl,
      gap: spacing.lg,
    },
    staticContent: {
      paddingTop: spacing.lg,
      gap: spacing.lg,
    },
    sectionLabel: {
      ...typography.overline,
      color: colors.textMuted,
      textTransform: 'uppercase',
      marginBottom: -spacing.sm,
      marginLeft: spacing.xs,
    },
    sectionHint: {
      ...typography.caption,
      color: colors.textMuted,
      lineHeight: 19,
      marginTop: -spacing.sm,
      marginHorizontal: spacing.xs,
    },
  });
}
