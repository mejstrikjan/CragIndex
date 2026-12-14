import { useEffect } from 'react';
import { useFocusEffect } from '@react-navigation/native';

/**
 * Jako `useFocusEffect`, ale spustí se spolehlivě i při prvním vykreslení.
 *
 * Dolní lišta se při vstupu do oblasti, odchodu z ní a přepnutí admin režimu
 * sestavuje znovu (mění se jí `key`). První obrazovka nové lišty se v tu
 * chvíli připojí dřív, než ji navigace označí za aktivní: `isFocused()` vrátí
 * `false` a událost `focus` už nepřijde, protože se z pohledu lišty nic
 * nezměnilo. Samotný `useFocusEffect` se tak nespustí vůbec a obrazovka
 * zůstane bez dat, dokud uživatel nepřepne záložku tam a zpátky.
 *
 * Při běžném připojení se `effect` zavolá dvakrát. Proto sem patří jen
 * načítání, kterému to nevadí. `effect` musí být zabalený v `useCallback`.
 */
export function useFocusOrMountEffect(effect: () => void): void {
  useFocusEffect(effect);
  useEffect(() => {
    effect();
  }, [effect]);
}
