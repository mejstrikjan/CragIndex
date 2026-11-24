import React, { useCallback, useEffect, useState } from 'react';
import { NavigationContainer, NavigatorScreenParams } from '@react-navigation/native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { ActivityIndicator, View, Platform } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useSyncAuth } from '../auth/SyncAuthContext';
import { useAreaMode } from '../context/AreaModeContext';
import { useAppTheme } from '../theme';
import { elevation } from '../theme/tokens';
import { TabBarIcon } from '../components/TabBarIcon';
import { GlobalSessionBar } from '../components/GlobalSessionBar';
import { useToast } from '../ui/toast';
import { countUnreadModerationNotifications } from '../database/moderationNotificationRepository';
import { PublicCatalogAreaSummary, PublicRouteBundle } from '../types';

import { AreasScreen } from '../screens/AreasScreen';
import { RouteCatalogScreen } from '../screens/RouteCatalogScreen';
import { AreaHubScreen } from '../screens/AreaHubScreen';
import { RouteListScreen } from '../screens/RouteListScreen';
import { AddRouteScreen } from '../screens/AddRouteScreen';
import { RouteDetailScreen } from '../screens/RouteDetailScreen';
import { MapScreen } from '../screens/MapScreen';
import { ProfileScreen } from '../screens/ProfileScreen';
import { LogbookScreen } from '../screens/LogbookScreen';
import { AddAscentScreen } from '../screens/AddAscentScreen';
import { AddAreaScreen } from '../screens/AddAreaScreen';
import { CatalogRouteDetailScreen } from '../screens/CatalogRouteDetailScreen';
import { CatalogAreasScreen } from '../screens/CatalogAreasScreen';
import { CatalogAreaDetailScreen } from '../screens/CatalogAreaDetailScreen';
import { AuthScreen } from '../screens/AuthScreen';
import { NotificationsScreen } from '../screens/NotificationsScreen';
import { NotificationPreferencesScreen } from '../screens/NotificationPreferencesScreen';
import { WatchlistScreen } from '../screens/WatchlistScreen';
import { SettingsScreen } from '../screens/SettingsScreen';
import { StatsScreen } from '../screens/StatsScreen';
import { SessionHistoryScreen } from '../screens/SessionHistoryScreen';
import { PublishingScreen } from '../screens/PublishingScreen';
import { AppearanceSettingsScreen } from '../screens/settings/AppearanceSettingsScreen';
import { SyncSettingsScreen } from '../screens/settings/SyncSettingsScreen';
import { AccountSettingsScreen } from '../screens/settings/AccountSettingsScreen';
import { AboutScreen } from '../screens/settings/AboutScreen';
import { FeedbackScreen } from '../screens/FeedbackScreen';
import { useModerator } from '../context/ModeratorContext';
import { ModerationScreen } from '../screens/ModerationScreen';
import { ModerationSubmissionsScreen } from '../screens/ModerationSubmissionsScreen';
import { ModerationReportsScreen } from '../screens/ModerationReportsScreen';
import { ModerationFeedbackScreen } from '../screens/ModerationFeedbackScreen';
import { ModerationPublishersScreen } from '../screens/ModerationPublishersScreen';
import { ModerationBroadcastScreen } from '../screens/ModerationBroadcastScreen';
import { InboxHeaderButton } from '../components/InboxHeaderButton';

