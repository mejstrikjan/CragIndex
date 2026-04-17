import React, { useState, useCallback } from 'react';
import {
  ScrollView,
  View,
  Text,
  StyleSheet,
  Switch,
  ActivityIndicator,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { NotificationPreferences } from '../types';
import { AppColors, useAppTheme, useThemedStyles } from '../theme';
import { useToast } from '../ui/toast';
import {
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
    disabled: true,
  },
];

export function NotificationPreferencesScreen() {
  const { colors } = useAppTheme();
  const styles = useThemedStyles(createStyles);
  const toast = useToast();

  const [preferences, setPreferences] = useState<NotificationPreferences | null>(null);
  const [loading, setLoading] = useState(true);
  const [updating, setUpdating] = useState<string | null>(null);

  const loadPreferences = useCallback(async () => {
    try {
      const prefs = await fetchNotificationPreferences();
      setPreferences(prefs);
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
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="large" />
        <Text style={styles.loadingText}>Načítám nastavení...</Text>
      </View>
    );
  }

  const notificationItems = PREFERENCE_ITEMS.filter((item) => item.category === 'notifications');
  const channelItems = PREFERENCE_ITEMS.filter((item) => item.category === 'channels');

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <Text style={styles.title}>Nastavení notifikací</Text>
      <Text style={styles.subtitle}>
        Vyberte, o kterých událostech chcete být informováni.
      </Text>

      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Typy notifikací</Text>
        {notificationItems.map((item) => (
          <View key={item.key} style={styles.preferenceRow}>
            <View style={styles.preferenceText}>
              <Text style={styles.preferenceLabel}>{item.label}</Text>
              <Text style={styles.preferenceDescription}>{item.description}</Text>
            </View>
            <Switch
              value={preferences?.[item.key] as boolean ?? true}
              onValueChange={(value) => handleToggle(item.key, value)}
              disabled={updating === item.key}
              trackColor={{ false: colors.surfaceMuted, true: colors.primary }}
              thumbColor={colors.surface}
            />
          </View>
        ))}
      </View>

      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Kanály doručení</Text>
        <Text style={styles.sectionSubtitle}>
          Push notifikace můžete zapnout hned. E-mailové notifikace zatím připravujeme.
        </Text>
        {channelItems.map((item) => (
          <View
            key={item.key}
            style={[styles.preferenceRow, item.disabled && styles.preferenceRowDisabled]}
          >
            <View style={styles.preferenceText}>
              <Text style={[styles.preferenceLabel, item.disabled && styles.preferenceLabelDisabled]}>
                {item.label}
              </Text>
              <Text style={styles.preferenceDescription}>{item.description}</Text>
            </View>
            <Switch
              value={preferences?.[item.key] as boolean ?? false}
              onValueChange={(value) => handleToggle(item.key, value)}
              disabled={Boolean(item.disabled) || updating === item.key}
              trackColor={{ false: colors.surfaceMuted, true: colors.primary }}
              thumbColor={colors.surface}
            />
          </View>
        ))}
      </View>

      <Text style={styles.footer}>
        In-app notifikace jsou vždy aktivní. Push vyžadují povolení v systému a fyzické zařízení.
      </Text>
    </ScrollView>
  );
}

function createStyles(colors: AppColors) {
  return StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: colors.background,
    },
    content: {
      padding: 16,
      paddingBottom: 40,
    },
    loadingContainer: {
      flex: 1,
      justifyContent: 'center',
      alignItems: 'center',
      backgroundColor: colors.background,
    },
    loadingText: {
      marginTop: 12,
      fontSize: 14,
      color: colors.textMuted,
    },
    title: {
      fontSize: 24,
      fontWeight: '800',
      color: colors.text,
    },
    subtitle: {
      marginTop: 8,
      fontSize: 14,
      color: colors.textMuted,
      lineHeight: 20,
      marginBottom: 24,
    },
    section: {
      marginBottom: 24,
    },
    sectionTitle: {
      fontSize: 16,
      fontWeight: '700',
      color: colors.text,
      marginBottom: 4,
    },
    sectionSubtitle: {
      fontSize: 12,
      color: colors.textMuted,
      marginBottom: 12,
    },
    preferenceRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingVertical: 14,
      borderBottomWidth: 1,
      borderBottomColor: colors.border,
    },
    preferenceRowDisabled: {
      opacity: 0.5,
    },
    preferenceText: {
      flex: 1,
      marginRight: 16,
    },
    preferenceLabel: {
      fontSize: 15,
      fontWeight: '600',
      color: colors.text,
    },
    preferenceLabelDisabled: {
      color: colors.textMuted,
    },
    preferenceDescription: {
      marginTop: 4,
      fontSize: 12,
      color: colors.textMuted,
      lineHeight: 16,
    },
    footer: {
      marginTop: 8,
      fontSize: 12,
      color: colors.textMuted,
      textAlign: 'center',
    },
  });
}
