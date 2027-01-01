import 'server-only'

import { paidAppFlags } from '@rerun/cloud/apps.server'
import { meetingSlots, readMachine } from '@rerun/cloud/engines'
import { ADDON_RATE_KEYS, addonEventOf, agentAddress, agentKindPolicy, JOINABLE_MEETING_PROVIDERS, MEETING_PROVIDER_NAMES, permissionOpen, type AddonEventKey, type PermissionKey } from '@rerun/contracts'

import { actorFromContext, can, visibleSpaceIds, type Actor } from '@/app/api/_auth/access'
import { requireWorkspaceContext, type WorkspaceContext } from '@/app/api/_auth/ownership'
import { spaceIdsWhereCan } from '@/app/api/_auth/permissions'
import type { Tables } from '@/app/api/database.types'
import { byAddonOrder, type AddonAccount, type AddonAccountStatus, type AddonCost, type AddonCoworker, type AddonMember, type AddonNumber, type AddonPlace, type AddonView } from '@/components/addons/addon'
import { slackApi } from '@/lib/apps/slack/client'
import { openAppSecrets } from '@/lib/apps/slack/connections'
import { channelsOf as teamsChannelsOf, placeName } from '@/lib/apps/teams/chats'
import { botCredentialsOf } from '@/lib/apps/teams/connections'
import { APP_SLUGS, isCoworkerAppSlug, SLOT_HOLDING_STATUSES, type AppSlug, type CoworkerAppSlug } from '@/lib/apps/types'
import { accessOfRow, CHAT_ACCESS_COLUMNS, keepsChats } from '@/lib/apps/whatsapp/chat-access'
import { coworkerEmailDomainOf, workspaceReceivesMail } from '@/lib/email/coworker-address'
import { getAgent, listAgentTools } from '@/lib/engine/client'
import type { EngineConnection } from '@/lib/engine/types'
import { ensureForemanAgentRow } from '@/lib/foreman/agent-row'
import { workspaceHasChiefOfStaff } from '@/lib/foreman/availability.server'
import { managedCredits } from '@/lib/managed/billing'
import { X_PRICES } from '@/lib/managed/providers/x-pricing'
import { creditSoldServiceSlugs } from '@/lib/managed/registry'
import { askBeforeWritingOf } from '@/lib/vault/ask-before-writing'
import { meetsNeed } from '@/lib/workspace/feature-tools'
import { featuresForActor } from '@/lib/workspace/features.server'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { selectAll, selectMany } from '@/supabase/supabase-helpers'
import { accountHolders, accountInReach, paidAccountReach } from './paid-account-reach'
import { listVault } from './vault.service'
import { findWorkspaceEngine } from './workspace-engine.service'

// The seven add-ons as Settings › Add-ons shows them: what is connected, which coworkers use it, what
// wakes them, the rules and the price. Read in two goes: what the hub holds answers at once, what only
// the workspace's machine knows (who joins calls, the X accounts of its Vault) comes after. Every change
// goes through the path that already owned it (addon-changes.service.ts).

const AGENT_COLUMNS = ['id', 'name', 'kind', 'space_id', 'engine_agent_id', 'disabled_at', 'email_local_part', 'email_level', 'email_level_when_on'] as const
type AgentRow = Pick<Tables<'agents'>, (typeof AGENT_COLUMNS)[number]>
type Holds = (key: PermissionKey) => boolean
type Reader = { ctx: WorkspaceContext; actor: Actor; holds: Holds; team: Team; hasVault: boolean; hasCredits: boolean; editsCoworkers: boolean }
type Team = {
    // Every coworker of the workspace, the ones the caller may not see included.
    rowOf: Map<string, AgentRow>
    // Those it sees and that still run, the Chief of Staff first.
    seen: AgentRow[]
    locked: (key: PermissionKey) => Promise<(agent: AgentRow) => boolean>
}

