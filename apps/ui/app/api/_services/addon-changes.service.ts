import 'server-only'

import { mapWithConcurrency, READ_ONLY_OFF_TOOLS, reportBestEffortFailure, storedAddonEvent, type CoworkerMailLevel, type SetAddonMailLevelsInput } from '@rerun/contracts'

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

async function saveMailLevel(coworkerId: string, level: CoworkerMailLevel | 'on'): Promise<void> {
    const { agent } = await assertPermissionOnAgent(coworkerId, 'coworkers.edit')
    await setMailLevel(createServiceRoleClient(), agent, level)
}

// Each may start or pause a trigger on the workspace's one machine.
const MAIL_LEVELS_AT_ONCE = 4

// One refused, the others are still set: the first refusal is answered once all were tried, and a breakdown
// behind it is reported, since nobody is told of it.
async function saveMailLevels(levels: SetAddonMailLevelsInput['levels']): Promise<void> {
    const failures = await mapWithConcurrency(levels, MAIL_LEVELS_AT_ONCE, ({ coworkerId, level }) =>
        saveMailLevel(coworkerId, level).then(
            () => null,
            (error: unknown) => ({ coworkerId, error })
        )
    )
    const [first, ...others] = failures.filter(failure => failure !== null)
    for (const { coworkerId, error } of others) if (!(error instanceof AuthorizationError)) reportBestEffortFailure(error, 'addon mail levels', { coworkerId })
    if (first) throw first.error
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
        case 'mail':
            return saveMailLevel(save.coworkerId, save.level)
        case 'mailLevels':
            return saveMailLevels(save.levels)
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
