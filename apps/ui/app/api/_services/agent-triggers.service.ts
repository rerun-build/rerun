import 'server-only'
import { agentRowIdOf, requireLightSessionActor, type Actor } from '@/app/api/_auth/access'
import { appConnectNeed } from '@/app/api/_auth/permissions'
import { addonTriggersOf, keepTriggerToken, reconcileWakeTriggers, removeAddonTrigger, switchAddonTrigger, type AddonTrigger } from '@/lib/apps/wake-triggers'
import { createTrigger, deleteTrigger, getTrigger, listTriggers, rotateTriggerToken, updateTrigger, type TriggerCreateParams, type TriggerUpdateParams } from '@/lib/engine/client'
import type { EngineTrigger } from '@/lib/engine/types'
import { AppError } from '@/lib/i18n/action-error'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { engineSlug } from '@rerun/contracts'
import { resolveAgentTarget, type TargetNeed } from './chat.service'

// The triggers of a coworker, for whoever reads or changes one: the Triggers tab, the public API, the
// phone and the hub's MCP server. The trigger of an add-on (an account's events, a mail address) is
// changed through its setting, never alone, so both always say the same.

async function targetOf(agentId: string, need: TargetNeed, actor?: Actor) {
    const caller = actor ?? (await requireLightSessionActor())
    const [{ conn, engineAgentId }, id] = await Promise.all([resolveAgentTarget(agentId, need, caller), agentRowIdOf(agentId, caller.workspaceId)])
    return { caller, conn, engineAgentId, supabase: createServiceRoleClient(), agent: { id, workspace_id: caller.workspaceId, engine_agent_id: engineAgentId } }
}

// The events of an account belong to whoever may connect it, those of the address to whoever edits the coworker.
async function assertMaySwitch(agentId: string, trigger: AddonTrigger, caller: Actor): Promise<void> {
    if (trigger.addon !== 'email') await resolveAgentTarget(agentId, appConnectNeed(caller), caller)
}

// Named by the hub, which holds the settings: an engine older than the field says nothing of it. A
// trigger the machine could not pause wakes nobody once its setting is off, so it reads as off.
function withAddon(trigger: EngineTrigger, addons: Map<string, AddonTrigger>): EngineTrigger {
    const addon = addons.get(trigger.slug)
    return { ...trigger, managedBy: addon?.addon ?? null, enabled: trigger.enabled && (addon?.on ?? true) }
}

// Which add-on a trigger belongs to is the hub's to say, whatever a caller sends.
function ownParams<Params extends { managedBy?: string | null }>({ managedBy: _managedBy, ...own }: Params): Omit<Params, 'managedBy'> {
    return own
}

export async function listAgentTriggers(agentId: string, actor?: Actor): Promise<EngineTrigger[]> {
    const { conn, engineAgentId, supabase, agent } = await targetOf(agentId, 'use', actor)
    const triggers = await listTriggers(conn, engineAgentId)
    try {
        const current = (await reconcileWakeTriggers(supabase, conn, agent, triggers)) ? await listTriggers(conn, engineAgentId) : triggers
        const addons = await addonTriggersOf(supabase, agent.id)
        return current.map(trigger => withAddon(trigger, addons))
    } catch (err) {
        console.error(`[triggers] add-on triggers of coworker ${agent.id} not put in line with their settings`, err)
        return triggers
    }
}

export async function readAgentTrigger(agentId: string, slug: string, actor?: Actor): Promise<EngineTrigger> {
    const { conn, engineAgentId, supabase, agent } = await targetOf(agentId, 'use', actor)
    const [trigger, addons] = await Promise.all([getTrigger(conn, engineAgentId, slug), addonTriggersOf(supabase, agent.id)])
    return withAddon(trigger, addons)
}

// The engine keeps one trigger per name: one named like an add-on's would be written over it.
export async function createAgentTrigger(agentId: string, params: TriggerCreateParams, actor?: Actor): Promise<EngineTrigger> {
    const { conn, engineAgentId, supabase, agent } = await targetOf(agentId, 'coworkers.edit', actor)
    if ((await addonTriggersOf(supabase, agent.id)).has(engineSlug(params.name))) throw new AppError('triggerNameTaken')
    return createTrigger(conn, engineAgentId, ownParams(params))
}

export async function updateAgentTrigger(agentId: string, slug: string, params: TriggerUpdateParams, actor?: Actor): Promise<EngineTrigger> {
    const { caller, conn, engineAgentId, supabase, agent } = await targetOf(agentId, 'coworkers.edit', actor)
    const addon = (await addonTriggersOf(supabase, agent.id)).get(slug)
    if (!addon) return updateTrigger(conn, engineAgentId, slug, ownParams(params))

    // How the hub calls it is not the caller's to change.
    const { enabled, methods, verification, ...own } = ownParams(params)
    if (enabled !== undefined && enabled !== addon.on) {
        await assertMaySwitch(agentId, addon, caller)
        await switchAddonTrigger(supabase, agent, slug, addon, enabled)
    }
    const [trigger, addons] = await Promise.all([Object.values(own).some(value => value !== undefined) ? updateTrigger(conn, engineAgentId, slug, own) : getTrigger(conn, engineAgentId, slug), addonTriggersOf(supabase, agent.id)])
    return withAddon(trigger, addons)
}

export async function rotateAgentTriggerToken(agentId: string, slug: string, actor?: Actor): Promise<EngineTrigger> {
    const { conn, engineAgentId, supabase, agent } = await targetOf(agentId, 'coworkers.edit', actor)
    const trigger = await rotateTriggerToken(conn, engineAgentId, slug)
    const addon = (await addonTriggersOf(supabase, agent.id)).get(slug)
    if (addon) await keepTriggerToken(supabase, agent.id, addon, trigger.token)
    return trigger
}

export async function deleteAgentTrigger(agentId: string, slug: string, actor?: Actor): Promise<void> {
    const { caller, conn, engineAgentId, supabase, agent } = await targetOf(agentId, 'coworkers.edit', actor)
    const addon = (await addonTriggersOf(supabase, agent.id)).get(slug)
    if (!addon) return deleteTrigger(conn, engineAgentId, slug)
    await assertMaySwitch(agentId, addon, caller)
    await removeAddonTrigger(supabase, conn, agent, slug, addon)
}
