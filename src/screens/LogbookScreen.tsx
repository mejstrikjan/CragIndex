import React, { useState, useCallback, useEffect, useRef } from 'react';
import { Alert, View, Text, SectionList, StyleSheet, TouchableOpacity, Modal, Keyboard, ScrollView, RefreshControl, Share } from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { captureRef } from 'react-native-view-shot';
import * as Sharing from 'expo-sharing';
import { Ascent, ClimbingRoute, IndoorColor, RouteType } from '../types';
import { getAllAscents } from '../database/ascentRepository';
import { getAllRoutes } from '../database/routeRepository';
import { endActiveSession, getActiveSessionSummary, getSessionAnalytics, getSuggestedSessionName, SessionAnalytics, SessionSummary, startSession, updateSession } from '../database/sessionRepository';
import { AscentRow } from '../components/AscentRow';
import { AscentStyleMark } from '../components/AscentStyleMark';
import { FormField, TextField } from '../components/Form';
import { StatGrid } from '../components/StatGrid';
import { HoldTile } from '../components/HoldTile';
import { GroupedItem, ListGroup } from '../components/ListRow';
import { SectionLabel } from '../components/Screen';
import { formatAscentCount } from '../utils/plural';
import { BottomSheet } from '../components/BottomSheet';
import { Button } from '../components/Button';
import { EmptyState } from '../components/EmptyState';
import { Icon } from '../components/Icon';
import type { RootStackParamList } from '../navigation/AppNavigator';
import { AppColors, useAppTheme, useThemedStyles } from '../theme';
import { elevation, hitSlop, radius, spacing, typography } from '../theme/tokens';
import { formatStoredDate } from '../utils/date';
import { syncSessionIdleReminder } from '../services/sessionGuardService';
import { useAreaMode } from '../context/AreaModeContext';
import {
  describeNearestArea,
  findNearestAreas,
  type NearestArea,
} from '../services/nearestAreaService';
import { getAllAreas } from '../database/areaRepository';
import { Chip, ChipRow } from '../components/Chip';

interface AscentWithRoute extends Ascent {
  routeName: string;
  routeGrade: string;
  routeType: RouteType | null;
  routeIndoorColor: IndoorColor | null;
}

interface LogbookSection {
  title: string;
  dateKey: string;
  data: AscentWithRoute[];
}

