import React, { useState } from 'react';
import { Alert } from 'react-native';
import * as Location from 'expo-location';
import { FormField } from './Form';
import { ListGroup, ListRow } from './ListRow';

interface Props {
  latitude: number | null;
  longitude: number | null;
  onLocationChange: (lat: number, lng: number) => void;
  onLocationClear: () => void;
}

export function LocationPicker({ latitude, longitude, onLocationChange, onLocationClear }: Props) {
  const [loading, setLoading] = useState(false);

  const getCurrentLocation = async () => {
    setLoading(true);
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== 'granted') {
        Alert.alert('Oprávnění', 'Pro získání polohy je potřeba oprávnění k lokaci.');
        return;
      }
      const location = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
      onLocationChange(location.coords.latitude, location.coords.longitude);
    } catch {
      Alert.alert('Chyba', 'Nepodařilo se získat polohu.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <FormField label="Lokace">
      {latitude !== null && longitude !== null ? (
        <ListGroup>
          <ListRow
            icon="pin"
            title={`${latitude.toFixed(6)}, ${longitude.toFixed(6)}`}
            subtitle="Přesná poloha cesty"
          />
          <ListRow icon="trash" title="Odebrat" onPress={onLocationClear} destructive hideChevron />
        </ListGroup>
      ) : (
        <ListGroup>
          <ListRow
            icon="pin"
            title={loading ? 'Získávám polohu...' : 'Použít aktuální polohu'}
            onPress={getCurrentLocation}
            disabled={loading}
            hideChevron
          />
        </ListGroup>
      )}
    </FormField>
  );
}
