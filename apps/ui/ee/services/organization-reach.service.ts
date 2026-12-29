// No 'server-only': the proxy asks, on every page of an organization's own domain.
import type { Database } from '@/app/api/database.types'
import { keeper } from '@/ee/lib/organizations/keeper'
import { organizationDefaultUrl } from '@/ee/services/organization-brand.service'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import type { Brand } from '@rerun/contracts'
import type { SupabaseClient } from '@supabase/supabase-js'

type Client = SupabaseClient<Database>

// The rule lives in the database (`reaches_beyond_organization`), where the triggers that erase an
// organization's password once its client works beyond it read it too.
async function readReach(key: string): Promise<boolean> {
    const [userId, organizationId] = key.split(' ')
    const supabase: Client = createServiceRoleClient()
    const { data, error } = await supabase.rpc('reaches_beyond_organization', { p_user_id: userId, p_organization_id: organizationId })
    if (error) throw new Error(error.message)
    return data === true
}

const reaches = keeper(readReach)

// Whether an account works somewhere this organization has no say: another organization's workspace,
// or one of Rerun's that is in use. Its session is the same everywhere, so it is never left on a domain
// whose DNS the organization holds: that account signs in on the address Rerun answers for.
export async function reachesBeyondOrganization(userId: string, organizationId: string): Promise<boolean> {
    return reaches.get(`${userId} ${organizationId}`)
}

// Where an account opens the organization's app: the address its brand names, unless the account also
// works elsewhere, which is never signed in on a domain of the organization's own.
export async function brandReachedBy(userId: string, organizationId: string, brand: Brand): Promise<Brand> {
    if (!(await reachesBeyondOrganization(userId, organizationId))) return brand
    return { ...brand, appUrl: (await organizationDefaultUrl(organizationId)) ?? brand.appUrl }
}
