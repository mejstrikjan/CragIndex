import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { AppState } from 'react-native';
import { getAreaById } from '../database/areaRepository';
import {
  endActiveSession,
  getActiveSessionSummary,
  startSession,
  updateSession,
  type SessionSummary,
} from '../database/sessionRepository';
import {
  clearAreaModeAreaId,
  clearAreaSessionPromptAnswered,
  getAreaModeAreaId,
  getAreaSessionPromptAnswered,
  saveAreaModeAreaId,
  saveAreaSessionPromptAnswered,
} from '../database/preferencesRepository';
import { syncSessionIdleReminder } from '../services/sessionGuardService';

/**
 * Režim oblasti: „jsem v Hřensku a nic jiného mě teď nezajímá".
 *
 * Proč globální kontext a ne stav obrazovky: před touhle změnou žila oblast
 * session jako jedno pole ve `FilterState` jedné jediné obrazovky, takže mapa,
 * katalog ani zakládání cesty o ní nevěděly. Tady je jeden zdroj pravdy, na
 * který se může zavěsit kdokoli - dolní lišta, seznam cest i formulář nové
 * cesty, který díky tomu umí oblast předvyplnit.
 *
 * Režim je schválně oddělený od aktivní session. V oblasti jde být i bez
 * session (uživatel se „jen rozhlédne") a session naopak může běžet dál, i
 * když uživatel z oblasti odejde - ukončuje ji buď sám, nebo hlídač
 * nečinnosti.
 */

export interface AreaModeValue {
  /** Oblast, ve které uživatel je. `null` znamená normální režim aplikace. */
  areaId: string | null;
  areaName: string | null;
  /** Běžící session, ať patří k téhle oblasti, nebo ne. */
  session: SessionSummary | null;
  /** Běží session právě v téhle oblasti? */
  sessionInArea: boolean;
  /** Má se ukázat nabídka „Lezeš tady?". */
  sessionPromptVisible: boolean;
  /** `false`, dokud se nepřečte uložený stav - jinak by lišta po startu poskočila. */
  isReady: boolean;
  enterArea: (area: { id: string; name: string }) => Promise<void>;
  /** Vrací `true`, když po odchodu z oblasti session dál běží. */
  leaveArea: () => Promise<boolean>;
  /** Spustí session v aktuální oblasti a zavře nabídku. */
  startSessionHere: () => Promise<void>;
  /**
   * Přesune běžící session (spuštěnou jinde nebo bez oblasti) do aktuální
   * oblasti. Nezakládá novou - jedno lezení zůstane jednou session.
   */
  moveSessionHere: () => Promise<void>;
  /** Zavře nabídku bez spuštění session a už se u téhle oblasti neptá. */
  skipSessionPrompt: () => Promise<void>;
  endSession: () => Promise<void>;
  refresh: () => Promise<void>;
}

const AreaModeContext = createContext<AreaModeValue | null>(null);

