import React, { useState, useCallback } from 'react';
import { View, Text, StyleSheet, Switch } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { NotificationChannels, NotificationPreferences } from '../types';
import { AppColors, useAppTheme, useThemedStyles } from '../theme';
import { radius, spacing, typography } from '../theme/tokens';
import { Screen, SectionHint, SectionLabel } from '../components/Screen';
import { SkeletonRowList } from '../components/Skeleton';
import { useToast } from '../ui/toast';
import {
  fetchNotificationChannels,
  fetchNotificationPreferences,
  registerPushNotifications,
  unregisterStoredPushNotifications,
  updateNotificationPreferences,
} from '../services/notificationService';

interface PreferenceItem {
  key: keyof Omit<NotificationPreferences, 'userId' | 'createdAt' | 'updatedAt'>;
  label: string;
  description: string;
  category: 'notifications' | 'channels';
  disabled?: boolean;
}

const PREFERENCE_ITEMS: PreferenceItem[] = [
  {
    key: 'submissionApproved',
    label: 'Schválené návrhy',
    description: 'Když je váš návrh cesty schválen',
    category: 'notifications',
  },
  {
    key: 'submissionRejected',
    label: 'Zamítnuté návrhy',
    description: 'Když je váš návrh cesty zamítnut',
    category: 'notifications',
  },
  {
    key: 'submissionChangesRequested',
    label: 'Požadované změny',
    description: 'Když moderátor požaduje úpravy vašeho návrhu',
    category: 'notifications',
  },
  {
    key: 'newRouteInWatchedArea',
    label: 'Nové cesty ve sledovaných oblastech',
    description: 'Když je přidána nová cesta do oblasti, kterou sledujete',
    category: 'notifications',
  },
  {
    key: 'routeUpdated',
    label: 'Aktualizace sledovaných cest',
    description: 'Když je aktualizována cesta, kterou sledujete',
    category: 'notifications',
  },
  {
    key: 'reportResolved',
    label: 'Vyřešená nahlášení',
    description: 'Když je vyřešeno vaše nahlášení problému',
    category: 'notifications',
  },
  {
    key: 'mention',
    label: 'Zmínky v komentářích',
    description: 'Když vás někdo zmíní v komentáři',
    category: 'notifications',
  },
  {
    key: 'pushEnabled',
    label: 'Push notifikace',
    description: 'Dostávat push notifikace i když je aplikace zavřená',
    category: 'channels',
  },
  {
    key: 'emailEnabled',
    label: 'E-mailové notifikace',
    description: 'Dostávat důležité notifikace také e-mailem',
    category: 'channels',
  },
  {
    key: 'emailWeeklyDigest',
    label: 'Týdenní souhrn e-mailem',
    description: 'Jeden e-mail za týden s novými cestami ve sledovaných oblastech',
    category: 'channels',
  },
];

