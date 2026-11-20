import { PublisherReputation } from '../types';
import { getSyncAccount } from '../database/syncRepository';
import { normalizeServerUrl } from '../config/sync';
import { appVersionHeaders } from '../config/appVersion';

interface ReputationResponse {
  reputation: PublisherReputation;
}

/**
 * Reputace přihlášeného publishera (O8).
 *
 * Server ji počítá z fronty návrhů a z komunitních signálů, takže se nikam
 * necachuje - pro profil je to jeden request při otevření.
 */
export async function fetchMyPublisherReputation(): Promise<PublisherReputation> {
  const account = await getSyncAccount();
  if (!account.isAuthenticated || !account.config.auth_token) {
    throw new Error('Nejdřív se přihlaste ke svému sync účtu.');
  }

  const serverUrl = normalizeServerUrl(account.config.server_url);
  const response = await fetch(`${serverUrl}/reputation/me`, {
    headers: {
      ...appVersionHeaders(),
      Authorization: `Bearer ${account.config.auth_token}`,
    },
  });

  if (!response.ok) {
    throw new Error(`Nepodařilo se načíst reputaci: ${response.status}`);
  }

  const data: ReputationResponse = await response.json();
  return data.reputation;
}
