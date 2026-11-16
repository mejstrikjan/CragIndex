import React, { useCallback } from 'react';
import { Linking, StyleSheet, Text, View } from 'react-native';
import Constants from 'expo-constants';
import { AppColors, useThemedStyles } from '../theme';
import { radius, spacing, typography } from '../theme/tokens';
import { Button } from '../components/Button';
import { Icon } from '../components/Icon';
import type { AppVersionStatus } from '../services/appVersionGate';

/**
 * Záložní odkazy, když server žádný `updateUrl` nepošle. ID balíčku se bere
 * z `app.json`, ať nejsou dvě místa, která se musí držet v souladu.
 *
 * `market://` otevře Play přímo; https varianta funguje i tam, kde Play není
 * (otevře se prohlížeč).
 */
const PACKAGE_ID = Constants.expoConfig?.android?.package ?? 'app.cragindex.mobile';
const PLAY_STORE_URL = `market://details?id=${PACKAGE_ID}`;
const PLAY_STORE_WEB_URL = `https://play.google.com/store/apps/details?id=${PACKAGE_ID}`;

/**
 * Obrazovka místo celé aplikace, když server tuhle verzi už nepodporuje.
 *
 * Je to tvrdá zeď schválně: klient a server si drží společný kontrakt a stará
 * aplikace by sice něco zobrazila, ale rozbitě — nebo by poslala data, která
 * už server neumí uložit. Lokální data v zařízení zůstávají, aktualizace o nic
 * nepřijde.
 */
export function UpdateRequiredScreen({ status }: { status: AppVersionStatus }) {
  const styles = useThemedStyles(createStyles);

  const handleUpdate = useCallback(async () => {
    const candidates = [status.updateUrl, PLAY_STORE_URL, PLAY_STORE_WEB_URL].filter(
      (url): url is string => Boolean(url)
    );

    for (const url of candidates) {
      try {
        if (await Linking.canOpenURL(url)) {
          await Linking.openURL(url);
          return;
        }
      } catch {
        // Zkusíme další možnost — market:// na zařízení bez Play být nemusí.
      }
    }
  }, [status.updateUrl]);

  return (
    <View style={styles.container}>
      <View style={styles.badge}>
        <Icon name="download" size={38} color="#FFFFFF" />
      </View>

      <Text style={styles.title}>Je potřeba aktualizovat</Text>
      <Text style={styles.body}>
        {status.minVersion
          ? `Server už nepodporuje verzi ${status.appVersion}. Nejnižší podporovaná je ${status.minVersion}.`
          : `Server už nepodporuje verzi ${status.appVersion}.`}
      </Text>
      <Text style={styles.note}>
        Vaše cesty a výstupy zůstávají v zařízení. Po aktualizaci budou na svém místě a
        synchronizace bude pokračovat.
      </Text>

      <Button title="Aktualizovat" onPress={handleUpdate} fullWidth style={styles.button} />
    </View>
  );
}

function createStyles(colors: AppColors) {
  return StyleSheet.create({
    container: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.background,
      paddingHorizontal: spacing.xl,
      gap: spacing.md,
    },
    badge: {
      width: 84,
      height: 84,
      borderRadius: radius.card,
      backgroundColor: colors.primary,
      alignItems: 'center',
      justifyContent: 'center',
      marginBottom: spacing.sm,
    },
    title: {
      ...typography.screenTitle,
      color: colors.text,
      textAlign: 'center',
    },
    body: {
      ...typography.body,
      color: colors.text,
      textAlign: 'center',
      lineHeight: 21,
    },
    note: {
      ...typography.caption,
      color: colors.textMuted,
      textAlign: 'center',
      lineHeight: 19,
    },
    button: {
      marginTop: spacing.lg,
    },
  });
}