export function AreaModeProvider({ children }: { children: React.ReactNode }) {
  const [areaId, setAreaId] = useState<string | null>(null);
  const [areaName, setAreaName] = useState<string | null>(null);
  const [session, setSession] = useState<SessionSummary | null>(null);
  const [promptAnsweredAreaId, setPromptAnsweredAreaId] = useState<string | null>(null);
  const [isReady, setIsReady] = useState(false);
  /**
   * Pořadové číslo vstupu/odchodu z oblasti.
   *
   * `refresh()` čte uložený režim z databáze a trvá to. Když uživatel mezitím
   * klepne na oblast, doběhlý `refresh` by ji přepsal tím, co přečetl před
   * klepnutím, a vrátil ho zpátky na seznam. Podle čísla pozná, že je jeho
   * výsledek zastaralý, a režim nechá být.
   */
  const modeEpoch = useRef(0);

  /**
   * Načte uložený režim i běžící session.
   *
   * Oblast se dohledává v databázi, ne jen podle uloženého ID - oblast se dá
   * mezitím smazat a režim bez jména oblasti by byl v liště k ničemu.
   */
  const refresh = useCallback(async () => {
    const epoch = modeEpoch.current;
    const [storedAreaId, answeredAreaId, activeSession] = await Promise.all([
      getAreaModeAreaId(),
      getAreaSessionPromptAnswered(),
      getActiveSessionSummary(),
    ]);

    // Session se vstupem do oblasti nemění, ta platí vždycky.
    setSession(activeSession);
    if (epoch !== modeEpoch.current) {
      return;
    }
    setPromptAnsweredAreaId(answeredAreaId);

    if (!storedAreaId) {
      setAreaId(null);
      setAreaName(null);
      return;
    }

    const area = await getAreaById(storedAreaId);
    if (epoch !== modeEpoch.current) {
      return;
    }
    if (!area) {
      // Oblast zmizela (smazání, sync). Uklidíme po sobě, ať v režimu
      // neuvízne appka na oblasti, která neexistuje.
      await clearAreaModeAreaId();
      await clearAreaSessionPromptAnswered();
      setAreaId(null);
      setAreaName(null);
      return;
    }

    setAreaId(area.id);
    setAreaName(area.name);
  }, []);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        await refresh();
      } catch (error) {
        // Režim oblasti je pohodlí, ne podmínka běhu aplikace. Když se
        // nepřečte, appka se jen spustí v normálním režimu.
        console.warn('Režim oblasti se nepodařilo načíst', error);
      } finally {
        if (!cancelled) {
          setIsReady(true);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [refresh]);

  /**
   * Obnova při návratu aplikace do popředí.
   *
   * Session může mezitím zavřít hlídač nečinnosti. Bez tohohle by pás nad
   * aplikací dál ukazoval session, která už neběží, a tlačítko „Ukončit" by
   * nemělo co ukončit.
   */
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        void refresh().catch((error) => console.warn('Obnova režimu oblasti selhala', error));
      }
    });
    return () => subscription.remove();
  }, [refresh]);

  const enterArea = useCallback(
    async (area: { id: string; name: string }) => {
      // Příchod do jiné oblasti je nový příchod, takže se nabídka session má
      // ukázat znovu - i když ji uživatel v předchozí oblasti odmítl.
      const resetPrompt = Boolean(promptAnsweredAreaId && promptAnsweredAreaId !== area.id);

      // Nejdřív obrazovka, až pak databáze. Zápis čeká ve frontě za vším, co
      // nad SQLite zrovna běží (typicky synchronizace), a dokud se čekalo na
      // něj, vypadalo klepnutí na oblast, jako by se nic nestalo.
      modeEpoch.current += 1;
      setAreaId(area.id);
      setAreaName(area.name);
      if (resetPrompt) {
        setPromptAnsweredAreaId(null);
      }

      try {
        await saveAreaModeAreaId(area.id);
        if (resetPrompt) {
          await clearAreaSessionPromptAnswered();
        }
        await refresh();
      } catch (error) {
        // Režim už platí v paměti, jen se nemusel uložit pro příští start.
        // To není důvod uživatele z oblasti vyhodit.
        console.warn('Režim oblasti se nepodařilo uložit', error);
      }
    },
    [promptAnsweredAreaId, refresh]
  );

  /**
   * Opuštění oblasti. Session se schválně NEUKONČUJE.
   *
   * Odchod z oblasti není konec lezení - uživatel může jen přepnout do
   * zbytku aplikace a vrátit se. Session se ukončuje výhradně tlačítkem
   * v pásu nad aplikací, a to s potvrzením. Vrací `true`, když session
   * zůstala běžet, aby o tom obrazovka mohla dát vědět.
   */
  const leaveArea = useCallback(async () => {
    // Stejné pořadí jako u vstupu: obrazovka hned, databáze potom.
    modeEpoch.current += 1;
    setAreaId(null);
    setAreaName(null);
    setPromptAnsweredAreaId(null);
    try {
      await clearAreaModeAreaId();
      await clearAreaSessionPromptAnswered();
      await refresh();
    } catch (error) {
      console.warn('Opuštění oblasti se nepodařilo uložit', error);
    }
    return session !== null;
  }, [refresh, session]);

  const startSessionHere = useCallback(async () => {
    if (!areaId) {
      return;
    }
    try {
      await startSession({ areaId });
      await saveAreaSessionPromptAnswered(areaId);
      setPromptAnsweredAreaId(areaId);
      // Hlídač nečinnosti musí vědět o nové session hned, ne až při příštím
      // probuzení aplikace - jinak by připomínka sedela na čase té minulé.
      await syncSessionIdleReminder();
    } finally {
      // I když něco po zápisu selže, session už v databázi je. Bez obnovy by
      // obrazovka dál nabízela „Spustit session", jako by žádná neběžela.
      await refresh();
    }
  }, [areaId, refresh]);

  const moveSessionHere = useCallback(async () => {
    if (!areaId || !session) {
      return;
    }
    try {
      await updateSession(session.id, { area_id: areaId });
      await saveAreaSessionPromptAnswered(areaId);
      setPromptAnsweredAreaId(areaId);
    } finally {
      await refresh();
    }
  }, [areaId, refresh, session]);

  const skipSessionPrompt = useCallback(async () => {
    if (!areaId) {
      return;
    }
    await saveAreaSessionPromptAnswered(areaId);
    setPromptAnsweredAreaId(areaId);
  }, [areaId]);

  const endSession = useCallback(async () => {
    await endActiveSession();
    await syncSessionIdleReminder();
    await refresh();
  }, [refresh]);

  const value = useMemo<AreaModeValue>(() => {
    const sessionInArea = Boolean(session && areaId && session.area_id === areaId);

    return {
      areaId,
      areaName,
      session,
      sessionInArea,
      // Neptáme se, když už nějaká session běží - ať tady, nebo jinde. Spuštění
      // nové by tu běžící potichu ukončilo a jedno lezení rozdělilo na dvě;
      // na přesun slouží tlačítko v pásu oblasti. Ani se neptáme, když
      // uživatel na nabídku u téhle oblasti už odpověděl.
      sessionPromptVisible:
        isReady && areaId !== null && session === null && promptAnsweredAreaId !== areaId,
      isReady,
      enterArea,
      leaveArea,
      startSessionHere,
      moveSessionHere,
      skipSessionPrompt,
      endSession,
      refresh,
    };
  }, [
    areaId,
    areaName,
    endSession,
    enterArea,
    isReady,
    leaveArea,
    moveSessionHere,
    promptAnsweredAreaId,
    refresh,
    session,
    skipSessionPrompt,
    startSessionHere,
  ]);

  return <AreaModeContext.Provider value={value}>{children}</AreaModeContext.Provider>;
}

/** Režim oblasti. Vyhodí, když se použije mimo provider - to je chyba v kódu. */
export function useAreaMode(): AreaModeValue {
  const value = useContext(AreaModeContext);
  if (!value) {
    throw new Error('useAreaMode musí být uvnitř AreaModeProvider.');
  }
  return value;
}

