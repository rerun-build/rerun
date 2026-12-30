import 'server-only'

import { READ_ONLY_OFF_TOOLS, storedAddonEvent } from '@rerun/contracts'

import { AuthorizationError } from '@/app/api/_auth/ownership'
import { assertPermissionOnAgent } from '@/app/api/_auth/permissions'
import type { Database } from '@/app/api/database.types'
import type { AddonSave } from '@/lib/addons/saves'
import { COWORKER_APP_SLUGS } from '@/lib/apps/types'
import { setMailLevel } from '@/lib/apps/wake-triggers'
import { getAgent, patchAgent } from '@/lib/engine/client'
import { emitCoworkerChange } from '@/lib/webhooks/hub-events'
import { requireCoworkerConfigContext, requireFeatureContext } from '@/lib/workspace/features.server'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { setAgentWakeEvents } from './apps.service'
import { resolveAgentTarget } from './chat.service'
import { attachVaultPaidAccount, detachVaultPaidAccount, setPaidAccountAskBeforePosting } from './vault-apps.service'
import { attachVaultEntry, detachVaultEntry, readItem, setVaultEntryAskBeforeWriting, vaultContext } from './vault.service'

type BindingUpdate = Database['public']['Tables']['app_connection_agents']['Update']

// One change made on Settings › Add-ons, on a coworker's own panel or on the phone, handed to the path that already
// owned it: each one checks what the caller may do.

async function setPlaces(agentId: string, connectionId: string, places: string[] | null): Promise<void> {
    const { agent } = await assertPermissionOnAgent(agentId, 'apps.connect')
    const { data, error } = await createServiceRoleClient()
        .from('app_connection_agents')
        .update<BindingUpdate>({ allowed_chats: places, updated_at: new Date().toISOString() })
        .eq('agent_id', agent.id)
        .eq('connection_id', connectionId)
        .in('app_slug', [...COWORKER_APP_SLUGS])
        .select('agent_id')
    if (error) throw new Error(`Failed to save the places of coworker ${agent.id}: ${error.message}`)
    if (!data.length) throw new AuthorizationError('accountNotFound')
}

async function setJoinsCalls(agentId: string, on: boolean): Promise<void> {
    await requireCoworkerConfigContext('edit')
    const { conn, engineAgentId } = await resolveAgentTarget(agentId, 'coworkers.edit')
    const leavesReadOnly = on && (READ_ONLY_OFF_TOOLS as readonly string[]).includes('meetings') && (await getAgent(conn, engineAgentId)).config.readOnly
    await patchAgent(conn, engineAgentId, { tools: { meetings: on }, ...(leavesReadOnly ? { readOnly: false } : {}) })
    void emitCoworkerChange(agentId, 'coworker.updated', { fields: ['tools'] })
}

// The X accounts are entries of the Vault: any other entry is changed from the Vault itself.
async function assertXEntry(itemId: string): Promise<void> {
    await requireFeatureContext('vault')
    if ((await readItem(await vaultContext(), itemId)).slug !== 'x') throw new AuthorizationError('accountNotFound')
}

export async function saveAddon(save: AddonSave): Promise<void> {
    switch (save.kind) {
        case 'member': {
            const { addon, accountId, coworkerId, on } = save
            if (addon === 'x') {
                await assertXEntry(accountId)
                return void (await (on ? attachVaultEntry(accountId, coworkerId) : detachVaultEntry(accountId, coworkerId)))
            }
            return on ? attachVaultPaidAccount(addon, accountId, coworkerId) : detachVaultPaidAccount(addon, accountId, coworkerId)
        }
        case 'events':
            return setAgentWakeEvents(save.addon, save.coworkerId, save.accountId, save.events.map(event => storedAddonEvent(save.addon, event)))
        case 'places':
            return setPlaces(save.coworkerId, save.accountId, save.places)
        case 'mail': {
            const { agent } = await assertPermissionOnAgent(save.coworkerId, 'coworkers.edit')
            return setMailLevel(createServiceRoleClient(), agent, save.level)
        }
        case 'askBeforePosting':
            if (save.addon === 'x') {
                await assertXEntry(save.accountId)
                return void (await setVaultEntryAskBeforeWriting(save.accountId, save.on))
            }
            return setPaidAccountAskBeforePosting(save.accountId, save.on)
        case 'calls':
            return setJoinsCalls(save.coworkerId, save.on)
    }
}
