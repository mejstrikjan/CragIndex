import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { AppColors, useThemedStyles } from '../theme';
import { radius, spacing, typography } from '../theme/tokens';
import { Icon } from './Icon';
import {
  addAppVersionListener,
  getAppVersionStatus,
  type AppVersionStatus,
} from '../services/appVersionGate';

const PLAY_URL = 'https://play.google.com/store/apps/details?id=app.cragindex.mobile';

interface UpdateAvailableBannerProps {
  onOpen: (url: string) => void;
}

/**
 * „Je k dispozici nová verze."
 *
 * Ukazuje se, dokud je nainstalovaná verze starší než ta, kterou server hlásí
 * jako nejnovější. Není to totéž co vynucená aktualizace: ta zastaví
 * synchronizaci a řeší ji vlastní panel. Tohle je jen informace ve schránce,
 * kterou si uživatel přečte, až bude chtít.
 */
export function UpdateAvailableBanner({ onOpen }: UpdateAvailableBannerProps) {
  const styles = useThemedStyles(createStyles);
  const [status, setStatus] = useState<AppVersionStatus>(getAppVersionStatus());

  useEffect(() => addAppVersionListener(setStatus), []);

  if (!status.latestVersion) {
    return null;
  }

  return (
    <TouchableOpacity
      style={styles.banner}
      onPress={() => onOpen(status.updateUrl ?? PLAY_URL)}
      activeOpacity={0.8}
      accessibilityRole="button"
      accessibilityLabel={`Je k dispozici verze ${status.latestVersion}, otevřít obchod`}
    >
      <View style={styles.iconTile}>
        <Icon name="download" size={18} color={styles.iconColor.color} />
      </View>
      <View style={styles.copy}>
        <Text style={styles.title}>Je k dispozici nová verze</Text>
        <Text style={styles.subtitle}>
          Máte {status.appVersion}, venku je {status.latestVersion}. Klepnutím otevřete obchod.
        </Text>
      </View>
      <Icon name="chevron" size={16} color={styles.chevronColor.color} />
    </TouchableOpacity>
  );
}

function createStyles(colors: AppColors) {
  return StyleSheet.create({
    banner: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      padding: spacing.lg,
      borderRadius: radius.card,
      borderWidth: 1,
      borderColor: colors.primary,
      backgroundColor: colors.primarySoft,
    },
    iconTile: {
      width: 36,
      height: 36,
      borderRadius: radius.control,
      backgroundColor: colors.surface,
      alignItems: 'center',
      justifyContent: 'center',
    },
    copy: { flex: 1 },
    title: { ...typography.rowTitle, color: colors.text },
    subtitle: { ...typography.caption, color: colors.textMuted, marginTop: 2, lineHeight: 18 },
    iconColor: { color: colors.primary },
    chevronColor: { color: colors.textMuted },
  });
}