async function readTeam(actor: Actor, holds: Holds): Promise<Team> {
    const supabase = createServiceRoleClient()
    const chiefOfStaff = await workspaceHasChiefOfStaff(actor.workspaceId)
    if (chiefOfStaff) await ensureForemanAgentRow(supabase, actor.workspaceId)
    const [{ data, error }, visible] = await Promise.all([selectAll(supabase, 'agents', AGENT_COLUMNS, { workspace_id: actor.workspaceId }, { column: 'created_at', ascending: true }), visibleSpaceIds(actor)])
    if (error) throw new Error(`Failed to read the coworkers of workspace ${actor.workspaceId}: ${error.message}`)
    const rows = data ?? []
    const isChief = (agent: AgentRow) => agentKindPolicy(agent.kind).reach === 'workspace'
    const sees = (agent: AgentRow) => (isChief(agent) ? chiefOfStaff && agent.kind === 'foreman' : agent.space_id !== null && !agent.disabled_at && (visible === 'all' || visible.has(agent.space_id)))
    const seen = rows.filter(sees)
    return {
        rowOf: new Map(rows.map(agent => [agent.id, agent])),
        seen: [...seen.filter(isChief), ...seen.filter(agent => !isChief(agent))],
        locked: async key => {
            const spaces = await spaceIdsWhereCan(actor, key)
            return agent => (isChief(agent) ? !(holds('chiefOfStaff.configure') && holds(key)) : spaces !== 'all' && !spaces.has(agent.space_id ?? ''))
        },
    }
}

const memberOf = (agent: AgentRow, locked: (agent: AgentRow) => boolean): AddonMember => ({ id: agentAddress(agent), name: agent.name, ...(locked(agent) ? { locked: true } : {}) })

// --- LinkedIn, WhatsApp, Slack, Telegram ---

const CONNECTION_COLUMNS = ['id', 'app_slug', 'label', 'status', 'unlisted_agent_id', 'ignore_unlisted', 'ask_before_posting'] as const
const BINDING_COLUMNS = ['agent_id', 'connection_id', 'wake_on_events', ...CHAT_ACCESS_COLUMNS] as const
type ConnectionRow = Pick<Tables<'app_connections'>, (typeof CONNECTION_COLUMNS)[number]>
type BindingRow = Pick<Tables<'app_connection_agents'>, (typeof BINDING_COLUMNS)[number]>

const ACCOUNT_STATUS: Record<string, AddonAccountStatus> = { connected: 'connected', needs_reconnect: 'signedOut', paused: 'paused', connecting: 'connecting' }

function appCost(slug: AppSlug, managed: boolean): AddonCost | null {
    if (isCoworkerAppSlug(slug)) return { kind: 'free' }
    if (managed) return null
    return slug === 'linkedin' ? { kind: 'monthly', slot: 'linkedin_slot', unit: 'account' } : { kind: 'monthly', slot: 'whatsapp_slot', unit: 'number' }
}

function limitsReading(binding: BindingRow): boolean {
    const access = accessOfRow(binding)
    return keepsChats(access) || access.keywords.length > 0 || access.types.length > 0 || access.readOnly
}

async function whatsappNumbers(connections: ConnectionRow[], bindings: BindingRow[], team: Team): Promise<AddonNumber[]> {
    const { data: routes, error } = await selectMany(createServiceRoleClient(), 'app_connection_routes', ['connection_id'] as const, { connection_id: connections.map(connection => connection.id) })
    if (error) throw new Error(`Failed to read the senders of the WhatsApp numbers: ${error.message}`)
    return connections.map(connection => ({
        accountId: connection.id,
        senders: (routes ?? []).filter(route => route.connection_id === connection.id).length,
        others: connection.unlisted_agent_id ? { name: team.rowOf.get(connection.unlisted_agent_id)?.name ?? '' } : connection.ignore_unlisted ? 'nobody' : 'everyone',
        limited: bindings.filter(binding => binding.connection_id === connection.id && limitsReading(binding)).length,
    }))
}

// A forum group is one row per topic: it is one place.
async function telegramGroups(connections: ConnectionRow[]): Promise<AddonPlace[]> {
    const { data, error } = await selectMany(createServiceRoleClient(), 'app_connection_chats', ['connection_id', 'chat_id', 'title', 'kind'] as const, { connection_id: connections.map(connection => connection.id), left_at: { isNull: true } }, { column: 'title', ascending: true })
    if (error) throw new Error(`Failed to read the Telegram groups: ${error.message}`)
    const places = new Map<string, AddonPlace>()
    for (const chat of data ?? []) {
        const key = `${chat.connection_id}:${chat.chat_id}`
        if (chat.kind !== 'private' && !places.has(key)) places.set(key, { id: String(chat.chat_id), name: chat.title ?? String(chat.chat_id), accountId: chat.connection_id })
    }
    return [...places.values()]
}