export function LogbookScreen() {
  const { colors } = useAppTheme();
  const styles = useThemedStyles(createStyles);
  const { enterArea, refresh: refreshAreaMode } = useAreaMode();
  const [ascents, setAscents] = useState<AscentWithRoute[]>([]);
  const [activeSession, setActiveSession] = useState<SessionSummary | null>(null);
  const [sessionModalVisible, setSessionModalVisible] = useState(false);
  const [newSessionName, setNewSessionName] = useState('');
  const [newSessionNotes, setNewSessionNotes] = useState('');
  const [suggestedSessionName, setSuggestedSessionName] = useState('');
  const [sessionModalMode, setSessionModalMode] = useState<'create' | 'edit'>('create');
  const [sessionAreaId, setSessionAreaId] = useState<string | null>(null);
  const [areaOptions, setAreaOptions] = useState<Array<{ id: string; name: string }>>([]);
  const [nearestAreas, setNearestAreas] = useState<NearestArea[]>([]);
  const [locating, setLocating] = useState(false);
  const [locationHint, setLocationHint] = useState('');
  const [endedSessionSummary, setEndedSessionSummary] = useState<SessionAnalytics | null>(null);
  const [sessionSummaryVisible, setSessionSummaryVisible] = useState(false);
  const [quickAddRoutes, setQuickAddRoutes] = useState<ClimbingRoute[]>([]);
  const [refreshing, setRefreshing] = useState(false);
  const [sessionDuration, setSessionDuration] = useState<string>('00:00:00');
  const [isExporting, setIsExporting] = useState(false);
  const summaryCardRef = useRef<View>(null);
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();

  useFocusEffect(
    useCallback(() => {
      loadData();
    }, [])
  );

  useEffect(() => {
    if (!activeSession?.started_at) {
      setSessionDuration('00:00:00');
      return;
    }

    const updateDuration = () => {
      const startTime = new Date(activeSession.started_at).getTime();
      const now = Date.now();
      const diffMs = now - startTime;

      const hours = Math.floor(diffMs / (1000 * 60 * 60));
      const minutes = Math.floor((diffMs % (1000 * 60 * 60)) / (1000 * 60));
      const seconds = Math.floor((diffMs % (1000 * 60)) / 1000);

      setSessionDuration(
        `${hours.toString().padStart(2, '0')}:${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')}`
      );
    };

    updateDuration();
    const interval = setInterval(updateDuration, 1000);

    return () => clearInterval(interval);
  }, [activeSession?.started_at]);

  const loadData = async () => {
    await Promise.all([loadAscents(), loadSession(), loadQuickAddRoutes()]);
  };

  const handleRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await loadData();
    } finally {
      setRefreshing(false);
    }
  }, []);

  const loadAscents = async () => {
    // Dřív se tu pro každý výstup čekalo na vlastní getRouteById, takže
    // otevření deníku se stovkou záznamů znamenalo sto dotazů za sebou.
    // Cesty se načtou jedním dotazem a spárují v paměti.
    const [all, routes] = await Promise.all([getAllAscents(), getAllRoutes()]);
    const routesById = new Map(routes.map((route) => [route.id, route]));

    setAscents(
      all.map((ascent) => {
        const route = routesById.get(ascent.route_id);
        return {
          ...ascent,
          routeName: route?.name ?? 'Smazaná cesta',
          routeGrade: route?.grade ?? '',
          routeType: route?.type ?? null,
          routeIndoorColor: route?.indoor_color ?? null,
        };
      })
    );
  };

  const loadSession = async () => {
    const session = await getActiveSessionSummary();
    setActiveSession(session);
  };

  const loadQuickAddRoutes = async () => {
    const routes = await getAllRoutes();
    setQuickAddRoutes(buildQuickAddRoutes(routes));
  };

  /** Ukončení session po potvrzení. Nevratná akce uprostřed lezení. */
  const confirmEndSession = async () => {
    if (!activeSession) {
      return;
    }
    await endActiveSession();
    // Připomínka „Lezeš ještě?" se musí zrušit hned, ne až při dalším
    // probuzení aplikace.
    await syncSessionIdleReminder();
    const summary = await getSessionAnalytics(activeSession.id);
    if (summary) {
      setEndedSessionSummary(summary);
      setSessionSummaryVisible(true);
    }
    await loadData();
    // Pás nad aplikací čte stav z kontextu, musí se o konci dozvědět.
    await refreshAreaMode();
  };

  const handleSessionAction = async () => {
    if (activeSession) {
      Alert.alert(
        'Ukončit session?',
        'Zapsané výstupy zůstanou v deníku. Novou session můžete kdykoli spustit znovu.',
        [
          { text: 'Zpět', style: 'cancel' },
          { text: 'Ukončit', style: 'destructive', onPress: () => void confirmEndSession() },
        ]
      );
      return;
    }
    const suggestedName = getSuggestedSessionName();
    setSessionModalMode('create');
    setSuggestedSessionName(suggestedName);
    setNewSessionName(suggestedName);
    setNewSessionNotes('');
    setSessionAreaId(null);
    setNearestAreas([]);
    setLocationHint('');
    setAreaOptions(
      (await getAllAreas())
        .map((area) => ({ id: area.id, name: area.name }))
        .sort((a, b) => a.name.localeCompare(b.name, 'cs'))
    );
    setSessionModalVisible(true);
    // Poloha se nečte sama. Nabídka nejbližších oblastí se spustí až
    // tlačítkem „Jsem tady" v panelu - systémový dotaz na polohu nemá
    // vyskočit jen proto, že uživatel otevřel formulář.
  };

  const openEditSessionModal = async () => {
    if (!activeSession) {
      return;
    }

    setSessionModalMode('edit');
    setSuggestedSessionName(activeSession.name);
    setNewSessionName(activeSession.name);
    setNewSessionNotes(activeSession.notes);
    setSessionAreaId(activeSession.area_id ?? null);
    setNearestAreas([]);
    setLocationHint('');
    setAreaOptions(
      (await getAllAreas())
        .map((area) => ({ id: area.id, name: area.name }))
        .sort((a, b) => a.name.localeCompare(b.name, 'cs'))
    );
    setSessionModalVisible(true);
  };

  /**
   * „Jsem tady" podle GPS.
   *
   * Nabídne nejbližší oblasti podle souřadnic. Chybějící oprávnění ani vypnutá
   * poloha není chyba - zůstane ruční výběr ze seznamu.
   */
  const handleLocateAreas = useCallback(async () => {
    setLocating(true);
    try {
      const result = await findNearestAreas(5);
      setNearestAreas(result.items);
      setLocationHint(result.message ?? '');
      // Nejbližší oblast se předvybere, ať to jde odklepnout jedním tapnutím.
      if (result.items.length > 0) {
        setSessionAreaId((current) => current ?? result.items[0].area.id);
      }
    } finally {
      setLocating(false);
    }
  }, []);

  const handleSaveSession = async () => {
    Keyboard.dismiss();
    const trimmedName = newSessionName.trim();
    if (!trimmedName) {
      Alert.alert('Chyba', 'Session musí mít název.');
      return;
    }

    if (sessionModalMode === 'create') {
      await startSession({
        name: trimmedName,
        notes: newSessionNotes,
        autoName: trimmedName === suggestedSessionName,
        areaId: sessionAreaId,
      });

      // Session spuštěná s oblastí appku do té oblasti přepne. Bez tohohle by
      // existovaly dva nesouvisející stavy - „běží session v Hřensku" a
      // „aplikace je v Hřensku" - a uživatel by po spuštění session v deníku
      // musel oblast ještě jednou vybírat v seznamu.
      if (sessionAreaId) {
        const area = areaOptions.find((item) => item.id === sessionAreaId);
        if (area) {
          await enterArea({ id: area.id, name: area.name });
        }
      }
    } else if (activeSession) {
      await updateSession(activeSession.id, {
        name: trimmedName,
        notes: newSessionNotes,
        auto_name: trimmedName === activeSession.name ? activeSession.auto_name : false,
        area_id: sessionAreaId,
      });
    }

    setSessionModalVisible(false);
    await syncSessionIdleReminder();
    await loadData();
  };

  const closeSessionModal = useCallback(() => {
    Keyboard.dismiss();
    setSessionModalVisible(false);
  }, []);

  const handleExportSession = useCallback(async () => {
    if (!summaryCardRef.current || !endedSessionSummary) {
      return;
    }

    setIsExporting(true);
    try {
      const uri = await captureRef(summaryCardRef, {
        format: 'png',
        quality: 1,
        result: 'tmpfile',
      });

      const isAvailable = await Sharing.isAvailableAsync();
      if (isAvailable) {
        await Sharing.shareAsync(uri, {
          mimeType: 'image/png',
          dialogTitle: 'Sdílet session',
        });
      } else {
        await Share.share({
          message: `${endedSessionSummary.session.name}\n\n` +
            `Výstupů: ${endedSessionSummary.session.ascentCount}\n` +
            `Slezeno: ${endedSessionSummary.successfulAscents}\n` +
            `Cest: ${endedSessionSummary.uniqueRoutes}\n` +
            (endedSessionSummary.averageGradeLabel
              ? `Průměrná obtížnost: ${endedSessionSummary.averageGradeLabel}\n`
              : '') +
            `\n#CragIndex #climbing`,
        });
      }
    } catch (error) {
      Alert.alert('Export selhal', String(error));
    } finally {
      setIsExporting(false);
    }
  }, [endedSessionSummary]);

  const sections: LogbookSection[] = ascents.reduce<LogbookSection[]>((grouped, ascent) => {
    const existingSection = grouped.find((section) => section.dateKey === ascent.date);
    if (existingSection) {
      existingSection.data.push(ascent);
      return grouped;
    }

    grouped.push({
      dateKey: ascent.date,
      title: formatSectionDate(ascent.date),
      data: [ascent],
    });
    return grouped;
  }, []);

  return (
    <View style={styles.container}>
      <SectionList
        ListHeaderComponent={
          <View>
            {/* Stav session jako řádek ve skupině, stejně jako rozcestník
                oblasti. Pás nad aplikací ukazuje jen, že něco běží; tady se
                session spouští, upravuje a ukončuje. */}
            <View style={styles.headerBlock}>
              <ListGroup>
                <View>
                <View style={styles.sessionRow}>
                  <View style={[styles.sessionTile, activeSession && styles.sessionTileActive]}>
                    <Icon
                      name="history"
                      size={20}
                      color={activeSession ? colors.textOnDark : colors.primary}
                    />
                  </View>
                  <View style={styles.sessionCopy}>
                    <Text style={styles.sessionTitle} numberOfLines={1}>
                      {activeSession ? activeSession.name : 'Žádná aktivní session'}
                    </Text>
                    <Text style={styles.sessionText} numberOfLines={2}>
                      {activeSession
                        ? `${activeSession.ascentCount} záznamů · ${sessionDuration}`
                        : 'Spusťte session a výstupy se do ní budou řadit samy.'}
                    </Text>
                  </View>
                  {activeSession ? (
                    <TouchableOpacity
                      style={styles.sessionIconButton}
                      onPress={openEditSessionModal}
                      activeOpacity={0.6}
                      accessibilityRole="button"
                      accessibilityLabel="Upravit session"
                    >
                      <Icon name="pencil" size={16} color={colors.textMuted} />
                    </TouchableOpacity>
                  ) : null}
                  <TouchableOpacity
                    style={[styles.sessionButton, activeSession && styles.sessionButtonEnd]}
                    onPress={handleSessionAction}
                    activeOpacity={0.8}
                  >
                    <Text style={[styles.sessionButtonText, activeSession && styles.sessionButtonEndText]}>
                      {activeSession ? 'Ukončit' : 'Spustit'}
                    </Text>
                  </TouchableOpacity>
                </View>
                {activeSession?.notes ? (
                  <Text style={styles.sessionNote} numberOfLines={2}>
                    {activeSession.notes}
                  </Text>
                ) : null}
                </View>
              </ListGroup>

              {quickAddRoutes.length > 0 ? (
                <>
                  <SectionLabel>
                    {activeSession ? 'Rychlé přidání do session' : 'Rychlé přidání výstupu'}
                  </SectionLabel>
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    style={styles.quickAddScroller}
                    contentContainerStyle={styles.quickAddList}
                  >
                    {quickAddRoutes.map((route) => (
                      <TouchableOpacity
                        key={route.id}
                        style={styles.quickAddCard}
                        onPress={() => navigation.navigate('AddAscent', { routeId: route.id })}
                        activeOpacity={0.7}
                        accessibilityRole="button"
                        accessibilityLabel={`Zaznamenat výstup na cestě ${route.name}`}
                      >
                        <View style={styles.quickAddTop}>
                          <HoldTile routeType={route.type} indoorColor={route.indoor_color} size={32} />
                          <Text style={styles.quickAddGrade}>{route.grade || '?'}</Text>
                        </View>
                        <Text style={styles.quickAddName} numberOfLines={1}>
                          {route.name}
                        </Text>
                        <Text style={styles.quickAddMeta} numberOfLines={1}>
                          {route.last_ascent_date
                            ? formatStoredDate(route.last_ascent_date)
                            : 'První výstup'}
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </ScrollView>
                </>
              ) : null}
            </View>
          </View>
        }
        sections={sections}
        keyExtractor={(item) => item.id}
        renderItem={({ item, index, section }) => (
          <GroupedItem index={index} count={section.data.length}>
            <AscentRow
              ascent={item}
              route={{
                name: item.routeName,
                grade: item.routeGrade,
                type: item.routeType,
                indoorColor: item.routeIndoorColor,
              }}
              onPress={() => navigation.navigate('RouteDetail', { routeId: item.route_id })}
            />
          </GroupedItem>
        )}
        renderSectionHeader={({ section }) => (
          <View style={styles.sectionHeader}>
            <Text style={styles.sectionTitle}>{section.title}</Text>
            <Text style={styles.sectionMeta}>{formatAscentCount(section.data.length)}</Text>
          </View>
        )}
        ListEmptyComponent={
          <EmptyState
            icon="logbook"
            title="Deník je prázdný"
            description="Zaznamenejte svůj první výstup z detailu cesty nebo rychlým přidáním výše."
          />
        }
        contentContainerStyle={ascents.length === 0 ? styles.emptyList : styles.list}
        stickySectionHeadersEnabled={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={handleRefresh}
            colors={[colors.primary]}
            tintColor={colors.primary}
            progressBackgroundColor={colors.surface}
          />
        }
      />
      <BottomSheet
        visible={sessionModalVisible}
        title={sessionModalMode === 'create' ? 'Spustit session' : 'Upravit session'}
        onClose={closeSessionModal}
        footer={
          <>
            <Button
              title="Zrušit"
              onPress={closeSessionModal}
              variant="secondary"
              style={styles.sheetButton}
            />
            <Button
              title={sessionModalMode === 'create' ? 'Spustit' : 'Uložit'}
              onPress={handleSaveSession}
              style={styles.sheetButton}
            />
          </>
        }
      >
        <FormField label="Název">
          <TextField
            value={newSessionName}
            onChangeText={setNewSessionName}
            placeholder="Název session"
          />
        </FormField>
        <FormField
          label="Oblast"
          hint={
            areaOptions.length > 0
              ? 'Podle oblasti se pak sám omezí seznam cest, dokud session běží.'
              : null
          }
          accessory={
            <TouchableOpacity
              style={styles.locateAction}
              onPress={handleLocateAreas}
              disabled={locating}
              hitSlop={hitSlop}
              accessibilityRole="button"
              accessibilityLabel="Najít nejbližší oblast podle polohy"
            >
              <Icon name="pin" size={14} color={locating ? colors.textMuted : colors.primary} />
              <Text style={[styles.locateActionText, locating && styles.locateActionTextDisabled]}>
                {locating ? 'Hledám…' : 'Jsem tady'}
              </Text>
            </TouchableOpacity>
          }
        >
          {nearestAreas.length > 0 ? (
            <>
              <ChipRow>
                {nearestAreas.map((item) => (
                  <Chip
                    key={item.area.id}
                    label={`${item.area.name} · ${describeNearestArea(item)}`}
                    active={sessionAreaId === item.area.id}
                    onPress={() =>
                      setSessionAreaId(sessionAreaId === item.area.id ? null : item.area.id)
                    }
                  />
                ))}
              </ChipRow>
              <Text style={styles.areaHint}>Nejbližší oblasti podle polohy.</Text>
            </>
          ) : null}

          {locationHint ? <Text style={styles.areaHint}>{locationHint}</Text> : null}

          {areaOptions.length > 0 ? (
            <ChipRow>
              <Chip
                label="Bez oblasti"
                active={sessionAreaId === null}
                onPress={() => setSessionAreaId(null)}
              />
              {areaOptions
                .filter((option) => !nearestAreas.some((item) => item.area.id === option.id))
                .map((option) => (
                  <Chip
                    key={option.id}
                    label={option.name}
                    active={sessionAreaId === option.id}
                    onPress={() =>
                      setSessionAreaId(sessionAreaId === option.id ? null : option.id)
                    }
                  />
                ))}
            </ChipRow>
          ) : null}
        </FormField>
        <FormField label="Poznámka">
          <TextField
            value={newSessionNotes}
            onChangeText={setNewSessionNotes}
            placeholder="Kde a s kým lezete?"
            multiline
            numberOfLines={3}
          />
        </FormField>
      </BottomSheet>
      <Modal
        visible={sessionSummaryVisible}
        transparent
        animationType="fade"
        statusBarTranslucent
        onRequestClose={() => setSessionSummaryVisible(false)}
      >
        <View style={styles.summaryOverlay}>
          {/* Karta se exportuje jako obrázek (captureRef), proto musí být
              soběstačná: vlastní pozadí, okraj a žádné tlačítko uvnitř. */}
          <View ref={summaryCardRef} style={styles.summaryCard} collapsable={false}>
            <View style={styles.summaryHeader}>
              <Text style={styles.summaryAppName}>CragIndex</Text>
              <Text style={styles.summaryTitle}>Session dokončena</Text>
              <Text style={styles.summaryName}>{endedSessionSummary?.session.name}</Text>
            </View>

            {endedSessionSummary?.session.started_at && endedSessionSummary?.session.ended_at && (
              <View style={styles.summaryDurationContainer}>
                <Text style={styles.summaryDurationLabel}>Doba lezení</Text>
                <Text style={styles.summaryDurationValue}>
                  {formatSessionDuration(endedSessionSummary.session.started_at, endedSessionSummary.session.ended_at)}
                </Text>
              </View>
            )}

            <StatGrid
              items={[
                { label: 'Výstupů', value: endedSessionSummary?.session.ascentCount ?? 0 },
                { label: 'Slezeno', value: endedSessionSummary?.successfulAscents ?? 0 },
                { label: 'Cest', value: endedSessionSummary?.uniqueRoutes ?? 0 },
              ]}
            />
            <Text style={styles.summaryMeta}>
              Průměrná obtížnost:{' '}
              {endedSessionSummary?.averageGradeLabel && endedSessionSummary.averageGradeSystem
                ? `${endedSessionSummary.averageGradeLabel} (${endedSessionSummary.averageGradeSystem})`
                : 'nedostupná'}
            </Text>
            <View style={styles.summaryStyles}>
              {endedSessionSummary
                ? (Object.entries(endedSessionSummary.styleCounts) as Array<[keyof SessionAnalytics['styleCounts'], number]>)
                    .filter(([, value]) => value > 0)
                    .map(([styleKey, value]) => (
                      <View key={styleKey} style={styles.summaryStyleItem}>
                        <AscentStyleMark style={styleKey} />
                        <Text style={styles.summaryStyleCount}>{value}×</Text>
                      </View>
                    ))
                : null}
            </View>
            <View style={styles.summaryFooter}>
              <Text style={styles.summaryHashtags}>#CragIndex #climbing</Text>
            </View>
          </View>
          <View style={styles.summaryActions}>
            <Button
              title={isExporting ? 'Exportuji...' : 'Sdílet na sociální síti'}
              onPress={handleExportSession}
              disabled={isExporting}
              fullWidth
            />
            <Button
              title="Zavřít"
              onPress={() => setSessionSummaryVisible(false)}
              variant="secondary"
              fullWidth
            />
          </View>
        </View>
      </Modal>
    </View>
  );
}

function formatSectionDate(date: string): string {
  return formatStoredDate(date, {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
}

function formatSessionDuration(startedAt: string, endedAt: string): string {
  const start = new Date(startedAt).getTime();
  const end = new Date(endedAt).getTime();
  const diffMs = end - start;

  if (diffMs < 0) {
    return '00:00:00';
  }

  const hours = Math.floor(diffMs / (1000 * 60 * 60));
  const minutes = Math.floor((diffMs % (1000 * 60 * 60)) / (1000 * 60));
  const seconds = Math.floor((diffMs % (1000 * 60)) / 1000);

  return `${hours.toString().padStart(2, '0')}:${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')}`;
}

function createStyles(colors: AppColors) {
  return StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  list: { paddingBottom: spacing.xxl },
  headerBlock: {
    padding: spacing.lg,
    paddingBottom: 0,
    gap: spacing.lg,
  },
  sessionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    minHeight: 64,
  },
  sessionTile: {
    width: 40,
    height: 40,
    borderRadius: radius.control,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sessionTileActive: {
    backgroundColor: colors.primary,
  },
  sessionCopy: {
    flex: 1,
    gap: 2,
  },
  sessionTitle: {
    ...typography.rowTitle,
    color: colors.text,
  },
  sessionText: {
    ...typography.caption,
    color: colors.textMuted,
  },
  sessionIconButton: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sessionButton: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radius.control,
    backgroundColor: colors.primary,
  },
  sessionButtonEnd: {
    backgroundColor: colors.surfaceMuted,
  },
  sessionButtonText: {
    ...typography.caption,
    fontWeight: '700',
    color: colors.textOnDark,
  },
  sessionButtonEndText: {
    color: colors.danger,
  },
  sessionNote: {
    ...typography.caption,
    color: colors.textMuted,
    fontStyle: 'italic',
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.md,
  },
  quickAddScroller: {
    marginHorizontal: -spacing.lg,
  },
  quickAddList: {
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
  },
  quickAddCard: {
    width: 132,
    gap: spacing.xs,
    padding: spacing.md,
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  quickAddTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.xs,
  },
  quickAddGrade: {
    fontSize: 17,
    fontWeight: '800',
    color: colors.text,
  },
  quickAddName: {
    ...typography.rowTitle,
    fontSize: 14,
    color: colors.text,
  },
  quickAddMeta: {
    ...typography.caption,
    fontSize: 12,
    color: colors.textMuted,
  },
  locateAction: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  locateActionText: {
    ...typography.caption,
    fontWeight: '700',
    color: colors.primary,
  },
  locateActionTextDisabled: {
    color: colors.textMuted,
  },
  areaHint: {
    ...typography.caption,
    color: colors.textMuted,
    marginHorizontal: spacing.xs,
  },
  sheetButton: {
    flex: 1,
  },
  summaryOverlay: {
    flex: 1,
    backgroundColor: colors.overlay,
    justifyContent: 'center',
    padding: spacing.lg,
  },
  summaryCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.card,
    padding: spacing.xl,
    borderWidth: 1,
    borderColor: colors.border,
    gap: spacing.lg,
    ...elevation(colors.cardShadow, 'floating'),
  },
  summaryHeader: {
    alignItems: 'center',
    gap: spacing.xs,
  },
  summaryAppName: {
    ...typography.overline,
    color: colors.primary,
    textTransform: 'uppercase',
  },
  summaryTitle: { ...typography.screenTitle, color: colors.text, textAlign: 'center' },
  summaryName: { ...typography.rowTitle, color: colors.textMuted, textAlign: 'center' },
  summaryDurationContainer: {
    backgroundColor: colors.primarySoft,
    borderRadius: radius.control,
    padding: spacing.lg,
    alignItems: 'center',
    gap: spacing.xs,
  },
  summaryDurationLabel: {
    ...typography.overline,
    color: colors.primaryDark,
    textTransform: 'uppercase',
  },
  summaryDurationValue: {
    ...typography.metric,
    color: colors.primary,
    fontVariant: ['tabular-nums'],
  },
  summaryMeta: { ...typography.caption, color: colors.textMuted, textAlign: 'center' },
  summaryStyles: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    columnGap: spacing.lg,
    rowGap: spacing.sm,
  },
  summaryStyleItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  summaryStyleCount: {
    ...typography.caption,
    fontWeight: '700',
    color: colors.text,
  },
  summaryFooter: {
    alignItems: 'center',
  },
  summaryHashtags: {
    ...typography.caption,
    fontWeight: '600',
    color: colors.textMuted,
  },
  summaryActions: {
    marginTop: spacing.lg,
    gap: spacing.sm,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg + spacing.xs,
    paddingTop: spacing.xl,
    paddingBottom: spacing.sm,
  },
  sectionTitle: {
    ...typography.overline,
    color: colors.textMuted,
    textTransform: 'uppercase',
  },
  sectionMeta: {
    ...typography.caption,
    fontSize: 12,
    color: colors.textMuted,
  },
  emptyList: { flexGrow: 1 },
  });
}


function buildQuickAddRoutes(routes: ClimbingRoute[]): ClimbingRoute[] {
  const favorites = [...routes]
    .filter((route) => route.favorite)
    .sort((left, right) => (right.last_ascent_date ?? '').localeCompare(left.last_ascent_date ?? ''));
  const recent = [...routes]
    .filter((route) => route.last_ascent_date)
    .sort((left, right) => (right.last_ascent_date ?? '').localeCompare(left.last_ascent_date ?? ''));

  const deduped = new Map<string, ClimbingRoute>();
  [...favorites, ...recent, ...routes].forEach((route) => {
    if (!deduped.has(route.id)) {
      deduped.set(route.id, route);
    }
  });

  return Array.from(deduped.values()).slice(0, 8);
}
