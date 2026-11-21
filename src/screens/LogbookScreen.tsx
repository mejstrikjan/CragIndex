import React, { useState, useCallback, useEffect, useRef } from 'react';
import { Alert, View, Text, SectionList, StyleSheet, TouchableOpacity, Modal, TextInput, Keyboard, ScrollView, RefreshControl, Share } from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { captureRef } from 'react-native-view-shot';
import * as Sharing from 'expo-sharing';
import { Ascent, ClimbingRoute } from '../types';
import { getAllAscents } from '../database/ascentRepository';
import { getAllRoutes } from '../database/routeRepository';
import { endActiveSession, getActiveSessionSummary, getSessionAnalytics, getSuggestedSessionName, SessionAnalytics, SessionSummary, startSession, updateSession } from '../database/sessionRepository';
import { AscentCard } from '../components/AscentCard';
import { BottomSheet } from '../components/BottomSheet';
import { Button } from '../components/Button';
import { EmptyState } from '../components/EmptyState';
import { Icon } from '../components/Icon';
import type { RootStackParamList } from '../navigation/AppNavigator';
import { AppColors, useAppTheme, useThemedStyles } from '../theme';
import { radius, spacing, typography } from '../theme/tokens';
import { formatStoredDate } from '../utils/date';
import { describeRouteType } from '../utils/routeType';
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
            {/* Stav session. Kompaktní pás místo dřívější karty, která
                roztahovala hlavičku na třetinu obrazovky. */}
            <View style={styles.sessionPanel}>
              <View style={styles.sessionPanelContent}>
                <Text style={styles.sessionPanelTitle} numberOfLines={1}>
                  {activeSession ? activeSession.name : 'Žádná aktivní session'}
                </Text>
                <Text style={styles.sessionPanelText} numberOfLines={1}>
                  {activeSession
                    ? `${activeSession.ascentCount} záznamů · ${sessionDuration}`
                    : 'Spusťte session a výstupy se do ní budou řadit samy.'}
                </Text>
              </View>
              {activeSession ? (
                <TouchableOpacity
                  style={styles.sessionIconButton}
                  onPress={openEditSessionModal}
                  activeOpacity={0.75}
                  accessibilityRole="button"
                  accessibilityLabel="Upravit session"
                >
                  <Icon name="pencil" size={18} color={colors.text} />
                </TouchableOpacity>
              ) : null}
              <TouchableOpacity
                style={[styles.sessionButton, activeSession && styles.sessionButtonEnd]}
                onPress={handleSessionAction}
                activeOpacity={0.85}
              >
                <Text style={styles.sessionButtonText}>{activeSession ? 'Ukončit' : 'Spustit'}</Text>
              </TouchableOpacity>
            </View>

            {activeSession?.notes ? (
              <Text style={styles.sessionNote} numberOfLines={2}>
                {activeSession.notes}
              </Text>
            ) : null}

            {quickAddRoutes.length > 0 ? (
              <View style={styles.quickAddPanel}>
                <Text style={styles.quickAddTitle}>
                  {activeSession ? 'Rychlé přidání do session' : 'Rychlé přidání výstupu'}
                </Text>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.quickAddList}
                >
                  {quickAddRoutes.map((route) => (
                    <TouchableOpacity
                      key={route.id}
                      style={styles.quickAddCard}
                      onPress={() => navigation.navigate('AddAscent', { routeId: route.id })}
                      activeOpacity={0.75}
                    >
                      <View style={styles.quickAddCardHeader}>
                        {route.favorite ? (
                          <Icon name="star" size={12} color={colors.star} />
                        ) : null}
                        <Text style={styles.quickAddCardName} numberOfLines={1}>
                          {route.name}
                        </Text>
                      </View>
                      <Text style={styles.quickAddCardGrade}>
                        {route.grade || '?'} · {describeRouteType(route.type)}
                      </Text>
                      <Text style={styles.quickAddCardMeta} numberOfLines={1}>
                        {route.last_ascent_date
                          ? formatStoredDate(route.last_ascent_date)
                          : 'První výstup'}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </ScrollView>
              </View>
            ) : null}
          </View>
        }
        sections={sections}
        keyExtractor={(item) => item.id}
        renderItem={({ item }) => (
          <AscentCard
            ascent={item}
            routeName={item.routeName}
            routeGrade={item.routeGrade}
            onPress={() => navigation.navigate('RouteDetail', { routeId: item.route_id })}
          />
        )}
        renderSectionHeader={({ section }) => (
          <View style={styles.sectionHeader}>
            <Text style={styles.sectionTitle}>{section.title}</Text>
            <Text style={styles.sectionMeta}>
              {section.data.length} {section.data.length === 1 ? 'záznam' : section.data.length < 5 ? 'záznamy' : 'záznamů'}
            </Text>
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
        <View>
          <Text style={styles.inputLabel}>Název</Text>
          <TextInput
            style={styles.modalInput}
            value={newSessionName}
            onChangeText={setNewSessionName}
            placeholder="Název session"
            placeholderTextColor={colors.textMuted}
          />
        </View>
        <View>
          <View style={styles.areaHeader}>
            <Text style={styles.inputLabel}>Oblast</Text>
            <TouchableOpacity
              onPress={handleLocateAreas}
              disabled={locating}
              accessibilityRole="button"
              accessibilityLabel="Najít nejbližší oblast podle polohy"
            >
              <Text style={[styles.areaLocateAction, locating && styles.areaLocateActionDisabled]}>
                {locating ? 'Hledám…' : 'Jsem tady'}
              </Text>
            </TouchableOpacity>
          </View>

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
            <>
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
              <Text style={styles.areaHint}>
                Podle oblasti se pak sám omezí seznam cest, dokud session běží.
              </Text>
            </>
          ) : null}
        </View>
        <View>
          <Text style={styles.inputLabel}>Poznámka</Text>
          <TextInput
            style={[styles.modalInput, styles.modalTextArea]}
            value={newSessionNotes}
            onChangeText={setNewSessionNotes}
            placeholder="Kde a s kým lezete?"
            placeholderTextColor={colors.textMuted}
            multiline
            numberOfLines={3}
            textAlignVertical="top"
          />
        </View>
      </BottomSheet>
      <Modal
        visible={sessionSummaryVisible}
        transparent
        animationType="fade"
        statusBarTranslucent
        onRequestClose={() => setSessionSummaryVisible(false)}
      >
        <View style={styles.summaryOverlay}>
          <View ref={summaryCardRef} style={styles.summaryCard} collapsable={false}>
            <View style={styles.summaryHeader}>
              <Text style={styles.summaryAppName}>CragIndex</Text>
              <Text style={styles.summaryTitle}>Session dokončena</Text>
            </View>
            <Text style={styles.summaryName}>{endedSessionSummary?.session.name}</Text>
            
            {endedSessionSummary?.session.started_at && endedSessionSummary?.session.ended_at && (
              <View style={styles.summaryDurationContainer}>
                <Text style={styles.summaryDurationLabel}>Doba lezení</Text>
                <Text style={styles.summaryDurationValue}>
                  {formatSessionDuration(endedSessionSummary.session.started_at, endedSessionSummary.session.ended_at)}
                </Text>
              </View>
            )}
            
            <View style={styles.summaryStatsRow}>
              <View style={styles.summaryStat}>
                <Text style={styles.summaryStatValue}>{endedSessionSummary?.session.ascentCount ?? 0}</Text>
                <Text style={styles.summaryStatLabel}>Výstupů</Text>
              </View>
              <View style={styles.summaryStat}>
                <Text style={styles.summaryStatValue}>{endedSessionSummary?.successfulAscents ?? 0}</Text>
                <Text style={styles.summaryStatLabel}>Slezeno</Text>
              </View>
              <View style={styles.summaryStat}>
                <Text style={styles.summaryStatValue}>{endedSessionSummary?.uniqueRoutes ?? 0}</Text>
                <Text style={styles.summaryStatLabel}>Cest</Text>
              </View>
            </View>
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
                      <View key={styleKey} style={styles.summaryStyleChip}>
                        <Text style={styles.summaryStyleChipText}>{styleLabel(styleKey)}: {value}</Text>
                      </View>
                    ))
                : null}
            </View>
            <View style={styles.summaryFooter}>
              <Text style={styles.summaryHashtags}>#CragIndex #climbing</Text>
            </View>
          </View>
          <View style={styles.summaryActions}>
            <TouchableOpacity
              style={[styles.exportButton, isExporting && styles.buttonDisabled]}
              onPress={handleExportSession}
              disabled={isExporting}
            >
              <Text style={styles.exportButtonText}>
                {isExporting ? 'Exportuji...' : 'Sdílet na sociální síti'}
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.closeButton}
              onPress={() => setSessionSummaryVisible(false)}
            >
              <Text style={styles.closeButtonText}>Zavřít</Text>
            </TouchableOpacity>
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
  list: { paddingVertical: 8 },
  sessionPanel: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    marginHorizontal: spacing.lg,
    marginTop: spacing.lg,
    backgroundColor: colors.surface,
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
  },
  sessionPanelContent: {
    flex: 1,
  },
  sessionPanelTitle: {
    ...typography.rowTitle,
    color: colors.text,
  },
  sessionPanelText: {
    ...typography.caption,
    color: colors.textMuted,
    marginTop: 2,
  },
  sessionIconButton: {
    width: 38,
    height: 38,
    borderRadius: radius.control,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sessionButton: {
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    borderRadius: radius.control,
    backgroundColor: colors.primary,
  },
  sessionButtonEnd: {
    backgroundColor: colors.danger,
  },
  sessionButtonText: {
    ...typography.caption,
    fontWeight: '800',
    color: colors.textOnDark,
  },
  sessionNote: {
    ...typography.caption,
    color: colors.textMuted,
    marginHorizontal: spacing.lg + spacing.xs,
    marginTop: spacing.sm,
    lineHeight: 18,
  },
  quickAddPanel: {
    marginTop: spacing.lg,
  },
  quickAddTitle: {
    ...typography.overline,
    color: colors.textMuted,
    textTransform: 'uppercase',
    marginHorizontal: spacing.lg,
    marginBottom: spacing.md,
  },
  quickAddList: {
    paddingHorizontal: spacing.lg,
    gap: spacing.md,
  },
  quickAddCard: {
    width: 170,
    padding: spacing.md,
    borderRadius: radius.control,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  quickAddCardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  quickAddCardName: {
    flex: 1,
    ...typography.rowTitle,
    color: colors.text,
  },
  quickAddCardGrade: {
    ...typography.caption,
    fontWeight: '700',
    color: colors.primary,
    marginTop: spacing.xs,
    textTransform: 'capitalize',
  },
  quickAddCardMeta: {
    fontSize: 11,
    color: colors.textMuted,
    marginTop: spacing.xs,
  },
  inputLabel: {
    ...typography.caption,
    fontWeight: '700',
    color: colors.text,
    marginBottom: spacing.sm,
  },
  areaHeader: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  areaLocateAction: {
    ...typography.caption,
    fontWeight: '800',
    color: colors.primary,
    marginBottom: spacing.sm,
  },
  areaLocateActionDisabled: {
    color: colors.textMuted,
  },
  areaHint: {
    fontSize: 11,
    color: colors.textMuted,
    marginTop: spacing.xs,
  },
  sheetButton: {
    flex: 1,
  },
  modalInput: {
    backgroundColor: colors.surfaceMuted,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 14,
    paddingVertical: 12,
    color: colors.text,
  },
  modalTextArea: {
    minHeight: 84,
  },
  summaryOverlay: {
    flex: 1,
    backgroundColor: colors.overlay,
    justifyContent: 'center',
    padding: 20,
  },
  summaryCard: {
    backgroundColor: colors.surface,
    borderRadius: 24,
    padding: 24,
    borderWidth: 1,
    borderColor: colors.border,
    gap: 12,
    shadowColor: colors.cardShadow,
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.2,
    shadowRadius: 20,
    elevation: 8,
  },
  summaryHeader: {
    alignItems: 'center',
    gap: 4,
  },
  summaryAppName: {
    fontSize: 12,
    fontWeight: '800',
    color: colors.primary,
    textTransform: 'uppercase',
    letterSpacing: 2,
  },
  summaryTitle: { fontSize: 18, fontWeight: '800', color: colors.text },
  summaryName: { fontSize: 16, fontWeight: '700', color: colors.primaryDark, textAlign: 'center' },
  summaryDurationContainer: {
    backgroundColor: colors.primarySoft,
    borderRadius: 16,
    padding: 16,
    alignItems: 'center',
  },
  summaryDurationLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.primaryDark,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginBottom: 4,
  },
  summaryDurationValue: {
    fontSize: 32,
    fontWeight: '800',
    color: colors.primary,
    fontVariant: ['tabular-nums'],
    letterSpacing: 2,
  },
  summaryStatsRow: { flexDirection: 'row', gap: 10 },
  summaryStat: {
    flex: 1,
    backgroundColor: colors.surfaceMuted,
    borderRadius: 12,
    padding: 12,
    alignItems: 'center',
  },
  summaryStatValue: { fontSize: 22, fontWeight: '800', color: colors.text },
  summaryStatLabel: { fontSize: 11, color: colors.textMuted, marginTop: 2 },
  summaryMeta: { fontSize: 13, color: colors.textMuted, textAlign: 'center' },
  summaryStyles: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, justifyContent: 'center' },
  summaryStyleChip: {
    backgroundColor: colors.primarySoft,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  summaryStyleChipText: { fontSize: 12, fontWeight: '700', color: colors.primaryDark },
  summaryFooter: {
    alignItems: 'center',
    paddingTop: 8,
  },
  summaryHashtags: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.textMuted,
  },
  summaryActions: {
    marginTop: 16,
    gap: 10,
  },
  exportButton: {
    backgroundColor: colors.primary,
    borderRadius: 16,
    paddingVertical: 16,
    alignItems: 'center',
    shadowColor: colors.primary,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 4,
  },
  exportButtonText: {
    color: colors.textOnDark,
    fontSize: 15,
    fontWeight: '800',
  },
  buttonDisabled: {
    opacity: 0.6,
  },
  closeButton: {
    backgroundColor: colors.surfaceMuted,
    borderRadius: 14,
    paddingVertical: 14,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.border,
  },
  closeButtonText: {
    color: colors.text,
    fontSize: 15,
    fontWeight: '700',
  },
  sectionHeader: {
    marginHorizontal: spacing.lg,
    marginTop: spacing.lg,
    marginBottom: spacing.xs,
  },
  sectionTitle: {
    ...typography.cardTitle,
    color: colors.text,
    textTransform: 'capitalize',
  },
  sectionMeta: {
    ...typography.caption,
    color: colors.textMuted,
    marginTop: 1,
  },
  emptyList: { flexGrow: 1 },
  });
}

function styleLabel(style: keyof SessionAnalytics['styleCounts']): string {
  switch (style) {
    case 'onsight': return 'On-sight';
    case 'flash': return 'Flash';
    case 'redpoint': return 'Redpoint';
    case 'toprope': return 'Top rope';
    case 'project': return 'Projekt';
  }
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