async function readApps({ ctx, actor, holds, team }: Reader): Promise<AddonView[]> {
    const flags = await paidAppFlags()
    const slugs = APP_SLUGS.filter(slug => flags[slug])
    if (slugs.length === 0) return []
    const supabase = createServiceRoleClient()
    const [{ data: rows, error }, reach, locked] = await Promise.all([
        selectMany(supabase, 'app_connections', CONNECTION_COLUMNS, { workspace_id: ctx.workspace.id, app_slug: [...slugs], status: [...SLOT_HOLDING_STATUSES] }, { column: 'created_at', ascending: true }),
        paidAccountReach(actor),
        team.locked('apps.connect'),
    ])
    if (error) throw new Error(`Failed to read the accounts of workspace ${ctx.workspace.id}: ${error.message}`)
    const { data: bound, error: unbound } = rows?.length ? await selectMany(supabase, 'app_connection_agents', BINDING_COLUMNS, { connection_id: rows.map(row => row.id) }, { column: 'created_at', ascending: true }) : { data: [], error: null }
    if (unbound) throw new Error(`Failed to read who uses the accounts of workspace ${ctx.workspace.id}: ${unbound.message}`)
    const bindings = bound ?? []
    const connections = (rows ?? []).filter(row => accountInReach(reach, bindings.filter(binding => binding.connection_id === row.id).map(binding => team.rowOf.get(binding.agent_id))))
    const paysForApps = holds('apps.paid')

    return Promise.all(
        slugs.map(async (slug): Promise<AddonView> => {
            const own = connections.filter(connection => connection.app_slug === slug)
            const isOwnBot = isCoworkerAppSlug(slug)
            const held = bindings.filter(binding => own.some(connection => connection.id === binding.connection_id))
            const coworkers = held.flatMap((binding): AddonCoworker[] => {
                const agent = team.seen.find(row => row.id === binding.agent_id)
                if (!agent) return []
                return [{ ...memberOf(agent, locked), accountId: binding.connection_id, events: binding.wake_on_events.flatMap(event => addonEventOf(slug, event) ?? []), ...(isOwnBot ? { places: binding.allowed_chats } : {}) }]
            })
            const accounts = own.map((connection): AddonAccount => {
                const holder = isOwnBot ? coworkers.find(coworker => coworker.accountId === connection.id) : undefined
                return { id: connection.id, name: connection.label, status: ACCOUNT_STATUS[connection.status] ?? 'signedOut', ...(holder ? { coworkerId: holder.id } : {}) }
            })
            return {
                slug,
                connected: accounts.length > 0,
                accounts,
                coworkers,
                team: team.seen.map(agent => memberOf(agent, locked)),
                ...(slug === 'telegram' && own.length ? { places: await telegramGroups(own) } : {}),
                rules: {
                    ...(isOwnBot || own.length === 0 ? {} : { askBeforePosting: own.every(connection => connection.ask_before_posting) }),
                    ...(slug === 'whatsapp' && own.length && paysForApps ? { numbers: await whatsappNumbers(own, held, team) } : {}),
                },
                cost: appCost(slug, !!ctx.workspace.organization_id),
                locked: { connection: !paysForApps, rules: !paysForApps },
            }
        }),
    )
}

// --- Email ---

async function readEmail({ ctx, holds, team }: Reader): Promise<AddonView | null> {
    const domain = await coworkerEmailDomainOf(ctx.workspace.id)
    if (!domain) return null
    const [receivesMail, locked] = await Promise.all([workspaceReceivesMail(createServiceRoleClient(), ctx.workspace.id), team.locked('coworkers.edit')])
    return {
        slug: 'email',
        connected: true,
        base: domain,
        accounts: [{ id: domain, name: domain, status: 'connected' }],
        everyCoworker: true,
        coworkers: team.seen.map(agent => ({
            ...memberOf(agent, locked),
            ...(agent.email_local_part ? { detail: `${agent.email_local_part}@${domain}` } : {}),
            events: agent.email_level === 'off' ? [] : ['mail'],
            // Switched off, the level it takes back once on again.
            mail: (agent.email_level === 'off' ? agent.email_level_when_on : agent.email_level) === 'strict' ? 'strict' : 'open',
        })),
        team: [],
        rules: { receivesMail },
        cost: { kind: 'included' },
        locked: { rules: !holds('workspace.settings') },
    }
}

