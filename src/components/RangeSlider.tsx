import React, { useCallback, useRef, useState } from 'react';
import {
  AccessibilityActionEvent,
  LayoutChangeEvent,
  PanResponder,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { AppColors, useThemedStyles } from '../theme';
import { radius, spacing, typography } from '../theme/tokens';

const THUMB_SIZE = 26;

const ADJUST_ACTIONS = [{ name: 'increment' }, { name: 'decrement' }] as const;

interface RangeSliderProps {
  /** Hodnoty na stupnici, např. stupně obtížnosti od nejlehčího. */
  steps: string[];
  /** Index spodní hranice. */
  minIndex: number;
  /** Index horní hranice. */
  maxIndex: number;
  onChange: (minIndex: number, maxIndex: number) => void;
  /** Popisek nad posuvníkem, když je vybraný celý rozsah. */
  fullRangeLabel?: string;
  /** Název stupnice pro čtečku obrazovky, např. „Obtížnost“. */
  label?: string;
}

/**
 * Posuvník rozsahu se dvěma úchyty nad diskrétní stupnicí.
 *
 * Nahrazuje dvě tlačítka „Od…“ / „Do…“, která otevírala seznam všech stupňů —
 * u francouzské stupnice to bylo přes třicet položek k proscrollování.
 *
 * Projekt nemá knihovnu na slidery, takže gesto řeší PanResponder z RN.
 * Posouvá se o relativní `dx` od začátku gesta, díky čemuž nepotřebujeme
 * absolutní pozici tracku na obrazovce (ta by vyžadovala měření přes measure()).
 */
export function RangeSlider({
  steps,
  minIndex,
  maxIndex,
  onChange,
  fullRangeLabel,
  label = 'Rozsah',
}: RangeSliderProps) {
  const styles = useThemedStyles(createStyles);
  const [trackWidth, setTrackWidth] = useState(0);

  // Hodnoty v refech, aby je PanResponder (vytvořený jednou) viděl aktuální.
  const boundsRef = useRef({ minIndex, maxIndex });
  boundsRef.current = { minIndex, maxIndex };
  const trackWidthRef = useRef(0);
  trackWidthRef.current = trackWidth;
  const stepCountRef = useRef(steps.length);
  stepCountRef.current = steps.length;
  const dragStartRef = useRef(0);
  const collapsedRef = useRef(false);

  const handleLayout = useCallback((event: LayoutChangeEvent) => {
    setTrackWidth(event.nativeEvent.layout.width);
  }, []);

  const lastIndex = Math.max(steps.length - 1, 1);
  const usableWidth = Math.max(trackWidth - THUMB_SIZE, 1);
  const stepWidth = usableWidth / lastIndex;

  /** Přepočte posun gesta na nový index a ohlásí změnu. */
  const makeResponder = (thumb: 'min' | 'max') =>
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderGrant: () => {
        const bounds = boundsRef.current;
        dragStartRef.current = thumb === 'min' ? bounds.minIndex : bounds.maxIndex;
        // Když úchyty leží na sobě, horní z nich (max) zakrývá spodní.
        // Tažením doleva se pak hýbe spodní hranicí, aby nešlo zaseknout
        // posuvník v jednom bodě.
        collapsedRef.current = bounds.minIndex === bounds.maxIndex;
      },
      onPanResponderMove: (_event, gesture) => {
        const last = Math.max(stepCountRef.current - 1, 1);
        const width = Math.max(trackWidthRef.current - THUMB_SIZE, 1);
        const perStep = width / last;
        const delta = Math.round(gesture.dx / perStep);
        const next = clamp(dragStartRef.current + delta, 0, last);
        const current = boundsRef.current;

        const draggingMin =
          thumb === 'min' || (collapsedRef.current && delta < 0);

        if (draggingMin) {
          const nextMin = Math.min(next, current.maxIndex);
          if (nextMin !== current.minIndex) {
            onChange(nextMin, current.maxIndex);
          }
          return;
        }

        const nextMax = Math.max(next, current.minIndex);
        if (nextMax !== current.maxIndex) {
          onChange(current.minIndex, nextMax);
        }
      },
    });

  const minResponder = useRef(makeResponder('min')).current;
  const maxResponder = useRef(makeResponder('max')).current;

  const handleMinAction = useCallback(
    (event: AccessibilityActionEvent) => {
      const delta = event.nativeEvent.actionName === 'increment' ? 1 : -1;
      const next = clamp(minIndex + delta, 0, maxIndex);
      if (next !== minIndex) {
        onChange(next, maxIndex);
      }
    },
    [maxIndex, minIndex, onChange]
  );

  const handleMaxAction = useCallback(
    (event: AccessibilityActionEvent) => {
      const delta = event.nativeEvent.actionName === 'increment' ? 1 : -1;
      const next = clamp(maxIndex + delta, minIndex, Math.max(steps.length - 1, 0));
      if (next !== maxIndex) {
        onChange(minIndex, next);
      }
    },
    [maxIndex, minIndex, onChange, steps.length]
  );

  const minOffset = minIndex * stepWidth;
  const maxOffset = maxIndex * stepWidth;
  const isFullRange = minIndex === 0 && maxIndex === lastIndex;

  return (
    <View style={styles.container}>
      <Text style={styles.valueLabel}>
        {isFullRange && fullRangeLabel
          ? fullRangeLabel
          : minIndex === maxIndex
            ? steps[minIndex]
            : `${steps[minIndex]} – ${steps[maxIndex]}`}
      </Text>

      <View style={styles.trackArea} onLayout={handleLayout}>
        <View style={styles.track} />
        {trackWidth > 0 ? (
          <View
            style={[
              styles.trackFilled,
              { left: minOffset + THUMB_SIZE / 2, width: Math.max(maxOffset - minOffset, 1) },
            ]}
          />
        ) : null}

        {/* Tahání prstem je pro čtečku obrazovky nedostupné, proto má každý
            úchyt roli „adjustable“ a akce increment/decrement, kterými se dá
            hranice posunout po jednom stupni. */}
        <View
          style={[styles.thumb, { left: minOffset }]}
          hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
          accessible
          accessibilityRole="adjustable"
          accessibilityLabel={`${label} – od`}
          accessibilityValue={{ text: steps[minIndex] }}
          accessibilityActions={ADJUST_ACTIONS}
          onAccessibilityAction={handleMinAction}
          {...minResponder.panHandlers}
        >
          <View style={styles.thumbDot} />
        </View>
        <View
          style={[styles.thumb, { left: maxOffset }]}
          hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
          accessible
          accessibilityRole="adjustable"
          accessibilityLabel={`${label} – do`}
          accessibilityValue={{ text: steps[maxIndex] }}
          accessibilityActions={ADJUST_ACTIONS}
          onAccessibilityAction={handleMaxAction}
          {...maxResponder.panHandlers}
        >
          <View style={styles.thumbDot} />
        </View>
      </View>

      <View style={styles.scaleRow}>
        <Text style={styles.scaleLabel}>{steps[0]}</Text>
        <Text style={styles.scaleLabel}>{steps[lastIndex]}</Text>
      </View>
    </View>
  );
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

function createStyles(colors: AppColors) {
  return StyleSheet.create({
    container: {
      gap: spacing.sm,
    },
    valueLabel: {
      ...typography.cardTitle,
      color: colors.text,
    },
    trackArea: {
      height: THUMB_SIZE,
      justifyContent: 'center',
    },
    track: {
      height: 4,
      marginHorizontal: THUMB_SIZE / 2,
      borderRadius: radius.pill,
      backgroundColor: colors.backgroundMuted,
    },
    trackFilled: {
      position: 'absolute',
      height: 4,
      borderRadius: radius.pill,
      backgroundColor: colors.primary,
    },
    thumb: {
      position: 'absolute',
      width: THUMB_SIZE,
      height: THUMB_SIZE,
      borderRadius: THUMB_SIZE / 2,
      backgroundColor: colors.surface,
      borderWidth: 2,
      borderColor: colors.primary,
      alignItems: 'center',
      justifyContent: 'center',
    },
    thumbDot: {
      width: 8,
      height: 8,
      borderRadius: 4,
      backgroundColor: colors.primary,
    },
    scaleRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
    },
    scaleLabel: {
      ...typography.caption,
      color: colors.textMuted,
    },
  });
}
