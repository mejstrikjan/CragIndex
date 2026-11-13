import { useCallback, useRef } from 'react';
import { Alert } from 'react-native';
import { usePreventRemove, useNavigation } from '@react-navigation/native';

interface GuardOptions {
  /** Jsou v formuláři neuložené změny? */
  dirty: boolean;
  /** Text v dialogu. Výchozí mluví obecně o rozpracovaném formuláři. */
  message?: string;
}

interface GuardResult {
  /**
   * Zavolat před programovým odchodem po úspěšném uložení (`goBack`,
   * `replace`), aby se dialog neukázal na změny, které už jsou v databázi.
   */
  markSaved: () => void;
}

/**
 * Hlídá odchod z rozpracovaného formuláře.
 *
 * Bez tohohle hooku systémové gesto zpět na Androidu i šipka v headeru
 * vyplněný formulář zahodily bez jediného slova — na obrazovce nové cesty
 * to znamenalo přijít o patnáct vyplněných polí.
 */
export function useUnsavedChangesGuard({ dirty, message }: GuardOptions): GuardResult {
  const navigation = useNavigation();
  // Po uložení už odchod hlídat nechceme, ale `dirty` se mezitím nestihne
  // přepočítat, takže si stav držíme v refu a čteme ho hned.
  const savedRef = useRef(false);

  const markSaved = useCallback(() => {
    savedRef.current = true;
  }, []);

  // Podmínka se nedá předat jako `dirty && !savedRef.current`: React
  // Navigation si příznak bere z posledního renderu, takže `markSaved()`
  // volaný těsně před `goBack()` by se nestihl projevit. Ref se proto čte
  // až v callbacku, který vidí vždy aktuální hodnotu.
  usePreventRemove(dirty, ({ data }) => {
    if (savedRef.current) {
      navigation.dispatch(data.action);
      return;
    }

    Alert.alert(
      'Zahodit změny?',
      message ?? 'Máte rozpracovaný formulář. Když teď odejdete, změny se neuloží.',
      [
        { text: 'Pokračovat v úpravách', style: 'cancel' },
        {
          text: 'Zahodit',
          style: 'destructive',
          onPress: () => navigation.dispatch(data.action),
        },
      ]
    );
  });

  return { markSaved };
}

/**
 * Porovná aktuální podobu formuláře s výchozí.
 *
 * `ready` je okamžik, kdy jsou v polích hodnoty, se kterými uživatel začíná —
 * tj. po dotažení editovaného záznamu i po předvyplnění nového formuláře.
 * Baseline se vezme právě tehdy, aby se asynchronní předvyplnění nepočítalo
 * jako uživatelská změna.
 */
export function useDirtyTracker(snapshot: unknown, ready: boolean): boolean {
  const serialized = JSON.stringify(snapshot);
  const baselineRef = useRef<string | null>(null);

  if (ready && baselineRef.current === null) {
    baselineRef.current = serialized;
  }

  if (!ready || baselineRef.current === null) {
    return false;
  }

  return baselineRef.current !== serialized;
}
