import React, { useCallback, useState } from 'react';
import { Alert, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Screen, SectionHint, SectionLabel } from '../components/Screen';
import { ListGroup, ListRow } from '../components/ListRow';
import { BottomSheet } from '../components/BottomSheet';
import { Button } from '../components/Button';
import { EmptyState } from '../components/EmptyState';
import { SessionStrip } from '../components/SessionStrip';
import { useAreaMode } from '../context/AreaModeContext';
import {
  getSectorOverviewForArea,
  type SectorOverviewEntry,
} from '../database/sectorRepository';
import { getAreaOverview, type AreaOverviewEntry } from '../database/areaRepository';
import { calculateRunningMinutes, formatRunningTime } from '../utils/sessionTime';
import { formatRouteCount } from '../utils/plural';
import type { RootStackParamList } from '../navigation/AppNavigator';
import { AppColors, useThemedStyles } from '../theme';
import { spacing, typography } from '../theme/tokens';
import { useToast } from '../ui/toast';

/**
 * Rozcestník oblasti - obrazovka, která v aplikaci celou dobu chyběla.
 *
 * Do téhle změny neexistoval způsob, jak se podívat „co je v téhle oblasti":
 * klepnutí na oblast kdekoli v aplikaci vedlo na editační formulář, breadcrumb
 * v detailu cesty byl mrtvý text a „co je v sektoru X" se dalo zjistit jen
 * jako vedlejší efekt filtru. Odtud se naopak jde všude: na sektory, na cesty
 * a na zakládání nové cesty, která si oblast i sektor předvyplní.
 *
 * Řádky sektorů ukazují jmenovatele („5 z 12 vylezeno"), protože pod skalami
 * je nejčastější otázka „kde tu ještě něco mám", ne „jak se ten sektor jmenuje".
 */
