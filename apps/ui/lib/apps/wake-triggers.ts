import { ADDON_EVENTS, storedAddonEvent, type AddonSlug, type CoworkerMailLevel } from '@rerun/contracts'
import type { SupabaseClient } from '@supabase/supabase-js'

import type { Database } from '@/app/api/database.types'
import { getWorkspaceConnection } from '@/app/api/_services/workspace-engine.service'
import { workspaceBrand } from '@/lib/brand/workspace'
import { AppError } from '@/lib/i18n/action-error'
import { EMAIL_TRIGGER_BODY, EMAIL_TRIGGER_DESCRIPTION, EMAIL_TRIGGER_NAME } from '@/lib/email/wake-trigger'
import { createTrigger, deleteTrigger, EngineRequestError, getTrigger, updateTrigger } from '@/lib/engine/client'
import type { EngineConnection, EngineTrigger } from '@/lib/engine/types'
import { selectMany, selectMaybeSingle } from '@/supabase/supabase-helpers'
import { dropWakeTrigger } from './bindings'
import { isLinkupSlug, linkupApp, linkupSlugs } from './registry'
import { isAppSlug, type AppSlug } from './types'

type Client = SupabaseClient<Database>
type BindingUpdate = Database['public']['Tables']['app_connection_agents']['Update']
type AgentUpdate = Database['public']['Tables']['agents']['Update']

// What wakes a coworker is one setting of the hub (the events of an account, the level of its mail
// address), and the engine runs it through a trigger. This file is the only one that puts the second in
// line with the first:
//   - the setting is switched on: its trigger is there, on, with the token the hub holds;
//   - the setting is switched off: its trigger is paused, with the text the customer may have rewritten;
//   - the setting is on and its trigger was found paused: somebody paused it there, so the setting is
//     switched off rather than waking a coworker that was told to rest;
//   - the setting is on and its trigger is gone, or no longer takes the hub's call: it is put back.

export type WakingAgent = { id: string; workspace_id: number; engine_agent_id: string | null }
type RunningAgent = WakingAgent & { engine_agent_id: string }
export type StoredTrigger = { slug: string; token: string }
type SettingTrigger = { addon: AddonSlug; name: string; description: string; body: string; isOurs(body: string): boolean }

async function liveTrigger(conn: EngineConnection, engineAgentId: string, slug: string): Promise<EngineTrigger | null> {
    try {
        return await getTrigger(conn, engineAgentId, slug)
    } catch (err) {
        if (err instanceof EngineRequestError && err.status === 404) return null
        throw err
    }
}

// The trigger to call, or null when it was found paused and `turnOn` does not ask to start it again.
async function settleTrigger(conn: EngineConnection, engineAgentId: string, live: EngineTrigger | null, wanted: SettingTrigger, { turnOn }: { turnOn: boolean }): Promise<StoredTrigger | null> {
    if (!live) {
        const created = await createTrigger(conn, engineAgentId, { name: wanted.name, description: wanted.description, body: wanted.body, methods: ['POST'], enabled: true, verification: null, managedBy: wanted.addon })
        if (!created.token) throw new Error(`The engine gave the trigger "${wanted.name}" no token`)
        return { slug: created.slug, token: created.token }
    }
    if (!live.enabled && !turnOn) return null
    const patch = {
        ...(live.enabled && live.token ? {} : { enabled: true }),
        ...(live.verification || live.unreadableVerification ? { verification: null } : {}),
        ...(live.methods.includes('POST') ? {} : { methods: [...live.methods, 'POST' as const] }),
        ...(live.body !== wanted.body && wanted.isOurs(live.body) ? { body: wanted.body } : {}),
        // An engine older than the field sends none at all: there is nothing to set there.
        ...(live.managedBy === null ? { managedBy: wanted.addon } : {}),
    }
    const settled = Object.keys(patch).length > 0 ? await updateTrigger(conn, engineAgentId, live.slug, patch) : live
    return { slug: settled.slug, token: settled.token }
}

