import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { ClimbingSession } from '../types';
import { getAreaById } from '../database/areaRepository';
import {
  endActiveSession,
  getActiveSessionSummary,
  startSession,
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
  leaveArea: () => Promise<void>;
  /** Spustí session v aktuální oblasti a zavře nabídku. */
  startSessionHere: () => Promise<void>;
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
   * Načte uložený režim i běžící session.
   *
   * Oblast se dohledává v databázi, ne jen podle uloženého ID - oblast se dá
   * mezitím smazat a režim bez jména oblasti by byl v liště k ničemu.
   */
  const refresh = useCallback(async () => {
    const [storedAreaId, answeredAreaId, activeSession] = await Promise.all([
      getAreaModeAreaId(),
      getAreaSessionPromptAnswered(),
      getActiveSessionSummary(),
    ]);

    setSession(activeSession);
    setPromptAnsweredAreaId(answeredAreaId);

    if (!storedAreaId) {
      setAreaId(null);
      setAreaName(null);
      return;
    }

    const area = await getAreaById(storedAreaId);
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

  const enterArea = useCallback(
    async (area: { id: string; name: string }) => {
      // Příchod do jiné oblasti je nový příchod, takže se nabídka session má
      // ukázat znovu - i když ji uživatel v předchozí oblasti odmítl.
      await saveAreaModeAreaId(area.id);
      if (promptAnsweredAreaId && promptAnsweredAreaId !== area.id) {
        await clearAreaSessionPromptAnswered();
        setPromptAnsweredAreaId(null);
      }
      setAreaId(area.id);
      setAreaName(area.name);
      await refresh();
    },
    [promptAnsweredAreaId, refresh]
  );

  const leaveArea = useCallback(async () => {
    // Session se schválně neukončuje. Odchod z oblasti není konec lezení -
    // uživatel může jen přepnout do zbytku aplikace a vrátit se.
    await clearAreaModeAreaId();
    await clearAreaSessionPromptAnswered();
    setAreaId(null);
    setAreaName(null);
    setPromptAnsweredAreaId(null);
    await refresh();
  }, [refresh]);

  const startSessionHere = useCallback(async () => {
    if (!areaId) {
      return;
    }
    await startSession({ areaId });
    await saveAreaSessionPromptAnswered(areaId);
    setPromptAnsweredAreaId(areaId);
    // Hlídač nečinnosti musí vědět o nové session hned, ne až při příštím
    // probuzení aplikace - jinak by připomínka sedela na čase té minulé.
    await syncSessionIdleReminder();
    await refresh();
  }, [areaId, refresh]);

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
      // Neptáme se, když už session v téhle oblasti běží - odpověď je zřejmá -
      // ani když uživatel na nabídku u téhle oblasti už odpověděl.
      sessionPromptVisible:
        isReady && areaId !== null && !sessionInArea && promptAnsweredAreaId !== areaId,
      isReady,
      enterArea,
      leaveArea,
      startSessionHere,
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

/** Jen pro typovou kompatibilitu tam, kde stačí session bez počtu výstupů. */
export type AreaModeSession = ClimbingSession;
