import React, { useCallback, useState } from 'react';
import { Linking, StyleSheet, Text, TextInput, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { useSyncAuth } from '../../auth/SyncAuthContext';
import { DEFAULT_SYNC_SERVER_URL, normalizeServerUrl } from '../../config/sync';
import {
  changeSyncPassword,
  changeSyncUsername,
  getSyncAccount,
  logoutSyncAccount,
  refreshSyncSession,
  USERNAME_MAX_LENGTH,
} from '../../database/syncRepository';
import { getLoginMethod, LoginMethod } from '../../database/preferencesRepository';
import { AppColors, useAppTheme, useThemedStyles } from '../../theme';
import { radius, spacing, typography } from '../../theme/tokens';
import { Screen, SectionHint, SectionLabel } from '../../components/Screen';
import { BottomSheet } from '../../components/BottomSheet';
import { Button } from '../../components/Button';
import { ListGroup, ListRow } from '../../components/ListRow';
import { useToast } from '../../ui/toast';
import { formatTimestamp } from '../../utils/activity';

/**
 * Účet, heslo a jeho odstranění.
 *
 * Formulář na změnu hesla byl dřív trvale rozbalený v nastavení; teď se
 * otevírá v bottom sheetu, takže obrazovka zůstává přehledná.
 */
export function AccountSettingsScreen() {
  const { colors } = useAppTheme();
  const { reloadAuthState, isAuthenticated: appAuthenticated } = useSyncAuth();
  const styles = useThemedStyles(createStyles);
  const toast = useToast();
  const [refreshing, setRefreshing] = useState(false);
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [authenticated, setAuthenticated] = useState(false);
  const [verificationStatus, setVerificationStatus] = useState<'unverified' | 'verified'>('unverified');
  const [sessionExpiresAt, setSessionExpiresAt] = useState<string | null>(null);
  const [serverUrl, setServerUrl] = useState(DEFAULT_SYNC_SERVER_URL);
  const [loggingOut, setLoggingOut] = useState(false);
  const [passwordSheetVisible, setPasswordSheetVisible] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [changingPassword, setChangingPassword] = useState(false);
  const [usernameSheetVisible, setUsernameSheetVisible] = useState(false);
  const [usernameDraft, setUsernameDraft] = useState('');
  const [changingUsername, setChangingUsername] = useState(false);
  const [loginMethod, setLoginMethod] = useState<LoginMethod>('password');
  // Google účet se zakládá bez hesla, takže není co měnit.
  const isGoogleAccount = loginMethod === 'google';

  const loadAccount = useCallback(async () => {
    try {
      // Když se přihlášení nepodaří ověřit na serveru (výpadek, chyba serveru),
      // ukáže se to, co je uložené v telefonu. Dřív obrazovka v tom případě
      // zůstala prázdná a s ní i zašedlé odhlášení, takže se z rozbitého
      // přihlášení nedalo dostat ven.
      const account = await refreshSyncSession().catch(async (error) => {
        toast.show({ title: 'Přihlášení se nepodařilo ověřit', message: String(error), variant: 'error' });
        return getSyncAccount();
      });
      setUsername(account.profile?.username ?? '');
      setEmail(account.profile?.email ?? '');
      setAuthenticated(account.isAuthenticated);
      setVerificationStatus(account.profile?.verification_status === 'verified' ? 'verified' : 'unverified');
      setSessionExpiresAt(account.config.auth_expires_at);
      setServerUrl(account.config.server_url || DEFAULT_SYNC_SERVER_URL);
      setLoginMethod(await getLoginMethod());

      // Server přihlášení odmítl a uložená session se smazala. Zbytek aplikace
      // o tom neví, dokud se mu to neřekne - jinak by dál ukazoval přihlášené
      // rozhraní bez možnosti se přihlásit znovu.
      if (!account.isAuthenticated && appAuthenticated) {
        await reloadAuthState();
      }
    } catch (error) {
      toast.show({ title: 'Chyba', message: String(error), variant: 'error' });
    }
  }, [appAuthenticated, reloadAuthState, toast]);

  useFocusEffect(
    useCallback(() => {
      loadAccount();
    }, [loadAccount])
  );

  const handleRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await loadAccount();
    } finally {
      setRefreshing(false);
    }
  }, [loadAccount]);

  const handleLogout = useCallback(async () => {
    setLoggingOut(true);
    try {
      const account = await logoutSyncAccount();
      setAuthenticated(account.isAuthenticated);
      setSessionExpiresAt(account.config.auth_expires_at);
      await reloadAuthState();
      toast.show({
        title: 'Odhlášeno',
        message: 'Lokální data zůstala v zařízení, ale sync a zveřejňování jsou teď uzamčené.',
        variant: 'info',
      });
    } catch (error) {
      toast.show({ title: 'Odhlášení selhalo', message: String(error), variant: 'error' });
    } finally {
      setLoggingOut(false);
    }
  }, [reloadAuthState, toast]);

  const handleChangePassword = useCallback(async () => {
    setChangingPassword(true);
    try {
      await changeSyncPassword(currentPassword, newPassword);
      setCurrentPassword('');
      setNewPassword('');
      setPasswordSheetVisible(false);
      await reloadAuthState();
      toast.show({
        title: 'Heslo změněné',
        message: 'Pro jistotu jste byli odhlášení. Přihlaste se prosím novým heslem.',
        variant: 'success',
        durationMs: 4200,
      });
    } catch (error) {
      toast.show({
        title: 'Změna hesla selhala',
        message: String(error),
        variant: 'error',
        durationMs: 5200,
      });
    } finally {
      setChangingPassword(false);
    }
  }, [currentPassword, newPassword, reloadAuthState, toast]);

  const handleOpenUsernameSheet = useCallback(() => {
    setUsernameDraft(username);
    setUsernameSheetVisible(true);
  }, [username]);

  const handleChangeUsername = useCallback(async () => {
    setChangingUsername(true);
    try {
      const account = await changeSyncUsername(usernameDraft);
      setUsername(account.profile?.username ?? '');
      setUsernameSheetVisible(false);
      toast.show({ title: 'Jméno změněné', variant: 'success' });
    } catch (error) {
      toast.show({
        title: 'Změna jména selhala',
        message: String(error),
        variant: 'error',
        durationMs: 5200,
      });
    } finally {
      setChangingUsername(false);
    }
  }, [toast, usernameDraft]);

  const handleOpenDeleteAccountPage = useCallback(async () => {
    try {
      const baseUrl = normalizeServerUrl(serverUrl || DEFAULT_SYNC_SERVER_URL);
      await Linking.openURL(`${baseUrl}/delete-account`);
    } catch (error) {
      toast.show({
        title: 'Odkaz',
        message: `Nepodařilo se otevřít stránku: ${String(error)}`,
        variant: 'error',
      });
    }
  }, [serverUrl, toast]);

  return (
    <Screen onRefresh={handleRefresh} refreshing={refreshing}>
      <View style={styles.identity}>
        <View style={styles.avatar}>
          <Text style={styles.avatarText}>{username ? username.charAt(0).toUpperCase() : '?'}</Text>
        </View>
        <View style={styles.identityCopy}>
          <Text style={styles.username} numberOfLines={1}>
            {username || 'Nepřihlášen'}
          </Text>
          <Text style={styles.email} numberOfLines={1}>
            {email || 'Bez e-mailu'}
          </Text>
        </View>
      </View>

      {authenticated ? (
        <ListGroup>
          <ListRow
            title="Publisher"
            value={verificationStatus === 'verified' ? 'Ověřený' : 'Čeká na ověření'}
            hideChevron
          />
          {sessionExpiresAt ? (
            <ListRow title="Session platí do" value={formatTimestamp(sessionExpiresAt)} hideChevron />
          ) : null}
        </ListGroup>
      ) : null}

      <SectionLabel>Přihlášení</SectionLabel>
      <ListGroup>
        <ListRow
          icon="profile"
          title="Změnit jméno"
          subtitle="Zobrazuje se u vašich cest a komentářů"
          onPress={handleOpenUsernameSheet}
          disabled={!authenticated}
        />
        {isGoogleAccount ? (
          <ListRow
            icon="lock"
            title="Přihlášení přes Google"
            subtitle="Účet nemá heslo, spravuje se u Googlu"
            hideChevron
            disabled
          />
        ) : (
          <ListRow
            icon="lock"
            title="Změnit heslo"
            subtitle="Po změně budete odhlášeni"
            onPress={() => setPasswordSheetVisible(true)}
            disabled={!authenticated}
          />
        )}
        <ListRow
          icon="profile"
          title={loggingOut ? 'Odhlašuji...' : 'Odhlásit se'}
          onPress={handleLogout}
          // Odhlášení je místní akce a musí jít vždy, když aplikace někoho
          // drží přihlášeného - i když to server zrovna nepotvrdil.
          disabled={!(authenticated || appAuthenticated) || loggingOut}
          hideChevron
        />
      </ListGroup>

      <SectionLabel>Odstranění účtu</SectionLabel>
      <ListGroup>
        <ListRow
          icon="trash"
          title="Odstranit účet"
          subtitle="Otevře veřejnou stránku serveru"
          onPress={handleOpenDeleteAccountPage}
          destructive
        />
      </ListGroup>
      <SectionHint>
        Odstranění je nevratné a smaže i serverová data. Lokální databáze v telefonu zůstane.
      </SectionHint>

      <BottomSheet
        visible={usernameSheetVisible}
        title="Změna jména"
        subtitle="Jméno uvidí ostatní u cest, které jste přidali, a u komentářů."
        onClose={() => setUsernameSheetVisible(false)}
        footer={
          <>
            <Button
              title="Zrušit"
              onPress={() => setUsernameSheetVisible(false)}
              variant="secondary"
              style={styles.footerButton}
            />
            <Button
              title={changingUsername ? 'Ukládám...' : 'Uložit'}
              onPress={handleChangeUsername}
              loading={changingUsername}
              disabled={!usernameDraft.trim() || usernameDraft.trim() === username}
              style={styles.footerButton}
            />
          </>
        }
      >
        <View>
          <Text style={styles.inputLabel}>Uživatelské jméno</Text>
          <TextInput
            style={styles.input}
            value={usernameDraft}
            onChangeText={setUsernameDraft}
            placeholder="Zadejte jméno"
            placeholderTextColor={colors.textMuted}
            maxLength={USERNAME_MAX_LENGTH}
            autoCapitalize="words"
            autoCorrect={false}
          />
        </View>
      </BottomSheet>

      <BottomSheet
        visible={passwordSheetVisible}
        title="Změna hesla"
        subtitle="Po úspěšné změně vás aplikace odhlásí."
        onClose={() => setPasswordSheetVisible(false)}
        footer={
          <>
            <Button
              title="Zrušit"
              onPress={() => setPasswordSheetVisible(false)}
              variant="secondary"
              style={styles.footerButton}
            />
            <Button
              title={changingPassword ? 'Měním...' : 'Změnit heslo'}
              onPress={handleChangePassword}
              loading={changingPassword}
              disabled={!currentPassword || !newPassword}
              style={styles.footerButton}
            />
          </>
        }
      >
        <View>
          <Text style={styles.inputLabel}>Současné heslo</Text>
          <TextInput
            style={styles.input}
            value={currentPassword}
            onChangeText={setCurrentPassword}
            placeholder="Zadejte současné heslo"
            placeholderTextColor={colors.textMuted}
            secureTextEntry
            autoCapitalize="none"
          />
        </View>
        <View>
          <Text style={styles.inputLabel}>Nové heslo</Text>
          <TextInput
            style={styles.input}
            value={newPassword}
            onChangeText={setNewPassword}
            placeholder="Zadejte nové heslo"
            placeholderTextColor={colors.textMuted}
            secureTextEntry
            autoCapitalize="none"
          />
        </View>
      </BottomSheet>
    </Screen>
  );
}

function createStyles(colors: AppColors) {
  return StyleSheet.create({
    identity: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.lg,
      backgroundColor: colors.surface,
      borderRadius: radius.card,
      borderWidth: 1,
      borderColor: colors.border,
      padding: spacing.lg,
    },
    avatar: {
      width: 56,
      height: 56,
      borderRadius: 28,
      backgroundColor: colors.primarySoft,
      alignItems: 'center',
      justifyContent: 'center',
    },
    avatarText: {
      fontSize: 22,
      fontWeight: '800',
      color: colors.primary,
    },
    identityCopy: {
      flex: 1,
    },
    username: {
      ...typography.cardTitle,
      color: colors.text,
    },
    email: {
      ...typography.caption,
      color: colors.textMuted,
      marginTop: 2,
    },
    footerButton: {
      flex: 1,
    },
    inputLabel: {
      ...typography.caption,
      fontWeight: '700',
      color: colors.text,
      marginBottom: spacing.sm,
    },
    input: {
      backgroundColor: colors.surfaceMuted,
      borderRadius: radius.control,
      borderWidth: 1,
      borderColor: colors.border,
      paddingHorizontal: spacing.lg,
      paddingVertical: spacing.md,
      fontSize: 15,
      color: colors.text,
    },
  });
}