// Best effort: a machine that is off or gone calls no trigger, and the hub calls none for a setting that is off.
async function pauseTrigger(agent: WakingAgent, slug: string): Promise<void> {
    if (!agent.engine_agent_id) return
    try {
        await updateTrigger(await getWorkspaceConnection(agent.workspace_id), agent.engine_agent_id, slug, { enabled: false })
    } catch (err) {
        if (err instanceof EngineRequestError && err.status === 404) return
        console.warn(`[wake-triggers] trigger ${slug} of coworker ${agent.id} not paused`, err instanceof Error ? err.message : err)
    }
}

// --- The events of an account ---

const BINDING_COLUMNS = ['connection_id', 'app_slug', 'wake_on_events', 'trigger_slug', 'trigger_token'] as const
type Binding = { connection_id: string; app_slug: string; wake_on_events: string[]; trigger_slug: string | null; trigger_token: string | null }

async function bindingsOf(supabase: Client, agentId: string): Promise<Binding[]> {
    const { data, error } = await selectMany(supabase, 'app_connection_agents', BINDING_COLUMNS, { agent_id: agentId })
    if (error) throw new Error(error.message)
    return data ?? []
}

async function saveBinding(supabase: Client, agentId: string, connectionId: string, change: BindingUpdate): Promise<void> {
    const { error } = await supabase
        .from('app_connection_agents')
        .update<BindingUpdate>({ ...change, updated_at: new Date().toISOString() })
        .eq('agent_id', agentId)
        .eq('connection_id', connectionId)
    if (error) throw new Error(error.message)
}

// The engine keeps one trigger per name: a second account's under the same name would be the first
// one's, and turning either off would silence both.
async function accountTriggerName(supabase: Client, name: string, bindings: Binding[], own: Binding): Promise<string> {
    const taken = bindings.some(other => other.connection_id !== own.connection_id && other.app_slug === own.app_slug && other.trigger_slug)
    if (!taken) return name
    const { data: connection } = await selectMaybeSingle(supabase, 'app_connections', ['provider_member_id'] as const, { id: own.connection_id })
    return `${name} (${connection?.provider_member_id ?? own.connection_id})`
}

const storedEventsOf = (slug: AppSlug) => ADDON_EVENTS[slug].map(event => storedAddonEvent(slug, event))

// Every list of events a trigger's text may have been written for, in any order they were switched on.
function orderedChoices(events: readonly string[]): string[][] {
    return events.flatMap(event => [[event], ...orderedChoices(events.filter(other => other !== event)).map(rest => [event, ...rest])])
}

// The events a text of ours was written for, null for one the customer rewrote.
export function eventsOfWakeText(slug: AppSlug, body: string): string[] | null {
    if (!isLinkupSlug(slug)) return null
    const app = linkupApp(slug)
    return orderedChoices(storedEventsOf(slug)).find(events => app.wakeTrigger.prompt(events) === body) ?? null
}

async function accountTrigger(supabase: Client, workspaceId: number, bindings: Binding[], own: Binding, slug: AppSlug, events: string[]): Promise<SettingTrigger> {
    const app = linkupApp(slug)
    const [name, brand] = await Promise.all([accountTriggerName(supabase, app.wakeTrigger.name, bindings, own), workspaceBrand(workspaceId)])
    return { addon: slug, name, description: app.wakeTrigger.description(brand.name), body: app.wakeTrigger.prompt(events), isOurs: body => eventsOfWakeText(slug, body) !== null }
}

/**
 * Sets the events of one account that wake a coworker. Slack and Telegram wake it through its own
 * conversation, with no trigger on the engine: only the setting is written.
 */
