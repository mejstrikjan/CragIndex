import React, { useCallback, useMemo, useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Image } from 'expo-image';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { DEFAULT_SYNC_SERVER_URL } from '../config/sync';
import { IS_GOOGLE_SIGN_IN_CONFIGURED } from '../config/googleAuth';
import {
  loginSyncAccount,
  loginWithGoogleSyncAccount,
  registerSyncAccount,
  saveSyncServerUrl,
} from '../database/syncRepository';
import { GoogleSignInCancelledError, signInWithGoogle } from '../services/googleAuth';
import { useSyncAuth } from '../auth/SyncAuthContext';
import { AppColors, useAppTheme, useThemedStyles } from '../theme';
import { Button } from '../components/Button';
import { SegmentedControl } from '../components/Chip';
import { FormField, TextField } from '../components/Form';
import { Icon } from '../components/Icon';
import { hitSlop, radius, spacing, typography } from '../theme/tokens';
import { useToast } from '../ui/toast';

type AuthMode = 'login' | 'register';

export function AuthScreen() {
  const { colors } = useAppTheme();
  const insets = useSafeAreaInsets();
  const styles = useThemedStyles(createStyles);
  const { reloadAuthState } = useSyncAuth();
  const toast = useToast();
  const [mode, setMode] = useState<AuthMode>('login');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [serverUrl, setServerUrl] = useState(DEFAULT_SYNC_SERVER_URL);
  const [showServerSettings, setShowServerSettings] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [googleSubmitting, setGoogleSubmitting] = useState(false);
  const busy = submitting || googleSubmitting;

  const title = useMemo(
    () => (mode === 'login' ? 'Přihlaste se ke svému účtu' : 'Vytvořte si účet'),
    [mode]
  );

  const subtitle = useMemo(
    () =>
      mode === 'login'
        ? 'Po přihlášení se otevře celý katalog, sync i zveřejňování cest.'
        : 'Účet vám odemkne synchronizaci mezi zařízeními a otevřenou databázi.',
    [mode]
  );

  const handleSubmit = useCallback(async () => {
    setSubmitting(true);
    try {
      await saveSyncServerUrl(serverUrl);
      if (mode === 'register') {
        await registerSyncAccount({
          username,
          email,
          password,
          serverUrl,
        });
      } else {
        await loginSyncAccount({
          email,
          password,
          serverUrl,
        });
      }

      await reloadAuthState();
    } catch (error) {
      toast.show({
        title: mode === 'register' ? 'Registrace selhala' : 'Přihlášení selhalo',
        message: String(error),
        variant: 'error',
      });
    } finally {
      setSubmitting(false);
    }
  }, [email, mode, password, reloadAuthState, serverUrl, toast, username]);

  const handleGoogleSignIn = useCallback(async () => {
    setGoogleSubmitting(true);
    try {
      await saveSyncServerUrl(serverUrl);
      const idToken = await signInWithGoogle();
      await loginWithGoogleSyncAccount({ idToken, serverUrl });
      await reloadAuthState();
    } catch (error) {
      // Zrušení dialogu není chyba, kterou by bylo potřeba uživateli hlásit.
      if (error instanceof GoogleSignInCancelledError) {
        return;
      }

      toast.show({
        title: 'Přihlášení přes Google selhalo',
        message: error instanceof Error ? error.message : String(error),
        variant: 'error',
      });
    } finally {
      setGoogleSubmitting(false);
    }
  }, [reloadAuthState, serverUrl, toast]);

  return (
    // Přihlašovací obrazovka stojí mimo záložky, takže pod ní není nic, co by
    // drželo odstup od navigační lišty Androidu - inset si musí přidat sama.
    // Zároveň musí jít odrolovat: na nízkém displeji s otevřenou klávesnicí se
    // vycentrovaná karta nevejde a spodní pole zůstane pod klávesnicí.
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView
        contentContainerStyle={[
          styles.scrollContent,
          {
            paddingTop: insets.top + spacing.lg,
            paddingBottom: insets.bottom + spacing.lg,
            paddingLeft: insets.left + spacing.lg,
            paddingRight: insets.right + spacing.lg,
          },
        ]}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
      >
        <View style={styles.card}>
          <View style={styles.hero}>
            <View style={styles.heroBadge}>
              <Icon name="routes" size={34} color={colors.primary} />
            </View>
            <Text style={styles.title}>CragIndex</Text>
            <Text style={styles.heading}>{title}</Text>
            <Text style={styles.subtitle}>{subtitle}</Text>
          </View>

          <SegmentedControl
            options={[
              { value: 'login', label: 'Přihlášení' },
              { value: 'register', label: 'Nový účet' },
            ]}
            value={mode}
            // Během odesílání se režim nesmí přepnout, jinak by se chyba
            // ohlásila pod jiným nadpisem, než jaký formulář uživatel odeslal.
            onChange={(next) => {
              if (!busy) {
                setMode(next);
              }
            }}
          />

          {mode === 'register' ? (
            <FormField label="Uživatelské jméno">
              <TextField
                value={username}
                onChangeText={setUsername}
                placeholder="např. honza"
              />
            </FormField>
          ) : null}

          <FormField label="E-mail">
            <TextField
              value={email}
              onChangeText={setEmail}
              placeholder="např. honza@example.com"
              keyboardType="email-address"
              autoCapitalize="none"
            />
          </FormField>

          <FormField label="Heslo">
            <TextField
              value={password}
              onChangeText={setPassword}
              placeholder="alespoň 8 znaků"
              secureTextEntry
              autoCapitalize="none"
            />
          </FormField>

          <TouchableOpacity
            style={styles.advancedToggle}
            onPress={() => setShowServerSettings((current) => !current)}
            disabled={busy}
            hitSlop={hitSlop}
            accessibilityRole="button"
          >
            <Icon name="settings" size={14} color={colors.primary} />
            <Text style={styles.advancedToggleText}>
              {showServerSettings ? 'Skrýt serverové nastavení' : 'Použít vlastní sync server'}
            </Text>
          </TouchableOpacity>

          {showServerSettings ? (
            <FormField label="URL sync serveru">
              <TextField
                value={serverUrl}
                onChangeText={setServerUrl}
                placeholder={DEFAULT_SYNC_SERVER_URL}
                autoCapitalize="none"
              />
            </FormField>
          ) : null}

          <Button
            title={
              submitting
                ? mode === 'register'
                  ? 'Zakládám účet...'
                  : 'Přihlašuji...'
                : mode === 'register'
                  ? 'Vytvořit účet'
                  : 'Přihlásit se'
            }
            onPress={handleSubmit}
            disabled={busy}
            fullWidth
          />

          {IS_GOOGLE_SIGN_IN_CONFIGURED ? (
            <>
              <View style={styles.dividerRow}>
                <View style={styles.dividerLine} />
                <Text style={styles.dividerText}>nebo</Text>
                <View style={styles.dividerLine} />
              </View>

              <TouchableOpacity
                style={[styles.googleButton, busy && styles.googleButtonDisabled]}
                onPress={handleGoogleSignIn}
                disabled={busy}
                accessibilityRole="button"
                accessibilityLabel={
                  googleSubmitting ? 'Přihlašuji přes Google' : 'Přihlásit se přes Google'
                }
              >
                {/*
                  Celé tlačítko je oficiální asset ze sady "Sign in with Google"
                  (Light, Pill, s textem). Nesmí se překreslovat barvou ani
                  deformovat, proto žádný tintColor a pevný poměr stran 4.5:1.
                */}
                <Image
                  source={require('../../assets/google-signin-button.png')}
                  style={styles.googleButtonImage}
                  contentFit="contain"
                  accessibilityIgnoresInvertColors
                />
              </TouchableOpacity>
            </>
          ) : null}

          <Text style={styles.footerText}>
            Přihlášení v zařízení zůstane aktivní, dokud se z profilu sami neodhlásíte.
          </Text>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function createStyles(colors: AppColors) {
  return StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: colors.background,
    },
    scrollContent: {
      flexGrow: 1,
      justifyContent: 'center',
    },
    card: {
      borderRadius: radius.card,
      padding: spacing.xl,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
      gap: spacing.lg,
    },
    hero: {
      alignItems: 'center',
      gap: spacing.sm,
    },
    heroBadge: {
      width: 72,
      height: 72,
      borderRadius: radius.card,
      backgroundColor: colors.primarySoft,
      alignItems: 'center',
      justifyContent: 'center',
      marginBottom: spacing.xs,
    },
    title: {
      ...typography.overline,
      textAlign: 'center',
      color: colors.textMuted,
      textTransform: 'uppercase',
    },
    heading: {
      ...typography.screenTitle,
      textAlign: 'center',
      color: colors.text,
    },
    subtitle: {
      ...typography.body,
      textAlign: 'center',
      lineHeight: 20,
      color: colors.textMuted,
    },
    advancedToggle: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      alignSelf: 'flex-start',
      marginHorizontal: spacing.xs,
    },
    advancedToggleText: {
      ...typography.caption,
      fontWeight: '700',
      color: colors.primary,
    },
    dividerRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
    },
    dividerLine: {
      flex: 1,
      height: 1,
      backgroundColor: colors.border,
    },
    dividerText: {
      ...typography.overline,
      color: colors.textMuted,
      textTransform: 'uppercase',
    },
    googleButton: {
      // Vlastní pozadí ani rámeček tu nejsou schválně: nese si je sám asset.
      alignItems: 'center',
      justifyContent: 'center',
    },
    googleButtonDisabled: {
      opacity: 0.5,
    },
    googleButtonImage: {
      // Asset je 180x40, poměr stran musí zůstat zachovaný.
      height: 48,
      width: 216,
    },
    footerText: {
      ...typography.caption,
      textAlign: 'center',
      lineHeight: 18,
      color: colors.textMuted,
    },
  });
}
