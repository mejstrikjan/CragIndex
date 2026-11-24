import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { useSyncAuth } from '../auth/SyncAuthContext';
import { getAdminModeEnabled, saveAdminModeEnabled } from '../database/preferencesRepository';
import { fetchModeratorIdentity, type ModeratorIdentity } from '../services/moderationService';

/**
 * Je přihlášený uživatel moderátor?
 *
 * Server to odvozuje ze shody e-mailu mezi aplikačním a admin účtem, takže
 * se na to klient musí zeptat - z přihlášení to nepozná. Výsledek se drží
 * tady, aby se Profil nemusel ptát při každém zobrazení.
 *
 * Selhání dotazu znamená „nejsi moderátor", ne chybu: sekce se prostě
 * nenabídne. Moderace je doplněk, kvůli kterému nemá aplikace hlásit potíž.
 */

interface ModeratorContextValue {
  moderator: ModeratorIdentity | null;
  isModerator: boolean;
  isReady: boolean;
  refresh: () => Promise<void>;
  /**
   * Je právě zapnutý admin režim?
   *
   * Dvě různé otázky, které se nesmí plést: `isModerator` je *smíš*
   * (odpověď serveru), `adminMode` je *chceš právě teď* (volba uživatele).
   * Režim je `true` jen když platí obojí — kdo přijde o roli, spadne zpátky
   * do uživatelského rozhraní sám, i když měl režim zapnutý.
   */
  adminMode: boolean;
  setAdminMode: (enabled: boolean) => Promise<void>;
}

const ModeratorContext = createContext<ModeratorContextValue | null>(null);

export function ModeratorProvider({ children }: { children: React.ReactNode }) {
  const { isAuthenticated } = useSyncAuth();
  const [moderator, setModerator] = useState<ModeratorIdentity | null>(null);
  const [isReady, setIsReady] = useState(false);
  const [adminModeWanted, setAdminModeWanted] = useState(false);

  const refresh = useCallback(async () => {
    if (!isAuthenticated) {
      setModerator(null);
      setIsReady(true);
      return;
    }
    setModerator(await fetchModeratorIdentity());
    setIsReady(true);
  }, [isAuthenticated]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // Uložená volba se načte jednou při startu. Kdyby se nepovedla, režim
  // zůstane vypnutý - uživatelské rozhraní je bezpečnější výchozí stav.
  useEffect(() => {
    void (async () => {
      try {
        setAdminModeWanted(await getAdminModeEnabled());
      } catch (error) {
        console.warn('[admin] uložený režim se nepodařilo načíst', error);
      }
    })();
  }, []);

  const setAdminMode = useCallback(async (enabled: boolean) => {
    setAdminModeWanted(enabled);
    await saveAdminModeEnabled(enabled);
  }, []);

  const value = useMemo<ModeratorContextValue>(
    () => ({
      moderator,
      isModerator: moderator !== null,
      isReady,
      refresh,
      adminMode: moderator !== null && adminModeWanted,
      setAdminMode,
    }),
    [adminModeWanted, isReady, moderator, refresh, setAdminMode]
  );

  return <ModeratorContext.Provider value={value}>{children}</ModeratorContext.Provider>;
}

export function useModerator(): ModeratorContextValue {
  const value = useContext(ModeratorContext);
  if (!value) {
    throw new Error('useModerator musí být uvnitř ModeratorProvider.');
  }
  return value;
}