export type RootStackParamList = {
  Auth: undefined;
  MainTabs: NavigatorScreenParams<TabParamList> | undefined;
  AddRoute:
    | {
        routeId?: string;
        returnToRouteDetail?: boolean;
        /** Předvyplnění lokace, když cesta vzniká z rozcestníku oblasti. */
        areaId?: string;
        cragId?: string;
        sectorId?: string;
      }
    | undefined;
  AddArea: { areaId?: string } | undefined;
  RouteDetail: { routeId: string };
  /**
   * Seznam cest v oblasti nebo sektoru.
   *
   * `sectorName` rozhoduje, jestli jde o sektor: když chybí, je to celá
   * oblast. `sectorId: null` je bucket „Bez sektoru".
   */
  RouteList: {
    areaId: string;
    areaName: string;
    sectorId?: string | null;
    sectorName?: string;
    /** Skála sektoru, aby se nová cesta předvyplnila celou hierarchií. */
    cragId?: string | null;
  };
  AddAscent: { routeId: string; ascentId?: string };
  CatalogRouteDetail: { bundle: PublicRouteBundle; downloaded: boolean };
  CatalogAreas: { areas: PublicCatalogAreaSummary[]; watchedAreaIds: string[] };
  CatalogAreaDetail: { area: PublicCatalogAreaSummary; watched: boolean };
  /**
   * Veřejný katalog napříč oblastmi.
   *
   * Přestal být záložkou (byl to vizuální klon seznamu cest), ale zůstává
   * dosažitelný ze seznamu oblastí - je to jediné místo, kde se dá hledat
   * ve veřejných cestách i v oblastech, které uživatel ještě nemá u sebe.
   */
  RouteCatalog: undefined;
  /** Moderace. Dostupná jen účtům s moderátorskou rolí. */
  Moderation: undefined;
  ModerationSubmissions: undefined;
  ModerationReports: undefined;
  ModerationFeedback: undefined;
  ModerationPublishers: undefined;
  ModerationBroadcast: undefined;
  Notifications: undefined;
  NotificationPreferences: undefined;
  Watchlist: undefined;
  Stats: undefined;
  SessionHistory: undefined;
  Publishing: undefined;
  Settings: undefined;
  AppearanceSettings: undefined;
  SyncSettings: undefined;
  AccountSettings: undefined;
  Feedback: undefined;
  About: undefined;
};

export type TabParamList = {
  Areas: undefined;
  Logbook: undefined;
  Map: undefined;
  Profile: undefined;
  /** Jen v režimu oblasti. */
  AreaHub: undefined;
  /** Jen v režimu oblasti - klepnutí režim opustí, obrazovka se nikdy nevykreslí. */
  LeaveArea: undefined;
  /** Jen v admin režimu. */
  AdminQueue: undefined;
  AdminReports: undefined;
  AdminHub: undefined;
};

const Stack = createNativeStackNavigator<RootStackParamList>();
const Tab = createBottomTabNavigator<TabParamList>();