export function AreaHubScreen() {
  const styles = useThemedStyles(createStyles);
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const toast = useToast();
  const {
    areaId,
    areaName,
    session,
    sessionInArea,
    sessionPromptVisible,
    startSessionHere,
    skipSessionPrompt,
    endSession,
    refresh,
  } = useAreaMode();

  const [overview, setOverview] = useState<AreaOverviewEntry | null>(null);
  const [sectors, setSectors] = useState<SectorOverviewEntry[]>([]);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    if (!areaId) {
      setOverview(null);
      setSectors([]);
      return;
    }

    const [areaOverview, sectorOverview] = await Promise.all([
      getAreaOverview(areaId),
      getSectorOverviewForArea(areaId),
    ]);
    setOverview(areaOverview);
    setSectors(sectorOverview);
  }, [areaId]);

  useFocusEffect(
    useCallback(() => {
      void load();
      // Doba běhu session se přepočítá při každém příchodu na obrazovku.
      // Netiká sama - pod skalami se obrazovka střídá dost často a tikající
      // text by jen budil displej.
      void refresh();
    }, [load, refresh])
  );

  const handleRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await Promise.all([load(), refresh()]);
    } finally {
      setRefreshing(false);
    }
  }, [load, refresh]);

  const handleStartSession = useCallback(async () => {
    try {
      await startSessionHere();
      toast.show({ title: 'Session spuštěna', message: areaName ?? '' });
    } catch (error) {
      Alert.alert('Chyba', `Session se nepodařilo spustit: ${error}`);
    }
  }, [areaName, startSessionHere, toast]);

  const handleEndSession = useCallback(() => {
    Alert.alert('Ukončit session?', 'Zapsané výstupy zůstanou v deníku.', [
      { text: 'Zpět', style: 'cancel' },
      {
        text: 'Ukončit',
        style: 'destructive',
        onPress: () => {
          void (async () => {
            try {
              await endSession();
              toast.show({ title: 'Session ukončena' });
            } catch (error) {
              Alert.alert('Chyba', `Session se nepodařilo ukončit: ${error}`);
            }
          })();
        },
      },
    ]);
  }, [endSession, toast]);

  if (!areaId || !areaName) {
    return (
      <Screen>
        <EmptyState
          icon="pin"
          title="Žádná oblast"
          description="Vyberte oblast v seznamu a appka se na ni přepne."
        />
      </Screen>
    );
  }

  const runningLabel =
    sessionInArea && session ? formatRunningTime(calculateRunningMinutes(session.started_at)) : null;

  return (
    <View style={styles.container}>
      <SessionStrip
        areaName={areaName}
        runningLabel={runningLabel}
        ascentCount={sessionInArea && session ? session.ascentCount : 0}
        onEndSession={sessionInArea ? handleEndSession : undefined}
        onStartSession={sessionInArea ? undefined : handleStartSession}
      />

      <Screen onRefresh={handleRefresh} refreshing={refreshing}>
        {overview ? (
          <View style={styles.summaryRow}>
            <Text style={styles.summaryText}>
              {formatRouteCount(overview.routeCount)}
              {overview.routeCount > 0 ? ` · ${overview.climbedCount} vylezeno` : ''}
            </Text>
          </View>
        ) : null}

        <SectionLabel>Sektory</SectionLabel>
        {sectors.length > 0 ? (
          <ListGroup>
            {sectors.map((sector) => (
              <ListRow
                key={sector.sectorId ?? 'no-sector'}
                icon="boulder"
                title={sector.sectorName}
                subtitle={buildSectorSubtitle(sector)}
                value={sector.routeCount > 0 ? `${sector.climbedCount}/${sector.routeCount}` : undefined}
                onPress={() =>
                  navigation.navigate('RouteList', {
                    areaId,
                    areaName,
                    sectorId: sector.sectorId,
                    sectorName: sector.sectorName,
                    cragId: sector.cragId,
                  })
                }
              />
            ))}
          </ListGroup>
        ) : (
          <>
            <ListGroup>
              <ListRow
                icon="info"
                title="Oblast nemá sektory"
                subtitle="Cesty jsou vedené přímo pod oblastí."
                hideChevron
              />
            </ListGroup>
            <SectionHint>
              Sektor se založí při zakládání cesty - v kroku „Lokace" je u skály i sektoru řádek
              „Nová".
            </SectionHint>
          </>
        )}

        <SectionLabel>Cesty</SectionLabel>
        <ListGroup>
          <ListRow
            icon="routes"
            title="Všechny cesty v oblasti"
            subtitle="Vlastní i veřejné z katalogu"
            value={overview ? String(overview.routeCount) : undefined}
            onPress={() => navigation.navigate('RouteList', { areaId, areaName })}
          />
          <ListRow
            icon="plus"
            title="Nová cesta"
            subtitle={`Oblast ${areaName} se předvyplní`}
            onPress={() => navigation.navigate('AddRoute', { areaId })}
          />
        </ListGroup>

        <SectionLabel>Oblast</SectionLabel>
        <ListGroup>
          <ListRow
            icon="download"
            title="Offline balíček a fotky"
            subtitle="Předstáhne data a fotky pro místo bez signálu"
            onPress={() => {
              if (!overview) {
                return;
              }
              // `watched` se v detailu dopočítá sám ze serveru, takže sem
              // stačí výchozí hodnota - nemá smysl kvůli ní blokovat navigaci
              // síťovým dotazem.
              navigation.navigate('CatalogAreaDetail', {
                area: {
                  id: overview.area.id,
                  name: overview.area.name,
                  type: overview.area.type,
                  routeCount: overview.routeCount,
                },
                watched: false,
              });
            }}
          />
          <ListRow
            icon="pencil"
            title="Upravit oblast"
            subtitle="Název, typ, souřadnice a náhled"
            onPress={() => navigation.navigate('AddArea', { areaId })}
          />
        </ListGroup>
      </Screen>

      <BottomSheet
        visible={sessionPromptVisible}
        title={`Lezeš v ${areaName}?`}
        subtitle="Se spuštěnou session se výstupy řadí pod jedno lezení a appka ti sama připomene, že ji máš ukončit."
        onClose={() => void skipSessionPrompt()}
        footer={
          <>
            <Button
              title="Jen se rozhlédnu"
              variant="secondary"
              onPress={() => void skipSessionPrompt()}
              style={styles.footerButton}
            />
            <Button
              title="Spustit session"
              onPress={() => void handleStartSession()}
              style={styles.footerButton}
            />
          </>
        }
      >
        <Text style={styles.promptBody}>
          Session se dá spustit i později jedním klepnutím v pásu nahoře.
        </Text>
      </BottomSheet>
    </View>
  );
}

/** Popisek pod jménem sektoru: nadřazená skála a kolik v něm zbývá. */
function buildSectorSubtitle(sector: SectorOverviewEntry): string {
  const parts: string[] = [];
  if (sector.cragName) {
    parts.push(sector.cragName);
  }

  if (sector.routeCount === 0) {
    parts.push('Zatím bez cest');
  } else {
    const remaining = sector.routeCount - sector.climbedCount;
    parts.push(remaining > 0 ? `${remaining} nevylezeno` : 'Všechno vylezeno');
  }

  return parts.join(' · ');
}

function createStyles(colors: AppColors) {
  return StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: colors.background,
    },
    summaryRow: {
      marginTop: -spacing.xs,
    },
    summaryText: {
      ...typography.caption,
      color: colors.textMuted,
    },
    promptBody: {
      ...typography.body,
      color: colors.textMuted,
      lineHeight: 20,
    },
    footerButton: {
      flex: 1,
    },
  });
}
