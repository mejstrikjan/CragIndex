import React, { useCallback, useEffect, useState } from 'react';
import { NavigationContainer, NavigatorScreenParams } from '@react-navigation/native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { ActivityIndicator, View, Platform } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useSyncAuth } from '../auth/SyncAuthContext';
import { useAppTheme } from '../theme';
import { elevation } from '../theme/tokens';
import { TabBarIcon } from '../components/TabBarIcon';
import { countUnreadModerationNotifications } from '../database/moderationNotificationRepository';
import { PublicCatalogAreaSummary, PublicRouteBundle } from '../types';

import { HomeScreen } from '../screens/HomeScreen';
import { AddRouteScreen } from '../screens/AddRouteScreen';
import { RouteDetailScreen } from '../screens/RouteDetailScreen';
import { MapScreen } from '../screens/MapScreen';
import { ProfileScreen } from '../screens/ProfileScreen';
import { LogbookScreen } from '../screens/LogbookScreen';
import { AddAscentScreen } from '../screens/AddAscentScreen';
import { AddAreaScreen } from '../screens/AddAreaScreen';
import { RouteCatalogScreen } from '../screens/RouteCatalogScreen';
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

export type RootStackParamList = {
  Auth: undefined;
  MainTabs: NavigatorScreenParams<TabParamList> | undefined;
  AddRoute: { routeId?: string; returnToRouteDetail?: boolean } | undefined;
  AddArea: { areaId?: string } | undefined;
  RouteDetail: { routeId: string };
  AddAscent: { routeId: string; ascentId?: string };
  CatalogRouteDetail: { bundle: PublicRouteBundle; downloaded: boolean };
  CatalogAreas: { areas: PublicCatalogAreaSummary[]; watchedAreaIds: string[] };
  CatalogAreaDetail: { area: PublicCatalogAreaSummary; watched: boolean };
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
  Home: undefined;
  Logbook: undefined;
  Map: undefined;
  Catalog: undefined;
  Profile: undefined;
};

const Stack = createNativeStackNavigator<RootStackParamList>();
const Tab = createBottomTabNavigator<TabParamList>();

function MainTabs() {
  const { colors } = useAppTheme();
  const insets = useSafeAreaInsets();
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
      })}
    >
      <Tab.Screen name="Home" component={HomeScreen} options={{ title: 'Cesty' }} />
      <Tab.Screen name="Logbook" component={LogbookScreen} options={{ title: 'Deník' }} />
      <Tab.Screen name="Map" component={MapScreen} options={{ title: 'Mapa', headerShown: false }} />
      <Tab.Screen name="Catalog" component={RouteCatalogScreen} options={{ title: 'Katalog' }} />
      <Tab.Screen name="Profile" component={ProfileScreen} options={{ title: 'Profil' }} />
    </Tab.Navigator>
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
            <Stack.Screen name="Notifications" component={NotificationsScreen} options={{ title: 'Notifikace' }} />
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