function MainTabs() {
  const { colors } = useAppTheme();
  const insets = useSafeAreaInsets();
  const { adminMode } = useModerator();
  const areaMode = useAreaMode();
  const toast = useToast();
  const [unreadNotifications, setUnreadNotifications] = useState(0);

  const loadNotificationBadge = useCallback(async () => {
    try {
      const count = await countUnreadModerationNotifications();
      setUnreadNotifications(count);
    } catch {
      setUnreadNotifications(0);
    }
  }, []);

  useEffect(() => {
    loadNotificationBadge();
    const interval = setInterval(loadNotificationBadge, 30000);
    return () => clearInterval(interval);
  }, [loadNotificationBadge]);

  const androidMinPadding = Platform.OS === 'android' ? 20 : 0;
  const bottomPadding = Math.max(insets.bottom, androidMinPadding);
  const tabBarHeight = 60 + bottomPadding;

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      {/*
        Pás stojí nad záložkovou navigací, takže je vidět na všech záložkách
        včetně Deníku, Mapy i Profilu a nezmizí odchodem z oblasti.
      */}
      <GlobalSessionBar />
      <Tab.Navigator
        screenOptions={({ route }) => ({
        tabBarIcon: ({ focused }) => (
          <TabBarIcon
            name={route.name}
            focused={focused}
            badge={route.name === 'Profile' ? unreadNotifications : undefined}
          />
        ),
        tabBarStyle: {
          backgroundColor: colors.surface,
          borderTopColor: colors.border,
          borderTopWidth: 1,
          height: tabBarHeight,
          paddingTop: 8,
          paddingBottom: bottomPadding,
          ...elevation(colors.cardShadow, 'overlay'),
        },
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.textMuted,
        tabBarLabelStyle: {
          fontSize: 11,
          fontWeight: '600',
          marginTop: 2,
        },
        headerStyle: { backgroundColor: colors.surfaceDark },
        headerTintColor: colors.textOnDark,
        headerTitleStyle: { fontWeight: '700', fontSize: 17 },
        // Horní bezpečnou zónu si bere pás session, hlavička ji nesmí přidat znovu.
        headerStatusBarHeight: areaMode.session ? 0 : undefined,
        // Schránka je dosažitelná z každé záložky, ne schovaná v profilu.
        headerRight: () => <InboxHeaderButton />,
      })}
    >
      {areaMode.areaId ? (
        <>
          <Tab.Screen
            name="AreaHub"
            component={AreaHubScreen}
            options={{ title: areaMode.areaName ?? 'Oblast' }}
          />
          <Tab.Screen name="Logbook" component={LogbookScreen} options={{ title: 'Deník' }} />
          <Tab.Screen
            name="LeaveArea"
            component={AreaHubScreen}
            options={{ title: 'Opustit' }}
            listeners={{
              // Není to obrazovka, ale akce. Proto se přechod zruší a jen se
              // opustí režim - lišta se tím sama vrátí do normální podoby.
              //
              // Opuštění oblasti NEUKONČUJE session. Běží dál a je vidět
              // v pásu nad aplikací; ukončuje se jen tlačítkem v něm, a to
              // s potvrzením. Kdyby odchod z oblasti session zavíral, přišel
              // by uživatel o rozepsané lezení jedním klepnutím vedle.
              tabPress: (event) => {
                event.preventDefault();
                void (async () => {
                  const sessionStillRunning = await areaMode.leaveArea();
                  if (sessionStillRunning) {
                    toast.show({
                      title: 'Odešel jsi z oblasti',
                      message: 'Session běží dál, ukončíš ji v pásu nahoře.',
                    });
                  }
                })();
              },
            }}
          />
        </>
      ) : adminMode ? (
        /*
          Admin režim má vlastní lištu, ne další položku v té uživatelské.
          Moderování a vlastní lezení jsou dvě různé činnosti a míchat je do
          jedné navigace znamená, že si v obou překáží. Zpátky se přepíná
          v profilu, který zůstává i tady - jinak by z režimu nevedla cesta
          ven.

          Režim oblasti se testuje dřív schválně: kdo stojí pod skalami,
          nepotřebuje frontu návrhů, i kdyby měl režim zapnutý.
        */
        <>
          <Tab.Screen
            name="AdminQueue"
            component={ModerationSubmissionsScreen}
            options={{ title: 'Fronta' }}
          />
          <Tab.Screen
            name="AdminReports"
            component={ModerationReportsScreen}
            options={{ title: 'Reporty' }}
          />
          <Tab.Screen name="AdminHub" component={ModerationScreen} options={{ title: 'Moderace' }} />
          <Tab.Screen name="Profile" component={ProfileScreen} options={{ title: 'Profil' }} />
        </>
      ) : (
        <>
          <Tab.Screen name="Areas" component={AreasScreen} options={{ title: 'Oblasti' }} />
          <Tab.Screen name="Logbook" component={LogbookScreen} options={{ title: 'Deník' }} />
          <Tab.Screen name="Map" component={MapScreen} options={{ title: 'Mapa', headerShown: false }} />
          <Tab.Screen name="Profile" component={ProfileScreen} options={{ title: 'Profil' }} />
        </>
      )}
      </Tab.Navigator>
    </View>
  );
}

