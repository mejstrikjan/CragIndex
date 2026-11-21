import React, { useCallback } from 'react';
import { Alert, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppColors, useThemedStyles } from '../theme';
import { radius, spacing, typography } from '../theme/tokens';
import { useAreaMode } from '../context/AreaModeContext';
import { calculateRunningMinutes, formatRunningTime } from '../utils/sessionTime';
import { useToast } from '../ui/toast';

/**
 * Pás běžící session nad celou aplikací.
 *
 * Je vidět na každé obrazovce, dokud session běží - i mimo oblast, i v
 * nastavení. Důvod je přímo ze zpětné vazby: nejčastější chybou bylo, že si
 * uživatel session zapnul a zapomněl ji vypnout. Hlídač nečinnosti ji sice
 * po dvanácti hodinách zavře sám, ale to je pojistka, ne řešení - tenhle pás
 * je to, co uživateli připomene, že něco běží, dřív než pojistka zasáhne.
 *
 * Sedí nad navigací, tedy i nad hlavičkami obrazovek, a sám si bere horní
 * bezpečnou zónu. Hlavičky proto musí mít `headerStatusBarHeight: 0`, jinak by
 * se odsazení pod stavovým řádkem započítalo dvakrát.
 */
export function GlobalSessionBar() {
  const styles = useThemedStyles(createStyles);
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const { session, areaName, sessionInArea, endSession } = useAreaMode();

  const handleEnd = useCallback(() => {
    // Ukončení session se potvrzuje. Je to nevratná akce uprostřed lezení a
    // omylem zavřená session rozdělí jedno lezení na dvě.
    Alert.alert(
      'Ukončit session?',
      'Zapsané výstupy zůstanou v deníku. Novou session můžete kdykoli spustit znovu.',
      [
        { text: 'Zpět', style: 'cancel' },
        {
          text: 'Ukončit',
          style: 'destructive',
          onPress: () => {
            void (async () => {
              try {
                await endSession();
                toast.show({ title: 'Session ukončena' });
              } catch (error) {
                Alert.alert('Chyba', `Session se nepodařilo ukončit: ${error}`);
              }
            })();
          },
        },
      ]
    );
  }, [endSession, toast]);

  if (!session) {
    return null;
  }

  const running = formatRunningTime(calculateRunningMinutes(session.started_at));
  // Mimo oblast se ukáže jméno session, aby bylo poznat, čeho se pás týká.
  const label = sessionInArea && areaName ? areaName : session.name;

  return (
    <View style={[styles.bar, { paddingTop: insets.top + spacing.sm }]}>
      <View style={styles.dot} />
      <Text style={styles.label} numberOfLines={1}>
        {label}
      </Text>
      <Text style={styles.meta} numberOfLines={1}>
        {running}
        {session.ascentCount > 0 ? ` · ${session.ascentCount}×` : ''}
      </Text>
      <TouchableOpacity
        onPress={handleEnd}
        activeOpacity={0.7}
        accessibilityRole="button"
        accessibilityLabel="Ukončit session"
        hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
      >
        <Text style={styles.action}>Ukončit</Text>
      </TouchableOpacity>
    </View>
  );
}

function createStyles(colors: AppColors) {
  return StyleSheet.create({
    bar: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      paddingHorizontal: spacing.lg,
      paddingBottom: spacing.sm,
      // Světlý podklad schválně: pás sahá pod stavový řádek a na sytě zelené
      // by systémové ikony v světlém režimu nebyly čitelné.
      backgroundColor: colors.primarySoft,
      borderBottomWidth: 1,
      borderBottomColor: colors.primary,
    },
    dot: {
      width: 8,
      height: 8,
      borderRadius: radius.pill,
      backgroundColor: colors.primary,
    },
    label: {
      ...typography.rowTitle,
      color: colors.text,
      flexShrink: 1,
    },
    meta: {
      ...typography.caption,
      color: colors.textMuted,
      flex: 1,
    },
    action: {
      ...typography.caption,
      fontWeight: '800',
      color: colors.primary,
    },
  });
}