export async function setAccountEvents(supabase: Client, agent: WakingAgent, slug: AppSlug, connectionId: string, events: string[]): Promise<void> {
    const bindings = await bindingsOf(supabase, agent.id)
    const own = bindings.find(binding => binding.connection_id === connectionId)
    if (!own) return
    if (!isLinkupSlug(slug)) return saveBinding(supabase, agent.id, connectionId, { wake_on_events: events })
    if (events.length === 0) {
        await saveBinding(supabase, agent.id, connectionId, { wake_on_events: [] })
        if (own.trigger_slug) await pauseTrigger(agent, own.trigger_slug)
        return
    }
    if (!agent.engine_agent_id) throw new AppError('coworkerNotRunning')
    const conn = await getWorkspaceConnection(agent.workspace_id)
    const live = own.trigger_slug ? await liveTrigger(conn, agent.engine_agent_id, own.trigger_slug) : null
    const trigger = await settleTrigger(conn, agent.engine_agent_id, live, await accountTrigger(supabase, agent.workspace_id, bindings, own, slug, events), { turnOn: true })
    await saveBinding(supabase, agent.id, connectionId, { wake_on_events: events, trigger_slug: trigger?.slug, trigger_token: trigger?.token })
}

async function settleAccount(supabase: Client, conn: EngineConnection, agent: RunningAgent, bindings: Binding[], own: Binding, live: EngineTrigger | null): Promise<StoredTrigger | null> {
    if (own.wake_on_events.length === 0 || !isAppSlug(own.app_slug) || !isLinkupSlug(own.app_slug)) return null
    const trigger = await settleTrigger(conn, agent.engine_agent_id, live, await accountTrigger(supabase, agent.workspace_id, bindings, own, own.app_slug, own.wake_on_events), { turnOn: false })
    if (!trigger) await saveBinding(supabase, agent.id, own.connection_id, { wake_on_events: [] })
    else if (trigger.slug !== own.trigger_slug || trigger.token !== own.trigger_token) await saveBinding(supabase, agent.id, own.connection_id, { trigger_slug: trigger.slug, trigger_token: trigger.token })
    return trigger
}

// The engine turned the call of an event away: the trigger to call instead, or null when the coworker
// is not to be woken any more.
export async function repairAccountTrigger(supabase: Client, conn: EngineConnection, agent: RunningAgent, connectionId: string): Promise<StoredTrigger | null> {
    const bindings = await bindingsOf(supabase, agent.id)
    const own = bindings.find(binding => binding.connection_id === connectionId)
    if (!own) return null
    return settleAccount(supabase, conn, agent, bindings, own, own.trigger_slug ? await liveTrigger(conn, agent.engine_agent_id, own.trigger_slug) : null)
}

// --- A coworker's own mail address ---

const MAIL_COLUMNS = ['email_level', 'email_level_when_on', 'email_trigger_slug', 'email_trigger_token'] as const
const EMAIL_TRIGGER: SettingTrigger = { addon: 'email', name: EMAIL_TRIGGER_NAME, description: EMAIL_TRIGGER_DESCRIPTION, body: EMAIL_TRIGGER_BODY, isOurs: () => false }

async function saveMail(supabase: Client, agentId: string, change: AgentUpdate): Promise<void> {
    const { error } = await supabase.from('agents').update<AgentUpdate>(change).eq('id', agentId)
    if (error) throw new Error(`Failed to save the mail settings of coworker ${agentId}: ${error.message}`)
}

/**
 * What a mail may make a coworker do. `on` gives back the level it had before it was switched off. Its
 * trigger is made by the first mail that wakes it, so there may be none yet.
 */
