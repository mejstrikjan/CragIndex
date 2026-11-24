import { useEffect, useState } from 'react';
import { Keyboard, Platform } from 'react-native';

/**
 * Výška klávesnice na Androidu, jinde vždycky 0.
 *
 * `Modal` je na Androidu vlastní okno a `android:windowSoftInputMode` z aktivity
 * se na něj nevztahuje — obsah uvnitř se tedy sám nezmenší a spodní pole zůstane
 * pod klávesnicí. `KeyboardAvoidingView` to nespraví, protože nemá co měřit:
 * okno si zachová původní výšku. Odsazení proto počítáme z událostí klávesnice.
 *
 * Mimo modály to potřeba není, tam `adjustResize` funguje normálně.
 *
 * @param enabled Posluchače drží jen když je modál opravdu vidět.
 */
export function useAndroidKeyboardHeight(enabled: boolean): number {
  const [height, setHeight] = useState(0);

  useEffect(() => {
    if (Platform.OS !== 'android' || !enabled) {
      setHeight(0);
      return;
    }

    const show = Keyboard.addListener('keyboardDidShow', (event) => {
      setHeight(event.endCoordinates?.height ?? 0);
    });
    const hide = Keyboard.addListener('keyboardDidHide', () => setHeight(0));

    return () => {
      show.remove();
      hide.remove();
    };
  }, [enabled]);

  return height;
}
