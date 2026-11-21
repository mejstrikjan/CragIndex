import React, { useCallback, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Icon } from './Icon';
import { fetchUnreadCount } from '../services/notificationService';
import type { RootStackParamList } from '../navigation/AppNavigator';
import { AppColors, useAppTheme, useThemedStyles } from '../theme';
import { radius, spacing } from '../theme/tokens';

/**
 * Schránka v hlavičce.
 *
 * Zprávy od správce, oznámení o údržbě i výsledky review chodí do jedné
 * schránky. Dřív byla schovaná v profilu o dvě úrovně hlouběji, takže se
 * o zprávě uživatel dozvěděl jen náhodou. Tady je vidět ze všech záložek.
 */
export function InboxHeaderButton() {
  const { colors } = useAppTheme();
  const styles = useThemedStyles(createStyles);
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const [unread, setUnread] = useState(0);

  useFocusEffect(
    useCallback(() => {
      let cancelled = false;
      void (async () => {
        try {
          const count = await fetchUnreadCount();
          if (!cancelled) {
            setUnread(count);
          }
        } catch {
          // Bez signálu se počet prostě neukáže. Není kvůli čemu hlásit chybu.
          if (!cancelled) {
            setUnread(0);
          }
        }
      })();
      return () => {
        cancelled = true;
      };
    }, [])
  );

  return (
    <TouchableOpacity
      style={styles.button}
      onPress={() => navigation.navigate('Notifications')}
      activeOpacity={0.7}
      accessibilityRole="button"
      accessibilityLabel={unread > 0 ? `Schránka, ${unread} nepřečtených` : 'Schránka'}
      hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
    >
      <Icon name="mail" size={22} color={colors.textOnDark} />
      {unread > 0 ? (
        <View style={styles.badge}>
          <Text style={styles.badgeText}>{unread > 99 ? '99+' : unread}</Text>
        </View>
      ) : null}
    </TouchableOpacity>
  );
}

function createStyles(colors: AppColors) {
  return StyleSheet.create({
    button: {
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.xs,
    },
    badge: {
      position: 'absolute',
      top: -2,
      right: spacing.sm,
      minWidth: 17,
      height: 17,
      borderRadius: radius.pill,
      backgroundColor: colors.danger,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: 4,
    },
    badgeText: {
      color: colors.textOnDark,
      fontSize: 10,
      fontWeight: '800',
    },
  });
}