async function reader(): Promise<Reader> {
    const ctx = await requireWorkspaceContext()
    const actor = actorFromContext(ctx)
    const features = await featuresForActor(actor)
    const holds: Holds = key => can(actor, key) && permissionOpen(features, key)
    return { ctx, actor, holds, team: await readTeam(actor, holds), hasVault: features.vault, hasCredits: features.credits, editsCoworkers: meetsNeed(features, { coworkerConfig: 'edit' }) }
}

/** What the hub holds, with the add-ons of the machine still to be read. */
export async function readAddons(): Promise<AddonView[]> {
    const caller = await reader()
    const [apps, email, engine] = await Promise.all([readApps(caller), readEmail(caller), findWorkspaceEngine(caller.ctx.workspace.id)])
    const waiting: AddonView[] = engine ? [blankMeetings('loading'), ...(sellsX(caller) ? [blankX('loading')] : [])] : []
    return [...apps, ...(email ? [email] : []), ...waiting].sort(byAddonOrder)
}

// --- Meetings and X, read on the machine ---

const blankMeetings = (machine?: AddonView['machine']): AddonView => ({ slug: 'meetings', connected: true, machine, base: JOINABLE_MEETING_PROVIDERS.map(provider => MEETING_PROVIDER_NAMES[provider]).join(', '), accounts: [], everyCoworker: true, coworkers: [], team: [], rules: {}, cost: { kind: 'included' } })

const X_SLUG = 'x'

const sellsX = ({ hasVault, hasCredits }: Reader) => hasVault && hasCredits && creditSoldServiceSlugs().includes(X_SLUG) && managedCredits(X_PRICES.post) !== null

const xCost = (): AddonCost => ({ kind: 'credits', rates: ADDON_RATE_KEYS.map(key => ({ key, credits: managedCredits(X_PRICES[key]) ?? 0 })) })

const blankX = (machine?: AddonView['machine']): AddonView => ({ slug: 'x', connected: false, machine, accounts: [], coworkers: [], team: [], rules: {}, cost: xCost() })

// Null on an engine that knows no meetings.
async function readMeetings(conn: EngineConnection, { ctx, team, editsCoworkers }: Reader): Promise<AddonView | null> {
    const running = team.seen.filter((agent): agent is AgentRow & { engine_agent_id: string } => agent.engine_agent_id !== null)
    if (running.length === 0) return blankMeetings()
    const families = await listAgentTools(conn, running[0].engine_agent_id)
    if (!families.some(family => family.family === 'meetings')) return null
    const [reads, mayNotEdit, calls, machine] = await Promise.all([Promise.allSettled(running.map(async agent => ({ agent, config: (await getAgent(conn, agent.engine_agent_id)).config }))), team.locked('coworkers.edit'), meetingSlots(ctx.workspace.id), readMachine(ctx.workspace.id)])
    // A coworker that did not answer is left out: shown off, it would read as a setting.
    const failed = reads.filter(read => read.status === 'rejected')
    if (failed.length === reads.length) throw failed[0].reason
    if (failed.length > 0) console.warn(`[addons] ${failed.length} coworker(s) of workspace ${ctx.workspace.id} not read for the meetings`, failed[0].reason)
    const configs = reads.flatMap(read => (read.status === 'fulfilled' ? [read.value] : []))
    const locked = (agent: AgentRow) => !editsCoworkers || mayNotEdit(agent)
    const invited: AddonEventKey[] = ['meetingInvite']
    return {
        ...blankMeetings(),
        coworkers: configs.map(({ agent, config }) => ({ ...memberOf(agent, locked), events: config.tools.meetings && !config.readOnly ? invited : [], ...(agent.email_level === 'off' ? { unreached: true } : {}) })),
        rules: calls !== null && machine ? { callsAtOnce: { calls, machine: machine.size } } : {},
    }
}

