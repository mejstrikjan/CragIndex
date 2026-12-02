import React, { useState, useEffect, useRef } from 'react';
import {
  Alert,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useNavigation, useRoute } from '@react-navigation/native';
import type { RouteProp } from '@react-navigation/native';
import {
  AscentCategory,
  AscentStyle,
  ASCENT_CATEGORIES,
  ClimbingSession,
  getAscentStyleLabel,
  RouteType,
} from '../types';
import { insertAscent, getAscentById, getAscentsByRoute, updateAscent } from '../database/ascentRepository';
import { syncSessionIdleReminder } from '../services/sessionGuardService';
import { getRouteById } from '../database/routeRepository';
import { getActiveSessionSummary, getRecentSessions, SessionSummary } from '../database/sessionRepository';
import { AscentStylePicker } from '../components/AscentStylePicker';
import { SkeletonForm } from '../components/Skeleton';
import type { RootStackParamList } from '../navigation/AppNavigator';
import { AppColors, useAppTheme, useThemedStyles } from '../theme';
import { Icon } from '../components/Icon';
import DateTimePicker, { DateTimePickerAndroid, type DateTimePickerEvent } from '@react-native-community/datetimepicker';
import { formatDateForDisplay, getTodayStoredDate, parseStoredDate, toStoredDate } from '../utils/date';
import { useDirtyTracker, useUnsavedChangesGuard } from '../hooks/useUnsavedChangesGuard';

