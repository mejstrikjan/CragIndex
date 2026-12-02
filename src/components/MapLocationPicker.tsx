import React, { useMemo, useState } from 'react';
import { Alert, StyleSheet, Text } from 'react-native';
import * as Location from 'expo-location';
import { MapyWebView } from './MapyWebView';
import { hasMapyApiKey } from '../config/mapy';
import { AppColors, useThemedStyles } from '../theme';
import { spacing, typography } from '../theme/tokens';
import { FormField } from './Form';
import { ListGroup, ListRow } from './ListRow';

interface Props {
  latitude: number | null;
  longitude: number | null;
  onLocationChange: (lat: number, lng: number) => void;
  onLocationClear: () => void;
  onInteractionChange?: (interacting: boolean) => void;
}

type Region = {
  latitude: number;
  longitude: number;
  latitudeDelta: number;
  longitudeDelta: number;
};

const DEFAULT_REGION: Region = {
  latitude: 49.8175,
  longitude: 15.473,
  latitudeDelta: 2.4,
  longitudeDelta: 2.4,
};

export function MapLocationPicker({
  latitude,
  longitude,
  onLocationChange,
  onLocationClear,
  onInteractionChange,
}: Props) {
  const [loadingCurrentLocation, setLoadingCurrentLocation] = useState(false);
  const styles = useThemedStyles(createStyles);

  const region = useMemo<Region>(() => {
    if (latitude === null || longitude === null) {
      return DEFAULT_REGION;
    }

    return {
      latitude,
      longitude,
      latitudeDelta: 0.15,
      longitudeDelta: 0.15,
    };
  }, [latitude, longitude]);

  const handleUseCurrentLocation = async () => {
    setLoadingCurrentLocation(true);
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== 'granted') {
        Alert.alert('Oprávnění', 'Pro získání polohy je potřeba oprávnění k lokaci.');
        return;
      }

      const location = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
      onLocationChange(location.coords.latitude, location.coords.longitude);
    } catch {
      Alert.alert('Chyba', 'Nepodařilo se získat aktuální polohu.');
    } finally {
      setLoadingCurrentLocation(false);
    }
  };

  return (
    <FormField label="Poloha oblasti na mapě">
      <Text style={styles.caption}>Klepnutím do mapy nastavíte bublinu oblasti.</Text>

      <MapyWebView
        mode="picker"
        height={220}
        centerLatitude={region.latitude}
        centerLongitude={region.longitude}
        zoom={latitude !== null && longitude !== null ? 13 : 7}
        markers={[]}
        selectedLatitude={latitude}
        selectedLongitude={longitude}
        emptyStateTitle="Chybí Mapy.com API klíč"
        emptyStateText="Přidejte EXPO_PUBLIC_MAPY_API_KEY do .env.local. Do té doby lze použít aktuální lokaci tlačítkem níže."
        onSelectLocation={onLocationChange}
        onMapError={(message) => Alert.alert('Výběr polohy', message)}
        onInteractionChange={onInteractionChange}
      />

      <ListGroup>
        <ListRow
          icon="pin"
          title={loadingCurrentLocation ? 'Získávám polohu...' : 'Použít aktuální polohu'}
          subtitle={
            latitude !== null && longitude !== null
              ? `${latitude.toFixed(6)}, ${longitude.toFixed(6)}`
              : 'Oblast zatím nemá uloženou polohu.'
          }
          onPress={handleUseCurrentLocation}
          disabled={loadingCurrentLocation}
          hideChevron
        />
        {latitude !== null && longitude !== null ? (
          <ListRow
            icon="trash"
            title="Vymazat polohu"
            onPress={onLocationClear}
            destructive
            hideChevron
          />
        ) : null}
      </ListGroup>

      {!hasMapyApiKey() ? (
        <Text style={styles.caption}>
          Doporučení: v Mapy.com omezte klíč podle User-Agent a povolte jen potřebné služby.
        </Text>
      ) : null}
    </FormField>
  );
}

function createStyles(colors: AppColors) {
  return StyleSheet.create({
    caption: {
      ...typography.caption,
      color: colors.textMuted,
      marginHorizontal: spacing.xs,
    },
  });
}
