import React from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAndroidKeyboardHeight } from '../hooks/useAndroidKeyboardHeight';
import { AppColors, useAppTheme, useThemedStyles } from '../theme';
import { elevation, radius, spacing, typography } from '../theme/tokens';
import { Icon } from './Icon';

interface BottomSheetProps {
  visible: boolean;
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: React.ReactNode;
  /** Lišta přišpendlená pod obsahem, typicky Použít / Zrušit. */
  footer?: React.ReactNode;
}

/**
 * Modální panel vysouvaný zespodu. Používá se místo filtrů a formulářů,
 * které dřív zabíraly místo přímo v obsahu obrazovky.
 */
export function BottomSheet({ visible, title, subtitle, onClose, children, footer }: BottomSheetProps) {
  const { colors } = useAppTheme();
  const styles = useThemedStyles(createStyles);
  const insets = useSafeAreaInsets();
  const keyboardHeight = useAndroidKeyboardHeight(visible);
  // Když je klávesnice venku, překrývá navigační lištu, takže její inset už
  // není co odsazovat - jinak by nad klávesnicí zbyla prázdná mezera.
  const sheetBottomPadding =
    keyboardHeight > 0 ? keyboardHeight : Math.max(insets.bottom, spacing.lg);

  return (
    <Modal visible={visible} transparent animationType="slide" statusBarTranslucent onRequestClose={onClose}>
      <KeyboardAvoidingView
        style={styles.overlay}
        // Bez tohohle by klávesnice na iOS zakryla inputy uvnitř panelu;
        // na Androidu to řeší adjustResize, proto jen padding na iOS.
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <TouchableOpacity
          style={styles.backdrop}
          onPress={onClose}
          activeOpacity={1}
          accessibilityRole="button"
          accessibilityLabel="Zavřít panel"
        />
        <View style={[styles.sheet, { paddingBottom: sheetBottomPadding }]}>
          <View style={styles.grabber} />
          <View style={styles.header}>
            <View style={styles.headerCopy}>
              <Text style={styles.title}>{title}</Text>
              {subtitle ? <Text style={styles.subtitle}>{subtitle}</Text> : null}
            </View>
            <TouchableOpacity
              style={styles.closeButton}
              onPress={onClose}
              activeOpacity={0.6}
              accessibilityRole="button"
              accessibilityLabel="Zavřít"
            >
              <Icon name="close" size={18} color={colors.textMuted} />
            </TouchableOpacity>
          </View>
          <ScrollView
            style={styles.body}
            contentContainerStyle={styles.bodyContent}
            keyboardShouldPersistTaps="handled"
          >
            {children}
          </ScrollView>
          {footer ? <View style={styles.footer}>{footer}</View> : null}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

function createStyles(colors: AppColors) {
  return StyleSheet.create({
    overlay: {
      flex: 1,
      justifyContent: 'flex-end',
      backgroundColor: colors.overlay,
    },
    backdrop: {
      ...StyleSheet.absoluteFillObject,
    },
    sheet: {
      backgroundColor: colors.surface,
      borderTopLeftRadius: spacing.xl,
      borderTopRightRadius: spacing.xl,
      // Panel nesmí vyjet přes celou obrazovku, pod ním zůstává kontext.
      maxHeight: '86%',
      ...elevation(colors.cardShadow, 'overlay'),
    },
    grabber: {
      alignSelf: 'center',
      width: 40,
      height: 4,
      borderRadius: radius.pill,
      backgroundColor: colors.border,
      marginTop: spacing.md,
    },
    header: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: spacing.md,
      paddingHorizontal: spacing.lg,
      paddingTop: spacing.lg,
      paddingBottom: spacing.md,
    },
    headerCopy: {
      flex: 1,
    },
    title: {
      ...typography.screenTitle,
      fontSize: 20,
      color: colors.text,
    },
    subtitle: {
      ...typography.caption,
      color: colors.textMuted,
      marginTop: spacing.xs,
      lineHeight: 19,
    },
    closeButton: {
      width: 32,
      height: 32,
      borderRadius: radius.pill,
      backgroundColor: colors.surfaceMuted,
      alignItems: 'center',
      justifyContent: 'center',
    },
    body: {
      flexGrow: 0,
    },
    bodyContent: {
      paddingHorizontal: spacing.lg,
      paddingBottom: spacing.lg,
      gap: spacing.lg,
    },
    footer: {
      flexDirection: 'row',
      gap: spacing.md,
      paddingHorizontal: spacing.lg,
      paddingTop: spacing.md,
      borderTopWidth: 1,
      borderTopColor: colors.border,
    },
  });
}
