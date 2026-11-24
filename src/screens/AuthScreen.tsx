import React, { useCallback, useMemo, useState } from 'react';
import {
  Image,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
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
import { Icon } from '../components/Icon';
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
            paddingTop: insets.top + 20,
            paddingBottom: insets.bottom + 20,
            paddingLeft: insets.left + 20,
            paddingRight: insets.right + 20,
          },
        ]}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
      >
        <View style={styles.card}>
        <View style={styles.heroBadge}>
          <Icon name="routes" size={34} color={colors.primary} />
        </View>
        <Text style={styles.title}>CragIndex</Text>
        <Text style={styles.heading}>{title}</Text>
        <Text style={styles.subtitle}>{subtitle}</Text>

        <View style={styles.modeRow}>
          {([
            ['login', 'Přihlášení'],
            ['register', 'Nový účet'],
          ] as const).map(([value, label]) => {
            const active = mode === value;
            return (
              <TouchableOpacity
                key={value}
                style={[styles.modeButton, active && styles.modeButtonActive]}
                onPress={() => setMode(value)}
                disabled={busy}
              >
                <Text style={[styles.modeButtonText, active && styles.modeButtonTextActive]}>{label}</Text>
              </TouchableOpacity>
            );
          })}
        </View>

        {mode === 'register' ? (
          <>
            <Text style={styles.label}>Uživatelské jméno</Text>
            <TextInput
              style={styles.input}
              value={username}
              onChangeText={setUsername}
              placeholder="např. honza"
              placeholderTextColor={colors.textMuted}
            />
          </>
        ) : null}

        <Text style={styles.label}>E-mail</Text>
        <TextInput
          style={styles.input}
          value={email}
          onChangeText={setEmail}
          placeholder="např. honza@example.com"
          placeholderTextColor={colors.textMuted}
          keyboardType="email-address"
          autoCapitalize="none"
        />

        <Text style={styles.label}>Heslo</Text>
        <TextInput
          style={styles.input}
          value={password}
          onChangeText={setPassword}
          placeholder="alespoň 8 znaků"
          placeholderTextColor={colors.textMuted}
          secureTextEntry
          autoCapitalize="none"
        />

        <TouchableOpacity
          style={styles.advancedToggle}
          onPress={() => setShowServerSettings((current) => !current)}
          disabled={busy}
        >
          <Text style={styles.advancedToggleText}>
            {showServerSettings ? 'Skrýt serverové nastavení' : 'Použít vlastní sync server'}
          </Text>
        </TouchableOpacity>

        {showServerSettings ? (
          <>
            <Text style={styles.label}>URL sync serveru</Text>
            <TextInput
              style={styles.input}
              value={serverUrl}
              onChangeText={setServerUrl}
              placeholder={DEFAULT_SYNC_SERVER_URL}
              placeholderTextColor={colors.textMuted}
              autoCapitalize="none"
            />
          </>
        ) : null}

        <TouchableOpacity style={[styles.submitButton, busy && styles.submitButtonDisabled]} onPress={handleSubmit} disabled={busy}>
          <Text style={styles.submitButtonText}>
            {submitting
              ? mode === 'register'
                ? 'Zakládám účet...'
                : 'Přihlašuji...'
              : mode === 'register'
                ? 'Vytvořit účet'
                : 'Přihlásit se'}
          </Text>
        </TouchableOpacity>

        {IS_GOOGLE_SIGN_IN_CONFIGURED ? (
          <>
            <View style={styles.dividerRow}>
              <View style={styles.dividerLine} />
              <Text style={styles.dividerText}>nebo</Text>
              <View style={styles.dividerLine} />
            </View>

            <TouchableOpacity
              style={[styles.googleButton, busy && styles.submitButtonDisabled]}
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
                resizeMode="contain"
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
      borderRadius: 28,
      padding: 22,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
      gap: 10,
    },
    heroBadge: {
      width: 72,
      height: 72,
      borderRadius: 22,
      backgroundColor: colors.surfaceMuted,
      alignItems: 'center',
      justifyContent: 'center',
      alignSelf: 'center',
    },
    title: {
      textAlign: 'center',
      fontSize: 14,
      fontWeight: '700',
      color: colors.textMuted,
      letterSpacing: 1.2,
      textTransform: 'uppercase',
    },
    heading: {
      textAlign: 'center',
      fontSize: 26,
      fontWeight: '800',
      color: colors.text,
    },
    subtitle: {
      textAlign: 'center',
      fontSize: 14,
      lineHeight: 20,
      color: colors.textMuted,
      marginBottom: 6,
    },
    modeRow: {
      flexDirection: 'row',
      gap: 10,
      marginBottom: 4,
    },
    modeButton: {
      flex: 1,
      borderRadius: 14,
      paddingVertical: 12,
      backgroundColor: colors.surfaceMuted,
      alignItems: 'center',
    },
    modeButtonActive: {
      backgroundColor: colors.primaryDark,
    },
    modeButtonText: {
      fontSize: 14,
      fontWeight: '700',
      color: colors.textMuted,
    },
    modeButtonTextActive: {
      color: colors.textOnDark,
    },
    label: {
      fontSize: 12,
      fontWeight: '700',
      color: colors.textMuted,
      marginTop: 4,
    },
    input: {
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: 14,
      paddingHorizontal: 14,
      paddingVertical: 13,
      fontSize: 15,
      color: colors.text,
      backgroundColor: colors.background,
    },
    advancedToggle: {
      marginTop: 4,
      alignSelf: 'flex-start',
    },
    advancedToggleText: {
      fontSize: 13,
      fontWeight: '700',
      color: colors.primaryDark,
    },
    submitButton: {
      marginTop: 10,
      borderRadius: 16,
      paddingVertical: 15,
      alignItems: 'center',
      backgroundColor: colors.primary,
    },
    submitButtonDisabled: {
      opacity: 0.6,
    },
    dividerRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      marginTop: 14,
    },
    dividerLine: {
      flex: 1,
      height: 1,
      backgroundColor: colors.border,
    },
    dividerText: {
      fontSize: 12,
      fontWeight: '700',
      color: colors.textMuted,
      textTransform: 'uppercase',
      letterSpacing: 0.8,
    },
    googleButton: {
      // Vlastní pozadí ani rámeček tu nejsou schválně: nese si je sám asset.
      marginTop: 12,
      alignItems: 'center',
      justifyContent: 'center',
    },
    googleButtonImage: {
      // Asset je 180x40, poměr stran musí zůstat zachovaný.
      height: 48,
      width: 216,
    },
    submitButtonText: {
      color: colors.textOnDark,
      fontSize: 16,
      fontWeight: '800',
    },
    footerText: {
      marginTop: 6,
      textAlign: 'center',
      fontSize: 12,
      lineHeight: 18,
      color: colors.textMuted,
    },
  });
}
