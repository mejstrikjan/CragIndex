import React, { useState, useCallback, useEffect, useRef } from 'react';
import { Alert, View, Text, SectionList, StyleSheet, TouchableOpacity, Modal, TextInput, Keyboard, Platform, ScrollView, RefreshControl, Share } from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { captureRef } from 'react-native-view-shot';
import * as Sharing from 'expo-sharing';
import { Ascent, ClimbingRoute } from '../types';
import { getAllAscents } from '../database/ascentRepository';
import { getAllRoutes, getRouteById } from '../database/routeRepository';
import { endActiveSession, getActiveSessionSummary, getSessionAnalytics, getSuggestedSessionName, SessionAnalytics, SessionSummary, startSession, updateSession } from '../database/sessionRepository';
import { AscentCard } from '../components/AscentCard';
import type { RootStackParamList } from '../navigation/AppNavigator';
import { AppColors, useAppTheme, useThemedStyles } from '../theme';
import { formatStoredDate } from '../utils/date';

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
  const [ascents, setAscents] = useState<AscentWithRoute[]>([]);
  const [activeSession, setActiveSession] = useState<SessionSummary | null>(null);
  const [sessionModalVisible, setSessionModalVisible] = useState(false);
  const [newSessionName, setNewSessionName] = useState('');
  const [newSessionNotes, setNewSessionNotes] = useState('');
  const [suggestedSessionName, setSuggestedSessionName] = useState('');
  const [sessionModalMode, setSessionModalMode] = useState<'create' | 'edit'>('create');
  const [endedSessionSummary, setEndedSessionSummary] = useState<SessionAnalytics | null>(null);
  const [sessionSummaryVisible, setSessionSummaryVisible] = useState(false);
  const [sessionModalKeyboardHeight, setSessionModalKeyboardHeight] = useState(0);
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
    const all = await getAllAscents();
    const routeCache: Record<string, ClimbingRoute | null> = {};
    const enriched: AscentWithRoute[] = [];
    for (const a of all) {
      if (!routeCache[a.route_id]) {
        routeCache[a.route_id] = await getRouteById(a.route_id);
      }
      const r = routeCache[a.route_id];
      enriched.push({
        ...a,
        routeName: r?.name ?? 'Smazaná cesta',
        routeGrade: r?.grade ?? '',
      });
    }
    setAscents(enriched);
  };

  const loadSession = async () => {
    const session = await getActiveSessionSummary();
    setActiveSession(session);
  };

  const loadQuickAddRoutes = async () => {
    const routes = await getAllRoutes();
    setQuickAddRoutes(buildQuickAddRoutes(routes));
  };

  const handleSessionAction = async () => {
    if (activeSession) {
      await endActiveSession();
      const summary = await getSessionAnalytics(activeSession.id);
      if (summary) {
        setEndedSessionSummary(summary);
        setSessionSummaryVisible(true);
      }
      await loadData();
      return;
    }
    const suggestedName = getSuggestedSessionName();
    setSessionModalMode('create');
    setSuggestedSessionName(suggestedName);
    setNewSessionName(suggestedName);
    setNewSessionNotes('');
    setSessionModalVisible(true);
  };

  const openEditSessionModal = () => {
    if (!activeSession) {
      return;
    }

    setSessionModalMode('edit');
    setSuggestedSessionName(activeSession.name);
    setNewSessionName(activeSession.name);
    setNewSessionNotes(activeSession.notes);
    setSessionModalVisible(true);
  };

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
      });
    } else if (activeSession) {
      await updateSession(activeSession.id, {
        name: trimmedName,
        notes: newSessionNotes,
        auto_name: trimmedName === activeSession.name ? activeSession.auto_name : false,
      });
    }

    setSessionModalVisible(false);
    await loadData();
  };

  useEffect(() => {
    if (!sessionModalVisible) {
      setSessionModalKeyboardHeight(0);
      return;
    }

    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';

    const showSubscription = Keyboard.addListener(showEvent, (event) => {
      setSessionModalKeyboardHeight(event.endCoordinates.height);
    });
    const hideSubscription = Keyboard.addListener(hideEvent, () => {
      setSessionModalKeyboardHeight(0);
    });

    return () => {
      showSubscription.remove();
      hideSubscription.remove();
    };
  }, [sessionModalVisible]);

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
          message: `🧗 ${endedSessionSummary.session.name}\n\n` +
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

  const sessionModalBottomInset = sessionModalKeyboardHeight > 0 ? sessionModalKeyboardHeight + 12 : 0;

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
            <View style={styles.sessionPanel}>
              <View style={styles.sessionPanelContent}>
                <Text style={styles.sessionPanelTitle}>
                  {activeSession ? 'Aktivní session' : 'Žádná aktivní session'}
                </Text>
                <Text style={styles.sessionPanelText}>
                  {activeSession
                    ? `${activeSession.name} · ${activeSession.ascentCount} záznamů`
                    : 'Spusťte session a nové výstupy se do ní budou řadit automaticky.'}
                </Text>
                {activeSession ? (
                  <View style={styles.sessionTimerContainer}>
                    <Text style={styles.sessionTimerLabel}>Doba lezení</Text>
                    <Text style={styles.sessionTimer}>{sessionDuration}</Text>
                  </View>
                ) : null}
                {activeSession?.notes ? <Text style={styles.sessionPanelNote}>{activeSession.notes}</Text> : null}
              </View>
              <View style={styles.sessionActions}>
                {activeSession ? (
                  <TouchableOpacity style={styles.sessionSecondaryButton} onPress={openEditSessionModal}>
                    <Text style={styles.sessionSecondaryButtonText}>Upravit</Text>
                  </TouchableOpacity>
                ) : null}
                <TouchableOpacity style={styles.sessionButton} onPress={handleSessionAction}>
                  <Text style={styles.sessionButtonText}>{activeSession ? 'Ukončit' : 'Spustit'}</Text>
                </TouchableOpacity>
              </View>
            </View>
            {quickAddRoutes.length > 0 ? (
              <View style={styles.quickAddPanel}>
                <View style={styles.quickAddHeader}>
                  <Text style={styles.quickAddTitle}>
                    {activeSession ? 'Rychlé přidání do session' : 'Rychlé přidání výstupu'}
                  </Text>
                  <Text style={styles.quickAddSubtitle}>
                    Oblíbené a naposledy lezené cesty po ruce.
                  </Text>
                </View>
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
                    >
                      <Text style={styles.quickAddCardName} numberOfLines={1}>
                        {route.favorite ? '★ ' : ''}
                        {route.name}
                      </Text>
                      <Text style={styles.quickAddCardGrade}>{route.grade || '?'} · {route.type}</Text>
                      <Text style={styles.quickAddCardMeta}>
                        {route.last_ascent_date ? `Naposledy ${formatStoredDate(route.last_ascent_date)}` : 'Přidat první výstup'}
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
          <View style={styles.empty}>
            <Text style={styles.emptyIcon}>📖</Text>
            <Text style={styles.emptyText}>Deník je prázdný</Text>
            <Text style={styles.emptySubtext}>Zaznamenejte svůj první výstup z detailu cesty</Text>
          </View>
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
      <Modal
        visible={sessionModalVisible}
        transparent
        animationType="slide"
        statusBarTranslucent
        onRequestClose={closeSessionModal}
      >
        <View style={[styles.modalOverlay, { paddingBottom: sessionModalBottomInset }]}>
          <View style={styles.modalContent}>
            <Text style={styles.modalTitle}>{sessionModalMode === 'create' ? 'Spustit session' : 'Upravit session'}</Text>
            <TextInput
              style={styles.modalInput}
              value={newSessionName}
              onChangeText={setNewSessionName}
              placeholder="Název session"
              placeholderTextColor={colors.textMuted}
            />
            <TextInput
              style={[styles.modalInput, styles.modalTextArea]}
              value={newSessionNotes}
              onChangeText={setNewSessionNotes}
              placeholder="Poznámka k session"
              placeholderTextColor={colors.textMuted}
              multiline
              numberOfLines={3}
              textAlignVertical="top"
            />
            <View style={styles.modalActions}>
              <TouchableOpacity style={styles.modalSecondaryButton} onPress={closeSessionModal}>
                <Text style={styles.modalSecondaryButtonText}>Zrušit</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.modalPrimaryButton} onPress={handleSaveSession}>
                <Text style={styles.modalPrimaryButtonText}>{sessionModalMode === 'create' ? 'Spustit' : 'Uložit'}</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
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
    marginHorizontal: 16,
    marginTop: 16,
    marginBottom: 4,
    backgroundColor: colors.surface,
    borderRadius: 20,
    padding: 18,
    borderWidth: 1,
    borderColor: colors.border,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 12,
    shadowColor: colors.cardShadow,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.1,
    shadowRadius: 12,
    elevation: 3,
  },
  sessionPanelContent: {
    flex: 1,
  },
  sessionPanelTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: colors.text,
  },
  sessionPanelText: {
    marginTop: 4,
    fontSize: 12,
    color: colors.textMuted,
    maxWidth: 220,
  },
  sessionTimerContainer: {
    marginTop: 10,
    backgroundColor: colors.primarySoft,
    borderRadius: 12,
    padding: 10,
    alignSelf: 'flex-start',
  },
  sessionTimerLabel: {
    fontSize: 10,
    fontWeight: '700',
    color: colors.primaryDark,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  sessionTimer: {
    fontSize: 24,
    fontWeight: '800',
    color: colors.primary,
    fontVariant: ['tabular-nums'],
    letterSpacing: 1,
  },
  sessionPanelNote: {
    marginTop: 6,
    fontSize: 12,
    color: colors.primaryDark,
    maxWidth: 220,
  },
  sessionActions: {
    gap: 8,
    alignItems: 'stretch',
  },
  sessionSecondaryButton: {
    backgroundColor: colors.surfaceMuted,
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  sessionSecondaryButtonText: {
    color: colors.text,
    fontWeight: '700',
    fontSize: 13,
  },
  sessionButton: {
    backgroundColor: colors.primary,
    borderRadius: 14,
    paddingHorizontal: 16,
    paddingVertical: 12,
    shadowColor: colors.primary,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 4,
    elevation: 2,
  },
  sessionButtonText: {
    color: colors.textOnDark,
    fontWeight: '700',
    fontSize: 13,
  },
  quickAddPanel: {
    marginHorizontal: 16,
    marginTop: 8,
    marginBottom: 4,
    backgroundColor: colors.surface,
    borderRadius: 20,
    padding: 18,
    borderWidth: 1,
    borderColor: colors.border,
    shadowColor: colors.cardShadow,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.1,
    shadowRadius: 12,
    elevation: 3,
  },
  quickAddHeader: {
    marginBottom: 10,
  },
  quickAddTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: colors.text,
  },
  quickAddSubtitle: {
    marginTop: 4,
    fontSize: 12,
    color: colors.textMuted,
  },
  quickAddList: {
    gap: 10,
    paddingRight: 4,
  },
  quickAddCard: {
    width: 180,
    borderRadius: 16,
    padding: 14,
    backgroundColor: colors.surfaceMuted,
    borderWidth: 1,
    borderColor: colors.border,
    shadowColor: colors.cardShadow,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.08,
    shadowRadius: 6,
    elevation: 2,
  },
  quickAddCardName: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.text,
  },
  quickAddCardGrade: {
    marginTop: 6,
    fontSize: 12,
    fontWeight: '700',
    color: colors.primaryDark,
    textTransform: 'capitalize',
  },
  quickAddCardMeta: {
    marginTop: 8,
    fontSize: 12,
    color: colors.textMuted,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: colors.overlay,
    justifyContent: 'flex-end',
    paddingTop: 32,
  },
  modalContent: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 24,
    gap: 12,
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: colors.text,
    marginBottom: 4,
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
  modalActions: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 4,
  },
  modalSecondaryButton: {
    flex: 1,
    backgroundColor: colors.surfaceMuted,
    borderRadius: 10,
    paddingVertical: 12,
    alignItems: 'center',
  },
  modalSecondaryButtonText: {
    color: colors.textMuted,
    fontWeight: '700',
  },
  modalPrimaryButton: {
    flex: 1,
    backgroundColor: colors.primary,
    borderRadius: 14,
    paddingVertical: 14,
    alignItems: 'center',
    shadowColor: colors.primary,
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.25,
    shadowRadius: 6,
    elevation: 3,
  },
  modalPrimaryButtonText: {
    color: colors.textOnDark,
    fontWeight: '700',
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
    marginTop: 12,
    marginBottom: 4,
    paddingHorizontal: 16,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'baseline',
  },
  sectionTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: colors.text,
    textTransform: 'capitalize',
  },
  sectionMeta: {
    fontSize: 12,
    color: colors.textMuted,
    fontWeight: '600',
  },
  emptyList: { flexGrow: 1 },
  empty: { flex: 1, justifyContent: 'center', alignItems: 'center', paddingTop: 100 },
  emptyIcon: { fontSize: 48, marginBottom: 12 },
  emptyText: { fontSize: 18, fontWeight: '600', color: colors.textMuted },
  emptySubtext: { fontSize: 14, color: colors.textMuted, marginTop: 4, textAlign: 'center', paddingHorizontal: 40 },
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
