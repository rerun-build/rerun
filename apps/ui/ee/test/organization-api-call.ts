import { ORGANIZATION_OPERATION_NAMES, type OrganizationApiAccess, type OrganizationOperationName, type OrganizationView } from '@rerun/contracts'
import { vi, type Mock } from 'vitest'

import type { OrganizationContext, OrganizationRole } from '@/ee/services/organization-context.service'

export const API_ORGANIZATION = '00000000-0000-4000-8000-0000000e0001'
export const API_USER = '00000000-0000-4000-8000-0000000a0001'

// A call of the organization API as a key opens it: who created the key, with which access, in which
// organization.
export function apiCall({ access = 'write', role = 'owner', status = 'active' }: { access?: OrganizationApiAccess; role?: OrganizationRole; status?: string } = {}) {
    const ctx = { organization: { id: API_ORGANIZATION, name: 'Nordlys', status }, role, userId: API_USER, userEmail: null, supabase: {} } as unknown as OrganizationContext
    return { ctx, key: { id: `key-${access}-${role}`, access } }
}

export const ORGANIZATION_VIEW: OrganizationView = {
    id: API_ORGANIZATION,
    name: 'Nordlys',
    slug: 'nordlys',
    status: 'active',
    brand: { name: 'Nordlys', color: null, iconUrl: null, supportEmail: null, docsUrl: null, termsUrl: null, privacyUrl: null, billingUrl: null, theme: null },
    workspaces: { used: 1, max: 3 },
    credit: { balanceMicros: 0 },
}

// Every handler of the registry as a mock, for `vi.mock('./handlers', …)`.
export function mockedHandlers(): Record<OrganizationOperationName, Mock> {
    return Object.fromEntries(ORGANIZATION_OPERATION_NAMES.map(name => [name, vi.fn(async () => undefined)])) as Record<OrganizationOperationName, Mock>
}
