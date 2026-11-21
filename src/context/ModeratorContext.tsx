import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { useSyncAuth } from '../auth/SyncAuthContext';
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
}

const ModeratorContext = createContext<ModeratorContextValue | null>(null);

export function ModeratorProvider({ children }: { children: React.ReactNode }) {
  const { isAuthenticated } = useSyncAuth();
  const [moderator, setModerator] = useState<ModeratorIdentity | null>(null);
  const [isReady, setIsReady] = useState(false);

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

  const value = useMemo<ModeratorContextValue>(
    () => ({ moderator, isModerator: moderator !== null, isReady, refresh }),
    [isReady, moderator, refresh]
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
