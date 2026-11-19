import React, { useCallback, useMemo, useState } from 'react';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import Constants from 'expo-constants';
import { refreshSyncSession } from '../database/syncRepository';
import { getSyncMode, SyncMode } from '../database/preferencesRepository';
import type { RootStackParamList } from '../navigation/AppNavigator';
import { useAppTheme, type ThemePreference } from '../theme';
import { Screen, SectionLabel } from '../components/Screen';
import { ListGroup, ListRow } from '../components/ListRow';
import { ReleaseNotesSheet } from '../components/ReleaseNotesSheet';
import { getCurrentReleaseNote } from '../services/releaseNotesService';

const APP_VERSION = Constants.expoConfig?.version || '1.0.0';

const THEME_LABELS: Record<ThemePreference, string> = {
  system: 'Podle systému',
  light: 'Světlý',
  dark: 'Tmavý',
};

/**
 * Rozcestník nastavení.
 *
 * Dřív byl všech sedm sekcí (včetně formuláře na změnu hesla a URL serveru)
 * naskládaných na jednom scrollu. Teď je každá oblast vlastní substránkou
 * a rozcestník ukazuje aktuální hodnotu vpravo u řádku.
 */
export function SettingsScreen() {
  const { themePreference, resolvedTheme } = useAppTheme();
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const [username, setUsername] = useState('');
  const [authenticated, setAuthenticated] = useState(false);
  const [syncMode, setSyncMode] = useState<SyncMode>('auto');
  const [releaseNotesVisible, setReleaseNotesVisible] = useState(false);

  // Novinky k aktuální verzi. Když pro ni žádné nejsou, řádek se nenabídne.
  const releaseNote = useMemo(() => getCurrentReleaseNote(), []);

  const loadOverview = useCallback(async () => {
    const [account, mode] = await Promise.all([refreshSyncSession(), getSyncMode()]);
    setUsername(account.profile?.username ?? '');
    setAuthenticated(account.isAuthenticated);
    setSyncMode(mode);
  }, []);

  useFocusEffect(
    useCallback(() => {
      loadOverview();
    }, [loadOverview])
  );

  return (
    <Screen>
      <SectionLabel>Aplikace</SectionLabel>
      <ListGroup>
        <ListRow
          icon={resolvedTheme === 'dark' ? 'moon' : 'sun'}
          title="Vzhled"
          value={THEME_LABELS[themePreference]}
          onPress={() => navigation.navigate('AppearanceSettings')}
        />
        <ListRow
          icon="sync"
          title="Synchronizace"
          value={syncMode === 'auto' ? 'Automatická' : 'Manuální'}
          onPress={() => navigation.navigate('SyncSettings')}
        />
      </ListGroup>

      <SectionLabel>Účet</SectionLabel>
      <ListGroup>
        <ListRow
          icon="profile"
          title="Účet a heslo"
          subtitle={authenticated ? username || 'Přihlášen' : 'Nepřihlášen'}
          onPress={() => navigation.navigate('AccountSettings')}
        />
        <ListRow
          icon="bell"
          title="Nastavení notifikací"
          subtitle="Typy zpráv a kanály doručení"
          onPress={() => navigation.navigate('NotificationPreferences')}
        />
      </ListGroup>

      <SectionLabel>Ostatní</SectionLabel>
      <ListGroup>
        <ListRow
          icon="warning"
          title="Nahlásit chybu nebo napsat zpětnou vazbu"
          subtitle="Co nefunguje, co chybí, co by šlo líp"
          onPress={() => navigation.navigate('Feedback')}
        />
        {releaseNote ? (
          <ListRow
            icon="bolt"
            title="Co je nového"
            subtitle={releaseNote.title}
            onPress={() => setReleaseNotesVisible(true)}
          />
        ) : null}
        <ListRow
          icon="info"
          title="O aplikaci"
          value={`v${APP_VERSION}`}
          onPress={() => navigation.navigate('About')}
        />
      </ListGroup>

      <ReleaseNotesSheet
        visible={releaseNotesVisible}
        note={releaseNote}
        onClose={() => setReleaseNotesVisible(false)}
      />
    </Screen>
  );
}
