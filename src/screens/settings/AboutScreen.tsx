import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Constants from 'expo-constants';
import { AppColors, useThemedStyles } from '../../theme';
import { radius, spacing, typography } from '../../theme/tokens';
import { Screen, SectionHint } from '../../components/Screen';
import { Icon } from '../../components/Icon';

const APP_VERSION = Constants.expoConfig?.version || '1.0.0';
const APP_NAME = Constants.expoConfig?.name || 'CragIndex';

/** O aplikaci. */
export function AboutScreen() {
  const styles = useThemedStyles(createStyles);

  return (
    <Screen>
      <View style={styles.card}>
        <View style={styles.logo}>
          <Icon name="routes" size={36} color="#FFFFFF" />
        </View>
        <Text style={styles.appName}>{APP_NAME}</Text>
        <Text style={styles.version}>Verze {APP_VERSION}</Text>
        <Text style={styles.description}>
          Otevřená offline-first aplikace pro lezce. Zaznamenávejte výstupy, sdílejte cesty
          a objevujte nová místa.
        </Text>
      </View>
      <SectionHint>
        Data zůstávají v zařízení a na server se posílají jen to, co sami zveřejníte.
      </SectionHint>
    </Screen>
  );
}

function createStyles(colors: AppColors) {
  return StyleSheet.create({
    card: {
      alignItems: 'center',
      backgroundColor: colors.surface,
      borderRadius: radius.card,
      borderWidth: 1,
      borderColor: colors.border,
      padding: spacing.xl,
    },
    logo: {
      width: 72,
      height: 72,
      borderRadius: radius.card,
      backgroundColor: colors.primary,
      alignItems: 'center',
      justifyContent: 'center',
      marginBottom: spacing.lg,
    },
    appName: {
      ...typography.screenTitle,
      color: colors.text,
    },
    version: {
      ...typography.caption,
      color: colors.textMuted,
      marginTop: spacing.xs,
    },
    description: {
      ...typography.body,
      color: colors.textMuted,
      textAlign: 'center',
      lineHeight: 21,
      marginTop: spacing.lg,
    },
  });
}
