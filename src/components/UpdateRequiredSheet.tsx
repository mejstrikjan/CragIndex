import React, { useCallback } from 'react';
import { Linking, StyleSheet, Text, View } from 'react-native';
import Constants from 'expo-constants';
import { AppColors, useThemedStyles } from '../theme';
import { spacing, typography } from '../theme/tokens';
import { BottomSheet } from './BottomSheet';
import { Button } from './Button';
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
 * Upozornění, že server tuhle verzi už nepodporuje.
 *
 * Dřív to byla tvrdá zeď místo celé aplikace. Teď je to zavíratelný panel:
 * server sice odmítne synchronizaci i katalog, ale lezecký deník, cesty a
 * oblasti jsou v lokální SQLite a není důvod uživatele od nich odstřihnout -
 * typicky je pod skalami bez signálu a aktualizovat ani nemůže.
 *
 * Po zavření appka pokračuje v offline režimu; `autoSyncService` v tom stavu
 * přestane zkoušet synchronizaci, aby uživatele netloukly chyby ze serveru.
 */
export function UpdateRequiredSheet({
  visible,
  status,
  onClose,
}: {
  visible: boolean;
  status: AppVersionStatus;
  onClose: () => void;
}) {
  const styles = useThemedStyles(createStyles);

  const handleUpdate = useCallback(async () => {
    const candidates = [status.updateUrl, PLAY_STORE_URL, PLAY_STORE_WEB_URL].filter(
      (url): url is string => Boolean(url)
    );

    for (const url of candidates) {
      try {
        if (await Linking.canOpenURL(url)) {
          await Linking.openURL(url);
          onClose();
          return;
        }
      } catch {
        // Zkusíme další možnost — market:// na zařízení bez Play být nemusí.
      }
    }
  }, [onClose, status.updateUrl]);

  return (
    <BottomSheet
      visible={visible}
      title="Je dostupná nová verze"
      subtitle={
        status.minVersion
          ? `Server už nepodporuje verzi ${status.appVersion}, nejnižší podporovaná je ${status.minVersion}.`
          : `Server už nepodporuje verzi ${status.appVersion}.`
      }
      onClose={onClose}
      footer={
        <View style={styles.footer}>
          <Button title="Aktualizovat" onPress={handleUpdate} fullWidth />
          <Button
            title="Pokračovat offline"
            variant="secondary"
            onPress={onClose}
            fullWidth
          />
        </View>
      }
    >
      <Text style={styles.body}>
        Bez aktualizace nebude fungovat synchronizace, otevřená databáze cest ani
        zveřejňování. Všechno ostatní můžete používat dál.
      </Text>
      <Text style={styles.note}>
        Vaše cesty a výstupy zůstávají v zařízení. Co zapíšete offline, se po aktualizaci
        synchronizuje samo — nic se neztratí.
      </Text>
    </BottomSheet>
  );
}

function createStyles(colors: AppColors) {
  return StyleSheet.create({
    body: {
      ...typography.body,
      color: colors.text,
      lineHeight: 21,
    },
    note: {
      ...typography.caption,
      color: colors.textMuted,
      lineHeight: 19,
      marginTop: spacing.sm,
    },
    footer: {
      gap: spacing.sm,
    },
  });
}
