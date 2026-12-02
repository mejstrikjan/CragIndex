import React, { useState, useEffect, useRef } from 'react';
import {
  Alert,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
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
  IndoorColor,
} from '../types';
import { insertAscent, getAscentById, getAscentsByRoute, updateAscent } from '../database/ascentRepository';
import { syncSessionIdleReminder } from '../services/sessionGuardService';
import { getRouteById } from '../database/routeRepository';
import { getActiveSessionSummary, getRecentSessions, SessionSummary } from '../database/sessionRepository';
import { AscentStylePicker } from '../components/AscentStylePicker';
import { SkeletonForm } from '../components/Skeleton';
import type { RootStackParamList } from '../navigation/AppNavigator';
import { AppColors, useThemedStyles } from '../theme';
import { Button } from '../components/Button';
import { Chip, ChipRow } from '../components/Chip';
import { FormField, SwitchRow, TextField } from '../components/Form';
import { HoldTile } from '../components/HoldTile';
import { ListGroup, ListRow } from '../components/ListRow';
import { radius, spacing, typography } from '../theme/tokens';
import DateTimePicker, { DateTimePickerAndroid, type DateTimePickerEvent } from '@react-native-community/datetimepicker';
import { formatDateForDisplay, getTodayStoredDate, parseStoredDate, toStoredDate } from '../utils/date';
import { useDirtyTracker, useUnsavedChangesGuard } from '../hooks/useUnsavedChangesGuard';

export function AddAscentScreen() {
  const styles = useThemedStyles(createStyles);
  const navigation = useNavigation();
  const route = useRoute<RouteProp<RootStackParamList, 'AddAscent'>>();
  const { routeId, ascentId } = route.params;
  const isEditing = !!ascentId;

  const [routeName, setRouteName] = useState('');
  const [routeGrade, setRouteGrade] = useState('');
  const [routeColor, setRouteColor] = useState<IndoorColor | null>(null);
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
          setRouteName(route.name);
          setRouteGrade(route.grade);
          setRouteColor(route.indoor_color || null);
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
        {/* Cesta nahoře stejně jako v seznamu: dlaždice chytu, název, obtížnost. */}
        <ListGroup>
          <View style={styles.routeRow}>
            <HoldTile routeType={routeType} indoorColor={routeColor} />
            <View style={styles.routeCopy}>
              <Text style={styles.routeName} numberOfLines={2}>
                {routeName}
              </Text>
              {routeColor ? <Text style={styles.routeMeta}>{routeColor}</Text> : null}
            </View>
            <Text style={styles.routeGrade}>{routeGrade || '?'}</Text>
          </View>
        </ListGroup>

        <FormField
          label="Session"
          hint={
            activeSession && selectedSessionId === activeSession.id
              ? `Výstup se přiřadí do běžící session (${activeSession.ascentCount} záznamů).`
              : null
          }
        >
          <ChipRow>
            <Chip
              label="Bez session"
              active={selectedSessionId === null}
              onPress={() => handleSessionSelect(null)}
            />
            {availableSessions.map((session) => (
              <Chip
                key={session.id}
                label={session.name}
                active={selectedSessionId === session.id}
                onPress={() => handleSessionSelect(session.id)}
              />
            ))}
          </ChipRow>
        </FormField>

        <ListGroup>
          <ListRow
            icon="calendar"
            title={formatDateForDisplay(selectedDate)}
            subtitle="Datum výstupu"
            value="Změnit"
            onPress={openDatePicker}
            hideChevron
          />
          <SwitchRow
            icon={success ? 'check' : 'sync'}
            title={success ? 'Slezeno' : 'Jen pokus'}
            subtitle={success ? 'Cesta je dolezená až nahoru.' : 'Pokus se počítá do deníku, ne do přelezů.'}
            value={success}
            onValueChange={setSuccess}
          />
        </ListGroup>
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

        <FormField label="Styl" hint={styleHint}>
          <AscentStylePicker
            value={style}
            routeType={routeType}
            onChange={(next) => {
              setStyle(next);
              // Vysvětlivka platí jen pro předvyplněnou hodnotu.
              setStyleHint(null);
            }}
          />
        </FormField>

        <FormField label="Kategorie">
          <ChipRow>
            {ASCENT_CATEGORIES.map((item) => (
              <Chip
                key={item.value || 'uncategorized'}
                label={item.label}
                active={category === item.value}
                onPress={() => setCategory(item.value)}
              />
            ))}
          </ChipRow>
        </FormField>

        <FormField label="Poznámky">
          <TextField
            value={notes}
            onChangeText={setNotes}
            placeholder="Jak to šlo? Klíčové momenty, podmínky..."
            multiline
            numberOfLines={4}
          />
        </FormField>

        <Button
          title={isEditing ? 'Uložit změny' : 'Zaznamenat výstup'}
          onPress={handleSave}
          loading={saving}
          disabled={saving}
          fullWidth
        />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function createStyles(colors: AppColors) {
  return StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.background },
    scroll: { flex: 1 },
    content: { padding: spacing.lg, paddingBottom: spacing.xxl, gap: spacing.lg },
    routeRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      paddingHorizontal: spacing.lg,
      paddingVertical: spacing.md,
    },
    routeCopy: { flex: 1, gap: 2 },
    routeName: { ...typography.cardTitle, color: colors.text },
    routeMeta: { ...typography.caption, color: colors.textMuted },
    routeGrade: { fontSize: 22, fontWeight: '800', color: colors.text },
    iosDatePickerWrap: {
      backgroundColor: colors.surface,
      borderRadius: radius.card,
      borderWidth: 1,
      borderColor: colors.border,
      overflow: 'hidden',
    },
  });
}