export function NotificationPreferencesScreen() {
  const { colors } = useAppTheme();
  const styles = useThemedStyles(createStyles);
  const toast = useToast();

  const [preferences, setPreferences] = useState<NotificationPreferences | null>(null);
  const [channels, setChannels] = useState<NotificationChannels | null>(null);
  const [loading, setLoading] = useState(true);
  const [updating, setUpdating] = useState<string | null>(null);

  const loadPreferences = useCallback(async () => {
    try {
      const [prefs, availableChannels] = await Promise.all([
        fetchNotificationPreferences(),
        // Nedostupnost téhle informace nesmí zablokovat celou obrazovku:
        // bez ní se e-mailové přepínače jen nechají zamčené.
        fetchNotificationChannels().catch(() => null),
      ]);
      setPreferences(prefs);
      setChannels(availableChannels);
    } catch (error) {
      toast.show({
        title: 'Chyba',
        message: error instanceof Error ? error.message : 'Nepodařilo se načíst nastavení',
        variant: 'error',
      });
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useFocusEffect(
    useCallback(() => {
      loadPreferences();
    }, [loadPreferences])
  );

  const handleToggle = useCallback(
    async (key: PreferenceItem['key'], value: boolean) => {
      if (!preferences) return;

      setUpdating(key);
      const previousValue = preferences[key];

      setPreferences((prev) => (prev ? { ...prev, [key]: value } : prev));

      try {
        if (key === 'pushEnabled') {
          if (value) {
            await registerPushNotifications();
          } else {
            await unregisterStoredPushNotifications();
          }
        }

        const updated = await updateNotificationPreferences({ [key]: value });
        setPreferences(updated);
      } catch (error) {
        setPreferences((prev) => (prev ? { ...prev, [key]: previousValue } : prev));
        toast.show({
          title: 'Chyba',
          message: error instanceof Error ? error.message : 'Nepodařilo se uložit nastavení',
          variant: 'error',
        });
      } finally {
        setUpdating(null);
      }
    },
    [preferences, toast]
  );

  if (loading) {
    return (
      <Screen>
        <SkeletonRowList rows={5} />
      </Screen>
    );
  }

  const emailConfigured = channels?.email.configured === true;
  const notificationItems = PREFERENCE_ITEMS.filter((item) => item.category === 'notifications');
  const channelItems = PREFERENCE_ITEMS.filter((item) => item.category === 'channels').map((item) =>
    // E-mailové kanály se zamknou, dokud server nemá providera; jinak by
    // přepínač vypadal funkčně a žádný e-mail by nepřišel.
    item.key === 'emailEnabled' || item.key === 'emailWeeklyDigest'
      ? { ...item, disabled: item.disabled || !emailConfigured }
      : item
  );
  const weeklyDigestLocked = !preferences?.emailEnabled;

  return (
    <Screen>
      <SectionHint>Vyberte, o kterých událostech chcete být informováni.</SectionHint>

      <SectionLabel>Typy notifikací</SectionLabel>
      <View style={styles.group}>
        {notificationItems.map((item, index) => (
          <View key={item.key}>
            {index > 0 ? <View style={styles.divider} /> : null}
            <View style={styles.preferenceRow}>
              <View style={styles.preferenceText}>
                <Text style={styles.preferenceLabel}>{item.label}</Text>
                <Text style={styles.preferenceDescription}>{item.description}</Text>
              </View>
              <Switch
                value={(preferences?.[item.key] as boolean) ?? true}
                onValueChange={(value) => handleToggle(item.key, value)}
                disabled={updating === item.key}
                trackColor={{ false: colors.border, true: colors.primary }}
                thumbColor={colors.surface}
              />
            </View>
          </View>
        ))}
      </View>

      <SectionLabel>Kanály doručení</SectionLabel>
      <View style={styles.group}>
        {channelItems.map((item, index) => (
          <View key={item.key}>
            {index > 0 ? <View style={styles.divider} /> : null}
            <View style={[styles.preferenceRow, item.disabled && styles.preferenceRowDisabled]}>
              <View style={styles.preferenceText}>
                <Text style={styles.preferenceLabel}>{item.label}</Text>
                <Text style={styles.preferenceDescription}>{item.description}</Text>
              </View>
              <Switch
                value={(preferences?.[item.key] as boolean) ?? false}
                onValueChange={(value) => handleToggle(item.key, value)}
                disabled={
                  item.disabled ||
                  updating === item.key ||
                  (item.key === 'emailWeeklyDigest' && weeklyDigestLocked)
                }
                trackColor={{ false: colors.border, true: colors.primary }}
                thumbColor={colors.surface}
              />
            </View>
          </View>
        ))}
      </View>
      <SectionHint>
        {emailConfigured
          ? 'Z e-mailů se dá odhlásit i odkazem přímo v e-mailu.'
          : 'Push notifikace můžete zapnout hned. E-mailové notifikace nemá tenhle server nastavené.'}
      </SectionHint>
    </Screen>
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
    divider: {
      height: 1,
      backgroundColor: colors.border,
      marginLeft: spacing.lg,
    },
    preferenceRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      paddingHorizontal: spacing.lg,
      paddingVertical: spacing.md,
    },
    preferenceRowDisabled: {
      opacity: 0.5,
    },
    preferenceText: {
      flex: 1,
    },
    preferenceLabel: {
      ...typography.rowTitle,
      color: colors.text,
    },
    preferenceDescription: {
      ...typography.caption,
      color: colors.textMuted,
      marginTop: 2,
      lineHeight: 18,
    },
  });
}