async function readX(actor: Actor): Promise<AddonView> {
    const vault = await listVault(actor)
    const entries = vault.entries.filter(entry => entry.slug === X_SLUG)
    const member = (coworker: { id: string; name: string }): AddonMember => ({ id: coworker.id, name: coworker.name, ...(vault.coworkers.find(other => other.id === coworker.id)?.canManage ? {} : { locked: true }) })
    return {
        ...blankX(),
        connected: entries.length > 0,
        accounts: entries.map(entry => ({ id: entry.id, name: entry.customLabel ?? entry.label ?? null, status: entry.status === 'active' ? 'connected' : 'signedOut', ...(entry.canChange ? {} : { locked: true }) })),
        coworkers: entries.flatMap(entry => (entry.sharedWithAll ? vault.coworkers.map(coworker => ({ ...member(coworker), locked: true })) : entry.coworkers.map(member)).map(coworker => ({ ...coworker, accountId: entry.id, events: [] }))),
        team: vault.coworkers.map(member),
        rules: entries.length ? { askBeforePosting: entries.every(entry => askBeforeWritingOf(entry).askBeforeWriting) } : {},
        locked: { connection: !vault.canAdd, rules: entries.some(entry => !entry.canChange) },
    }
}

// An add-on whose reading failed stays on the page, greyed: said "off" it would read as a setting.
async function orOff(read: Promise<AddonView | null>, blank: (machine: 'off') => AddonView): Promise<AddonView | null> {
    try {
        return await read
    } catch (err) {
        console.warn(`[addons] ${blank('off').slug} not read on the machine`, err instanceof Error ? err.message : err)
        return blank('off')
    }
}

export async function readMachineAddons(): Promise<AddonView[]> {
    const caller = await reader()
    const engine = await findWorkspaceEngine(caller.ctx.workspace.id)
    if (!engine) return []
    const views = await Promise.all([orOff(readMeetings(engine.conn, caller), blankMeetings), sellsX(caller) ? orOff(readX(caller.actor), blankX) : null])
    return views.filter(view => view !== null)
}

// --- The channels of Slack and Teams, asked of each ---

const CHANNELS_PAGE = 200
const CHANNELS_MAX_PAGES = 10
type ChannelsPage = { channels?: { id: string; name?: string }[]; response_metadata?: { next_cursor?: string } }

async function slackChannelsOf(botToken: string, accountId: string): Promise<AddonPlace[]> {
    const places: AddonPlace[] = []
    let cursor: string | undefined
    for (let page = 0; page < CHANNELS_MAX_PAGES; page += 1) {
        const answer = await slackApi<ChannelsPage>('users.conversations', botToken, { types: 'public_channel,private_channel', exclude_archived: true, limit: CHANNELS_PAGE, cursor })
        places.push(...(answer.channels ?? []).map(channel => ({ id: channel.id, name: `#${channel.name ?? channel.id}`, accountId })))
        cursor = answer.response_metadata?.next_cursor || undefined
        if (!cursor) break
    }
    return places
}

type OwnAppRow = Pick<Tables<'app_connections'>, 'id' | 'provider_account_id' | 'provider_credentials'>

// The channels of each coworker's own app. One whose app its provider turned away has none.
async function readChannels(slug: CoworkerAppSlug, channelsOf: (row: OwnAppRow) => Promise<AddonPlace[]>): Promise<AddonPlace[]> {
    const ctx = await requireWorkspaceContext()
    const reach = await paidAccountReach(actorFromContext(ctx))
    const supabase = createServiceRoleClient()
    const { data: rows, error } = await selectMany(supabase, 'app_connections', ['id', 'provider_account_id', 'provider_credentials'] as const, { workspace_id: ctx.workspace.id, app_slug: slug, status: 'connected' })
    if (error) throw new Error(error.message)
    const holders = await accountHolders(supabase, reach, (rows ?? []).map(row => row.id))
    const read = await Promise.all(
        (rows ?? [])
            .filter(row => holders.inReach(row.id))
            .map(row =>
                channelsOf(row).catch(err => {
                    console.warn(`[addons] ${slug} channels not read`, err instanceof Error ? err.message : err)
                    return []
                }),
            ),
    )
    return read.flat()
}

export function readSlackChannels(): Promise<AddonPlace[]> {
    return readChannels('slack', async row => {
        const botToken = openAppSecrets(row.provider_credentials)?.botToken
        return botToken ? slackChannelsOf(botToken, row.id) : []
    })
}

export function readTeamsChannels(): Promise<AddonPlace[]> {
    return readChannels('teams', async row => {
        const bot = botCredentialsOf(row)
        const places = bot ? await teamsChannelsOf(createServiceRoleClient(), row.id, bot) : []
        return places.map(place => ({ id: place.channel.id, name: placeName(place), accountId: row.id }))
    })
}