export async function setMailLevel(supabase: Client, agent: WakingAgent, asked: CoworkerMailLevel | 'on'): Promise<void> {
    const { data: mail, error } = await selectMaybeSingle(supabase, 'agents', MAIL_COLUMNS, { id: agent.id })
    if (error || !mail) throw new Error(`Failed to read the mail settings of coworker ${agent.id}: ${error?.message ?? 'not found'}`)
    const wasOn = mail.email_level === 'off' ? null : mail.email_level
    const level = asked === 'on' ? (wasOn ?? mail.email_level_when_on ?? 'open') : asked
    if (level === mail.email_level) return
    if (level === 'off') {
        await saveMail(supabase, agent.id, { email_level: 'off', email_level_when_on: wasOn })
        if (mail.email_trigger_slug) await pauseTrigger(agent, mail.email_trigger_slug)
        return
    }
    // Started before the level is saved: with the machine off the setting stays off, and can be tried again.
    const trigger = wasOn || !mail.email_trigger_slug ? null : await startMailTrigger(agent, mail.email_trigger_slug)
    await saveMail(supabase, agent.id, { email_level: level, email_level_when_on: null, ...(trigger ? { email_trigger_slug: trigger.slug, email_trigger_token: trigger.token } : {}) })
}

async function startMailTrigger(agent: WakingAgent, slug: string): Promise<StoredTrigger | null> {
    if (!agent.engine_agent_id) return null
    const conn = await getWorkspaceConnection(agent.workspace_id)
    const live = await liveTrigger(conn, agent.engine_agent_id, slug)
    return live && settleTrigger(conn, agent.engine_agent_id, live, EMAIL_TRIGGER, { turnOn: true })
}

async function settleMail(supabase: Client, conn: EngineConnection, agent: RunningAgent, mail: { email_level: string; email_trigger_slug: string | null; email_trigger_token: string | null }, live: EngineTrigger | null): Promise<StoredTrigger | null> {
    const trigger = await settleTrigger(conn, agent.engine_agent_id, live, EMAIL_TRIGGER, { turnOn: false })
    if (!trigger) await saveMail(supabase, agent.id, { email_level: 'off', email_level_when_on: mail.email_level })
    else if (trigger.slug !== mail.email_trigger_slug || trigger.token !== mail.email_trigger_token) await saveMail(supabase, agent.id, { email_trigger_slug: trigger.slug, email_trigger_token: trigger.token })
    return trigger
}

// The trigger a mail wakes the coworker with, or null when it was paused: its address is then switched
// off. Without `refused`, the one the hub holds is taken as it is.
export async function mailTrigger(supabase: Client, conn: EngineConnection, agent: RunningAgent, { refused }: { refused: boolean }): Promise<StoredTrigger | null> {
    const { data: mail, error } = await selectMaybeSingle(supabase, 'agents', MAIL_COLUMNS, { id: agent.id })
    if (error || !mail) throw new Error(`Failed to read the mail settings of coworker ${agent.id}: ${error?.message ?? 'not found'}`)
    if (!refused && mail.email_trigger_slug && mail.email_trigger_token) return { slug: mail.email_trigger_slug, token: mail.email_trigger_token }
    return settleMail(supabase, conn, agent, mail, mail.email_trigger_slug ? await liveTrigger(conn, agent.engine_agent_id, mail.email_trigger_slug) : null)
}

// --- From the trigger back to its setting ---

export type AddonTrigger = { addon: 'email'; on: boolean } | { addon: AppSlug; on: boolean; connectionId: string; events: string[] }

// The triggers of a coworker that belong to an add-on, by slug.
export async function addonTriggersOf(supabase: Client, agentId: string): Promise<Map<string, AddonTrigger>> {
    const [bindings, { data: mail, error }] = await Promise.all([bindingsOf(supabase, agentId), selectMaybeSingle(supabase, 'agents', ['email_level', 'email_trigger_slug'] as const, { id: agentId })])
    if (error) throw new Error(error.message)
    const triggers = new Map<string, AddonTrigger>()
    for (const binding of bindings) if (binding.trigger_slug && isAppSlug(binding.app_slug)) triggers.set(binding.trigger_slug, { addon: binding.app_slug, on: binding.wake_on_events.length > 0, connectionId: binding.connection_id, events: binding.wake_on_events })
    if (mail?.email_trigger_slug) triggers.set(mail.email_trigger_slug, { addon: 'email', on: mail.email_level !== 'off' })
    return triggers
}

