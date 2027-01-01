import 'server-only'

import type { ConsolePart, ConsoleParts } from '@rerun/cloud/organizations.server'

import { listOrganizationApiKeys } from './organization-api-keys.service'
import { loadOrganizationBilling } from './organization-billing.service'
import { requireOrganizationContext } from './organization-context.service'
import { listOrganizationWebhooks } from './organization-webhooks.service'

const READERS: { [Part in ConsolePart]: () => Promise<ConsoleParts[Part]> } = {
    apiKeys: async () => listOrganizationApiKeys(await requireOrganizationContext()),
    webhooks: async () => listOrganizationWebhooks(await requireOrganizationContext()),
    seatPrice: async () => {
        const billing = await loadOrganizationBilling(await requireOrganizationContext('owner'))
        return billing.mode === 'stripe' ? { seats: billing.seats, tiers: billing.priceTiers } : { seats: null, tiers: null }
    },
}

export function readConsolePart<Part extends ConsolePart>(part: Part): Promise<ConsoleParts[Part]> {
    return READERS[part]()
}
