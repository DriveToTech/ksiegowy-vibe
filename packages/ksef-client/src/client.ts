import type { KsefEnvironmentDetails } from '@ksiegowy/types';

import { createKsefAuthentication } from './ksef-authentication.js';
import { createKsefIncomingInvoices } from './ksef-incoming-invoices.js';
import { createKsefInvoiceSession } from './ksef-invoice-session.js';
import { createPublicKeyCache } from './ksef-public-keys.js';
import { KSEF_BASE_URLS, type KsefConnection } from './ksef-request.js';
import type { KsefClient, KsefClientConfig } from './types.js';

export const createKsefClient = (config: KsefClientConfig): KsefClient => {
  const connection: KsefConnection = {
    environment: config.environment,
    fetchImplementation: config.fetchImplementation ?? fetch
  };
  const getPublicKeys = createPublicKeyCache(connection);

  return {
    getEnvironmentDetails(): KsefEnvironmentDetails {
      return { environment: config.environment, baseUrl: KSEF_BASE_URLS[config.environment] };
    },
    ...createKsefAuthentication(connection, getPublicKeys),
    ...createKsefInvoiceSession(connection, getPublicKeys),
    ...createKsefIncomingInvoices(connection)
  };
};

export { invoiceRejectionStatusCodes } from './ksef-invoice-session.js';
export { KSEF_BASE_URLS };