export function AddAscentScreen() {
  const { colors } = useAppTheme();
  const styles = useThemedStyles(createStyles);
  const navigation = useNavigation();
  const route = useRoute<RouteProp<RootStackParamList, 'AddAscent'>>();
  const { routeId, ascentId } = route.params;
  const isEditing = !!ascentId;

  const [routeName, setRouteName] = useState('');
  const [date, setDate] = useState(getTodayStoredDate());
  const [style, setStyle] = useState<AscentStyle>('redpoint');
  const [category, setCategory] = useState<AscentCategory>('');
  const [success, setSuccess] = useState(true);
  const [notes, setNotes] = useState('');
  const [showIosDatePicker, setShowIosDatePicker] = useState(false);
  const [activeSession, setActiveSession] = useState<SessionSummary | null>(null);
  const [availableSessions, setAvailableSessions] = useState<ClimbingSession[]>([]);
  const [selectedSessionId, setSelectedSessionId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  // Stav `saving` se propíše až po překreslení, takže rychlé dvojité klepnutí
  // by prošlo dvakrát a výstup by se zapsal dvakrát. Ref platí okamžitě.
  const savingRef = useRef(false);
  /** Proč je styl předvyplněný, jak je. Jen u nového výstupu. */
  const [styleHint, setStyleHint] = useState<string | null>(null);
  const [routeType, setRouteType] = useState<RouteType | null>(null);
  // Formulář je „načtený“ až když má i předvyplněné hodnoty (aktivní session,
  // její datum). Jinak by se předvyplnění počítalo jako uživatelská změna.
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    Promise.all([
      getRouteById(routeId),
      getActiveSessionSummary(),
      getRecentSessions(5),
      ascentId ? Promise.resolve(null) : getAscentsByRoute(routeId),
    ])
      .then(([route, active, recent, previousAscents]) => {
        if (route) {
          setRouteName(`${route.name} (${route.grade})`);
          setRouteType(route.type);
        }
        setActiveSession(active);
        setAvailableSessions(
          recent.filter((session, index, array) => array.findIndex((item) => item.id === session.id) === index)
        );
        if (previousAscents) {
          // Styl podle historie cesty (nápad z testování): poprvé je to
          // nejspíš flash, jinak redpoint. Uživatel to jedním klepnutím
          // přepne, ale ve většině případů už nemusí sahat na nic.
          // U boulderu je opakovaný přelez „solo" - redpoint patří lanu.
          const climbedBefore = previousAscents.length > 0;
          const repeatStyle: AscentStyle = route?.type === 'boulder' ? 'solo' : 'redpoint';
          setStyle(climbedBefore ? repeatStyle : 'flash');
          setStyleHint(
            climbedBefore
              ? `Cestu už máte v deníku (${previousAscents.length}×), proto ${getAscentStyleLabel(repeatStyle).toLowerCase()}.`
              : 'Cestu lezete poprvé, proto flash. Bez bety přepněte na on-sight.'
          );
        }
        if (!ascentId) {
          setSelectedSessionId(active?.id ?? null);
          if (active?.date) {
            setDate(active.date);
          }
        }
      })
      .finally(() => {
        if (!ascentId) {
          setLoaded(true);
        }
      });
    if (ascentId) {
      getAscentById(ascentId).then((a) => {
        if (a) {
          setDate(a.date);
          setStyle(a.style);
          setCategory(a.category);
          setSelectedSessionId(a.session_id);
          setSuccess(a.success);
          setNotes(a.notes);
        }
        setLoaded(true);
      });
    }
  }, [routeId, ascentId]);

  // When user selects a different session, update the date to match the session's date
  const handleSessionSelect = (sessionId: string | null) => {
    setSelectedSessionId(sessionId);
    if (sessionId) {
      const session = availableSessions.find((s) => s.id === sessionId);
      if (session?.date) {
        setDate(session.date);
      }
    }
  };

  const dirty = useDirtyTracker(
    { date, style, category, success, notes, selectedSessionId },
    loaded
  );
  const { markSaved } = useUnsavedChangesGuard({
    dirty,
    message: isEditing
      ? 'Výstup má neuložené úpravy. Když teď odejdete, změny se neuloží.'
      : 'Rozdělaný záznam výstupu se neuloží. Opravdu chcete odejít?',
  });

  const handleSave = async () => {
    if (!date.trim()) {
      Alert.alert('Chyba', 'Zadejte datum.');
      return;
    }
    if (savingRef.current) {
      return;
    }
    savingRef.current = true;
    setSaving(true);
    let saved = false;
    try {
      if (isEditing && ascentId) {
        await updateAscent(ascentId, { date, style, category, session_id: selectedSessionId, success, notes: notes.trim() });
      } else {
        await insertAscent({
          route_id: routeId,
          date,
          style,
          category,
          session_id: selectedSessionId,
          success,
          notes: notes.trim(),
        });
      }
      saved = true;
      // Nový výstup posouvá poslední aktivitu, takže se přeplánuje
      // připomínka „Lezeš ještě?". Sama nikdy nehází.
      await syncSessionIdleReminder();
      markSaved();
      navigation.goBack();
    } catch (error) {
      console.error('Save ascent error:', error);
      Alert.alert('Chyba', `Nepodařilo se uložit: ${error}`);
    } finally {
      // Po úspěšném zápisu zůstane formulář zamčený až do odchodu, ať se
      // stejný výstup nedá odeslat znovu.
      if (!saved) {
        savingRef.current = false;
        setSaving(false);
      }
    }
  };

  const selectedDate = parseStoredDate(date);

  const handleDateChange = (event: DateTimePickerEvent, pickedDate?: Date) => {
    if (Platform.OS === 'ios') {
      if (event.type === 'dismissed') {
        setShowIosDatePicker(false);
        return;
      }
      if (pickedDate) {
        setDate(toStoredDate(pickedDate));
      }
      return;
    }

    if (event.type === 'set' && pickedDate) {
      setDate(toStoredDate(pickedDate));
    }
  };

  const openDatePicker = () => {
    if (Platform.OS === 'android') {
      DateTimePickerAndroid.open({
        value: selectedDate,
        mode: 'date',
        is24Hour: true,
        onChange: handleDateChange,
      });
      return;
    }

    setShowIosDatePicker((current) => !current);
  };

  if (!loaded) {
    return (
      <View style={[styles.container, styles.content]}>
        <SkeletonForm fields={4} />
      </View>
    );
  }

  return (
    // Bez tohohle klávesnice zakryla poznámky i tlačítko uložit; stejný obal
    // má i formulář cesty.
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.content}
        // Bez tohohle první klepnutí při otevřené klávesnici jen zavře
        // klávesnici a tlačítko se netrefí napoprvé.
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
      >
        <View style={styles.routeInfo}>
          <Text style={styles.routeLabel}>Cesta</Text>
          <Text style={styles.routeName}>{routeName}</Text>
        </View>
        {activeSession ? (
          <View style={styles.sessionInfo}>
            <Text style={styles.sessionInfoLabel}>Aktivní session</Text>
            <Text style={styles.sessionInfoName}>{activeSession.name}</Text>
            <Text style={styles.sessionInfoMeta}>
              Nový výstup se přiřadí do této session. Záznamů: {activeSession.ascentCount}
            </Text>
            {activeSession.notes ? <Text style={styles.sessionInfoMeta}>{activeSession.notes}</Text> : null}
          </View>
        ) : null}

        <Text style={styles.label}>Session</Text>
        <View style={styles.categoryRow}>
          <TouchableOpacity
            style={[styles.categoryChip, selectedSessionId === null && styles.categoryChipActive]}
            onPress={() => handleSessionSelect(null)}
          >
            <Text style={[styles.categoryChipText, selectedSessionId === null && styles.categoryChipTextActive]}>
              Bez session
            </Text>
          </TouchableOpacity>
          {availableSessions.map((session) => {
            const active = selectedSessionId === session.id;
            return (
              <TouchableOpacity
                key={session.id}
                style={[styles.categoryChip, active && styles.categoryChipActive]}
                onPress={() => handleSessionSelect(session.id)}
              >
                <Text style={[styles.categoryChipText, active && styles.categoryChipTextActive]}>
                  {session.name}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        <Text style={styles.label}>Datum</Text>
        <TouchableOpacity
          style={styles.dateButton}
          onPress={openDatePicker}
          accessibilityRole="button"
          accessibilityLabel={`Datum výstupu: ${formatDateForDisplay(selectedDate)}`}
          accessibilityHint="Otevře výběr data"
        >
          <Text style={styles.dateButtonLabel}>Vybrané datum</Text>
          <Text style={styles.dateButtonValue}>{formatDateForDisplay(selectedDate)}</Text>
        </TouchableOpacity>
        {Platform.OS === 'ios' && showIosDatePicker ? (
          <View style={styles.iosDatePickerWrap}>
            <DateTimePicker
              value={selectedDate}
              mode="date"
              display="inline"
              onChange={handleDateChange}
            />
          </View>
        ) : null}

        <AscentStylePicker
          value={style}
          routeType={routeType}
          onChange={(next) => {
            setStyle(next);
            // Vysvětlivka platí jen pro předvyplněnou hodnotu.
            setStyleHint(null);
          }}
        />
        {styleHint ? <Text style={styles.styleHint}>{styleHint}</Text> : null}

        <Text style={styles.label}>Kategorie</Text>
        <View style={styles.categoryRow}>
          {ASCENT_CATEGORIES.map((item) => {
            const active = category === item.value;
            return (
              <TouchableOpacity
                key={item.value || 'uncategorized'}
                style={[styles.categoryChip, active && styles.categoryChipActive]}
                onPress={() => setCategory(item.value)}
              >
                <Text style={[styles.categoryChipText, active && styles.categoryChipTextActive]}>
                  {item.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        <View style={styles.switchRow}>
          <Text style={styles.label}>Slezeno</Text>
          <Switch
            value={success}
            onValueChange={setSuccess}
            trackColor={{ false: colors.border, true: colors.primary }}
            thumbColor={success ? colors.textOnDark : colors.surface}
          />
          <View style={styles.switchTextRow}>
            <Icon
              name={success ? 'check' : 'sync'}
              size={14}
              color={success ? colors.success : colors.textMuted}
            />
            <Text style={styles.switchText}>{success ? 'Slezeno' : 'Pokus'}</Text>
          </View>
        </View>

        <Text style={styles.label}>Poznámky</Text>
        <TextInput
          style={[styles.input, styles.textArea]}
          value={notes}
          onChangeText={setNotes}
          placeholder="Jak to šlo? Klíčové momenty, podmínky..."
          placeholderTextColor={colors.textMuted}
          multiline
          numberOfLines={4}
          textAlignVertical="top"
        />

        <TouchableOpacity
          style={[styles.saveButton, saving && styles.saveButtonDisabled]}
          onPress={handleSave}
          disabled={saving}
        >
          <Text style={styles.saveButtonText}>
            {saving ? 'Ukládám...' : isEditing ? 'Uložit změny' : 'Zaznamenat výstup'}
          </Text>
        </TouchableOpacity>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function createStyles(colors: AppColors) {
  return StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  scroll: { flex: 1 },
  content: { padding: 16, paddingBottom: 40 },
  routeInfo: {
    backgroundColor: colors.surfaceMuted, borderRadius: 10, padding: 12, marginBottom: 16, borderWidth: 1, borderColor: colors.border,
  },
  sessionInfo: {
    backgroundColor: colors.primarySoft, borderRadius: 10, padding: 12, marginBottom: 16, borderWidth: 1, borderColor: colors.border,
  },
  routeLabel: { fontSize: 12, color: colors.textMuted },
  routeName: { fontSize: 17, fontWeight: '700', color: colors.primaryDark, marginTop: 2 },
  sessionInfoLabel: { fontSize: 12, color: colors.textMuted },
  sessionInfoName: { fontSize: 16, fontWeight: '700', color: colors.text, marginTop: 2 },
  sessionInfoMeta: { fontSize: 12, color: colors.primaryDark, marginTop: 4 },
  label: { fontSize: 14, fontWeight: '600', color: colors.text, marginBottom: 6 },
  styleHint: { fontSize: 12, color: colors.textMuted, marginTop: -4, marginBottom: 12 },
  input: {
    backgroundColor: colors.surface, borderRadius: 10, paddingHorizontal: 14,
    paddingVertical: 12, fontSize: 16, borderWidth: 1, borderColor: colors.border,
    marginBottom: 12, color: colors.text,
  },
  dateButton: {
    backgroundColor: colors.surface,
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: 12,
  },
  dateButtonLabel: {
    fontSize: 12,
    color: colors.textMuted,
    marginBottom: 4,
  },
  dateButtonValue: {
    fontSize: 16,
    fontWeight: '700',
    color: colors.text,
  },
  iosDatePickerWrap: {
    backgroundColor: colors.surface,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.border,
    overflow: 'hidden',
    marginBottom: 12,
  },
  categoryRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 14,
  },
  categoryChip: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 999,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  categoryChipActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  categoryChipText: {
    color: colors.textMuted,
    fontSize: 12,
    fontWeight: '700',
  },
  categoryChipTextActive: {
    color: colors.textOnDark,
  },
  textArea: { minHeight: 80 },
  switchRow: {
    flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 16,
  },
  switchTextRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  switchText: { fontSize: 14, color: colors.textMuted },
  saveButton: {
    backgroundColor: colors.primary, paddingVertical: 16, borderRadius: 12,
    alignItems: 'center', marginTop: 12,
  },
  saveButtonDisabled: { opacity: 0.6 },
  saveButtonText: { color: colors.textOnDark, fontSize: 17, fontWeight: '700' },
  });
}