// Its token was changed on the engine by a person: the hub calls it with the new one.
export async function keepTriggerToken(supabase: Client, agentId: string, trigger: AddonTrigger, token: string): Promise<void> {
    if (trigger.addon === 'email') return saveMail(supabase, agentId, { email_trigger_token: token })
    return saveBinding(supabase, agentId, trigger.connectionId, { trigger_token: token })
}

// A person deletes the trigger: the setting goes off with it, and switched on again it makes a new one.
export async function removeAddonTrigger(supabase: Client, conn: EngineConnection, agent: RunningAgent, triggerSlug: string, trigger: AddonTrigger): Promise<void> {
    if (trigger.addon !== 'email') return dropWakeTrigger(supabase, agent.workspace_id, agent.id, trigger.connectionId, trigger.addon)
    await setMailLevel(supabase, agent, 'off')
    await deleteTrigger(conn, agent.engine_agent_id, triggerSlug)
    await saveMail(supabase, agent.id, { email_trigger_slug: null, email_trigger_token: null })
}

/**
 * Switches the setting behind an add-on's trigger, for a caller that only knows the trigger (the public
 * API, an older mobile build). Switched on with no event left, it takes back the ones its text was
 * written for, or its first event.
 */
export async function switchAddonTrigger(supabase: Client, agent: RunningAgent, triggerSlug: string, trigger: AddonTrigger, on: boolean): Promise<void> {
    if (trigger.addon === 'email') return setMailLevel(supabase, agent, on ? 'on' : 'off')
    if (!on) return setAccountEvents(supabase, agent, trigger.addon, trigger.connectionId, [])
    if (trigger.events.length > 0) return setAccountEvents(supabase, agent, trigger.addon, trigger.connectionId, trigger.events)
    const live = await liveTrigger(await getWorkspaceConnection(agent.workspace_id), agent.engine_agent_id, triggerSlug)
    const events = (live && eventsOfWakeText(trigger.addon, live.body)) ?? storedEventsOf(trigger.addon).slice(0, 1)
    return setAccountEvents(supabase, agent, trigger.addon, trigger.connectionId, events)
}

/**
 * Puts every add-on trigger of a coworker in line with its setting, from the list the engine just gave:
 * run when its triggers are read, so what was paused or deleted before the hub kept the two together is
 * settled then. Answers whether anything moved.
 */
export async function reconcileWakeTriggers(supabase: Client, conn: EngineConnection, agent: RunningAgent, live: EngineTrigger[]): Promise<boolean> {
    const bySlug = new Map(live.map(trigger => [trigger.slug, trigger]))
    const [bindings, { data: mail, error }] = await Promise.all([bindingsOf(supabase, agent.id), selectMaybeSingle(supabase, 'agents', MAIL_COLUMNS, { id: agent.id })])
    if (error) throw new Error(error.message)
    const inLine = (trigger: EngineTrigger | null | undefined, token: string | null) => !!trigger && trigger.enabled && trigger.token === token && !trigger.verification && !trigger.unreadableVerification && trigger.managedBy !== null

    let moved = false
    for (const own of bindings) {
        if (own.wake_on_events.length === 0 || !(linkupSlugs() as string[]).includes(own.app_slug)) continue
        const trigger = own.trigger_slug ? (bySlug.get(own.trigger_slug) ?? null) : null
        if (inLine(trigger, own.trigger_token)) continue
        await settleAccount(supabase, conn, agent, bindings, own, trigger)
        moved = true
    }
    const mailOwn = mail?.email_trigger_slug ? bySlug.get(mail.email_trigger_slug) : null
    if (mail && mail.email_level !== 'off' && mailOwn && !inLine(mailOwn, mail.email_trigger_token)) {
        await settleMail(supabase, conn, agent, mail, mailOwn)
        moved = true
    }
    return moved
}