export function AppNavigator() {
  const { colors, navigationTheme } = useAppTheme();
  const { isAuthenticated, isBootstrapping } = useSyncAuth();

  if (isBootstrapping) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.background }}>
        <ActivityIndicator size="small" color={colors.primary} />
      </View>
    );
  }

  return (
    <NavigationContainer theme={navigationTheme}>
      <Stack.Navigator
        screenOptions={{
          headerStyle: { backgroundColor: colors.surfaceDark },
          headerTintColor: colors.textOnDark,
          headerTitleStyle: { fontWeight: '700' },
        }}
      >
        {isAuthenticated ? (
          <>
            <Stack.Screen name="MainTabs" component={MainTabs} options={{ headerShown: false }} />

            <Stack.Screen
              name="AddRoute"
              component={AddRouteScreen}
              options={({ route }) => ({
                title: route.params?.routeId ? 'Upravit cestu' : 'Nová cesta',
              })}
            />
            <Stack.Screen
              name="AddArea"
              component={AddAreaScreen}
              options={({ route }) => ({
                title: route.params?.areaId ? 'Upravit oblast' : 'Nová oblast',
              })}
            />
            <Stack.Screen
              name="RouteList"
              component={RouteListScreen}
              options={({ route }) => ({
                title: route.params.sectorName ?? route.params.areaName,
              })}
            />
            <Stack.Screen name="RouteDetail" component={RouteDetailScreen} options={{ title: 'Detail cesty' }} />
            <Stack.Screen
              name="AddAscent"
              component={AddAscentScreen}
              options={({ route }) => ({
                title: route.params?.ascentId ? 'Upravit výstup' : 'Zaznamenat výstup',
              })}
            />

            {/* Katalog */}
            <Stack.Screen
              name="RouteCatalog"
              component={RouteCatalogScreen}
              options={{ title: 'Veřejný katalog' }}
            />
            <Stack.Screen
              name="CatalogRouteDetail"
              component={CatalogRouteDetailScreen}
              options={{ title: 'Veřejná cesta' }}
            />
            <Stack.Screen
              name="CatalogAreaDetail"
              component={CatalogAreaDetailScreen}
              options={{ title: 'Detail oblasti' }}
            />
            <Stack.Screen
              name="CatalogAreas"
              component={CatalogAreasScreen}
              options={{ title: 'Sledované oblasti' }}
            />

            {/* Substránky profilu */}
            <Stack.Screen name="Stats" component={StatsScreen} options={{ title: 'Statistiky' }} />
            <Stack.Screen
              name="SessionHistory"
              component={SessionHistoryScreen}
              options={{ title: 'Historie session' }}
            />
            <Stack.Screen
              name="Publishing"
              component={PublishingScreen}
              options={{ title: 'Zveřejňování' }}
            />
            {/* Moderace */}
            <Stack.Screen name="Moderation" component={ModerationScreen} options={{ title: 'Moderace' }} />
            <Stack.Screen
              name="ModerationSubmissions"
              component={ModerationSubmissionsScreen}
              options={{ title: 'Návrhy na zveřejnění' }}
            />
            <Stack.Screen
              name="ModerationReports"
              component={ModerationReportsScreen}
              options={{ title: 'Reporty cest' }}
            />
            <Stack.Screen
              name="ModerationFeedback"
              component={ModerationFeedbackScreen}
              options={{ title: 'Zpětná vazba' }}
            />
            <Stack.Screen
              name="ModerationPublishers"
              component={ModerationPublishersScreen}
              options={{ title: 'Ověření publisheři' }}
            />
            <Stack.Screen
              name="ModerationBroadcast"
              component={ModerationBroadcastScreen}
              options={{ title: 'Zprávy uživatelům' }}
            />
            <Stack.Screen name="Notifications" component={NotificationsScreen} options={{ title: 'Schránka' }} />
            <Stack.Screen name="Watchlist" component={WatchlistScreen} options={{ title: 'Sledované' }} />

            {/* Nastavení a jeho substránky */}
            <Stack.Screen name="Settings" component={SettingsScreen} options={{ title: 'Nastavení' }} />
            <Stack.Screen
              name="Feedback"
              component={FeedbackScreen}
              options={{ title: 'Nahlásit chybu' }}
            />
            <Stack.Screen
              name="AppearanceSettings"
              component={AppearanceSettingsScreen}
              options={{ title: 'Vzhled' }}
            />
            <Stack.Screen
              name="SyncSettings"
              component={SyncSettingsScreen}
              options={{ title: 'Synchronizace' }}
            />
            <Stack.Screen
              name="AccountSettings"
              component={AccountSettingsScreen}
              options={{ title: 'Účet a heslo' }}
            />
            <Stack.Screen
              name="NotificationPreferences"
              component={NotificationPreferencesScreen}
              options={{ title: 'Nastavení notifikací' }}
            />
            <Stack.Screen name="About" component={AboutScreen} options={{ title: 'O aplikaci' }} />
          </>
        ) : (
          <Stack.Screen name="Auth" component={AuthScreen} options={{ headerShown: false }} />
        )}
      </Stack.Navigator>
    </NavigationContainer>
  );
}
