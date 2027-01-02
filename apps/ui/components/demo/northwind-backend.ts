import { connectionsListSchema, connectionSummarySchema, DEFAULT_AI_DATA, type Conversation, type OpenChats, type SessionHistoryPage, type ThreadPage, type ThreadRow, type AgentHealthResult } from '@rerun/contracts'

import type { Database } from '@/app/api/database.types'
import { listConversationRoutineRunsAction } from '@/app/api/_actions/conversation-routine-runs.actions'
import { loadCheckinPointsAction } from '@/app/api/_actions/foreman-checkins.actions'
import { listMentionMembersAction } from '@/app/api/_actions/members.actions'
import { fetchSessionFeedbackAction } from '@/app/api/_actions/message-feedback.actions'
import { readRoutineOfferAction } from '@/app/api/_actions/routine-offer.actions'
import { listSkillProposalsAction } from '@/app/api/_actions/skill-proposal.actions'
import { findIdleSessionsAction, peekPendingRequestsAction } from '@/app/api/_actions/session.actions'
import { refreshAiConnectionsAction } from '@/app/api/_actions/workspace-connection.actions'
import type { DesktopSocket } from '@/app/api/_actions/desktop.actions'
import type { BootLine, BootParts } from '@/app/api/bootstrap/parts'
import type { HubReadAnswer, HubReadArgs, HubReadLine, HubReadName } from '@/app/api/reads/reads'
import type { HistoryMessage } from '@/lib/chat/engine-history'
import type { SessionSnapshot, TranscriptTail } from '@/lib/chat/session-snapshot'
import { answering, unanswered, type DemoBackend, type DemoRow } from '@/lib/demo/backend'
import { randomUuid } from '@/lib/random-uuid'

import { ADDON_ACTIONS, ADDON_PARTS } from './northwind-addons'
import { BRAIN_ACTIONS, BRAIN_BOOT } from './northwind-brain'
import { CAPABILITIES_ACTIONS, CAPABILITIES_BOOT } from './northwind-capabilities'
import { CARD_ACTIONS, emailOf } from './northwind-card'
import { SETTINGS_ACTIONS, SETTINGS_ROUTES } from './northwind-settings'
import { SHARED_ACTIONS, SHARED_BOOT, SHARED_READS } from './northwind-shared'
import { VAULT_ACTIONS, VAULT_BOOT, VAULT_ROUTES } from './northwind-vault'
import { AGENTS, conversationOf, FOREMAN_GENERAL_ID, FOREMAN_ID, FOREMAN_ROW, FOREMAN_SESSIONS, GENERALS, SESSIONS, SPACE_IDS, SPACES, sessionsOf, type DemoMessage } from './northwind'

type Session = Database['public']['Tables']['sessions']['Row']

const ALL_SESSIONS: Session[] = [...SESSIONS, ...GENERALS, ...FOREMAN_SESSIONS.map(({ row }) => row)]
const sessionOf = (id: string) => ALL_SESSIONS.find(session => session.id === id)

function historyOf(messages: DemoMessage[], session: Session): HistoryMessage[] {
    const end = Date.parse(session.updated_at)
    return messages.map((message, index) => ({
        id: `${session.id}-${index}`,
        role: message.from,
        parts: [{ type: 'text', text: message.text }],
        metadata: { createdAt: new Date(end - (messages.length - 1 - index) * 90_000).toISOString() },
    }))
}

function messagesOf(session: Session): HistoryMessage[] {
    const foreman = FOREMAN_SESSIONS.find(({ row }) => row.id === session.id)
    if (foreman) return historyOf(foreman.messages, session)
    if (session.kind === 'general') {
        const latest = sessionsOf(session.agent_id).at(-1)
        return latest ? historyOf(conversationOf(latest), session) : []
    }
    return historyOf(conversationOf(session), session)
}

// What a visitor sent and the answer it got, by conversation, for as long as the page lives: a
// conversation opened again shows them.
const sentTurns = new Map<string, HistoryMessage[]>()

type ReadSession = Pick<Session, 'agent_id' | 'title' | 'archived_at'>

// The conversations a visitor started, for as long as the page lives too.
const startedSessions = new Map<string, ReadSession>()

// What the visitor read and marked unread. As the trigger of the table does, a write that says nothing of
// the mark is a read and erases it.
const sessionReads: DemoRow[] = []

function recordReads(rows: DemoRow[]): DemoRow[] {
    const now = new Date().toISOString()
    return rows.map(({ session_id, user_id, marked_unread_at }) => {
        const session: ReadSession | undefined = sessionOf(String(session_id)) ?? startedSessions.get(String(session_id))
        const read = { session_id, user_id, seen_at: now, marked_unread_at: marked_unread_at ? now : null, session: session ? { agent_id: session.agent_id, title: session.title, archived_at: session.archived_at } : null }
        const held = sessionReads.findIndex(row => row.session_id === session_id)
        sessionReads.splice(held === -1 ? sessionReads.length : held, 1, read)
        return read
    })
}

const DEMO_REPLY = 'This is Northwind, a demo workspace. Start a trial to give me real work.'

function textMessage(id: string, role: HistoryMessage['role'], text: string, createdAt: number): HistoryMessage {
    return { id, role, parts: [{ type: 'text', text }], metadata: { createdAt: new Date(createdAt).toISOString() } }
}

// The answer of a send, streamed as the hub streams a run: the fixed line, a few words at a time. No run
// id, so nothing reconnects to a run that does not exist; a new conversation gets its id.
function reply(body: unknown, fallbackSessionId: string | null): Response {
    const { agentId, sessionId, text } = (body ?? {}) as { agentId?: string; sessionId?: string | null; text?: string }
    const conversationId = sessionId ?? fallbackSessionId ?? randomUuid()
    if (agentId && !sessionOf(conversationId) && !startedSessions.has(conversationId)) startedSessions.set(conversationId, { agent_id: agentId, title: text ?? '', archived_at: null })
    const now = Date.now()
    const turns = sentTurns.get(conversationId) ?? []
    sentTurns.set(conversationId, [...turns, textMessage(`${conversationId}-sent-${turns.length}`, 'user', text ?? '', now), textMessage(`${conversationId}-sent-${turns.length + 1}`, 'assistant', DEMO_REPLY, now + 1)])

    const textId = `reply-${now}`
    const words = DEMO_REPLY.split(/(?<= )/)
    const events = [{ type: 'start' }, { type: 'text-start', id: textId }, ...words.map(delta => ({ type: 'text-delta', id: textId, delta })), { type: 'text-end', id: textId }, { type: 'finish' }]
    const lines = [...events.map(event => `data: ${JSON.stringify(event)}\n\n`), 'data: [DONE]\n\n']
    const encoder = new TextEncoder()
    const stream = new ReadableStream<Uint8Array>({
        async pull(controller) {
            const line = lines.shift()
            if (line === undefined) return controller.close()
            await new Promise(resolve => setTimeout(resolve, 40))
            controller.enqueue(encoder.encode(line))
        },
    })
    const headers: Record<string, string> = { 'content-type': 'text/event-stream', 'x-vercel-ai-ui-message-stream': 'v1' }
    if (!sessionId) headers['x-session-id'] = conversationId
    return new Response(stream, { headers })
}

function snapshotOf(id: string): SessionSnapshot {
    const session = sessionOf(id)
    return { messages: [...(session ? messagesOf(session) : []), ...(sentTurns.get(id) ?? [])], olderCursor: null, usage: null, lastError: null, activeRunId: null, proposals: [] }
}

const threadOf = (session: Session): ThreadRow => ({
    id: session.id,
    title: session.title,
    status: session.status,
    source: session.source,
    createdAt: session.created_at,
    updatedAt: session.updated_at,
    originAgentId: session.origin_agent_id,
    automationName: session.automation_name,
    outcome: session.outcome,
    firstMessage: session.first_message,
})

const conversationRowOf = (session: Session) => ({
    id: session.id,
    agentId: session.agent_id,
    engineSessionId: session.engine_session_id,
    title: session.title,
    status: session.status,
    source: session.source,
    updatedAt: session.updated_at,
    originAgentId: session.origin_agent_id,
    originAgentName: null,
    automationName: session.automation_name,
    outcome: session.outcome,
    kind: session.kind,
    createdAt: session.created_at,
    firstMessage: session.first_message,
    lastMessage: session.last_message ? { text: session.last_message, mine: session.last_message_from === 'user' } : null,
    archivedAt: null,
    limitResumesAt: null,
}) satisfies Conversation

const newestOf = (agentId: string): Session[] => [...(agentId === 'foreman' || agentId === FOREMAN_ID ? FOREMAN_SESSIONS.map(({ row }) => row) : sessionsOf(agentId))].reverse()

const threadsOf = (agentId: string): ThreadPage => ({ threads: newestOf(agentId).map(threadOf), before: null })

// The list keeps the ones of the place it shows by itself.
const historyPageOf = (agentId: string, query = ''): SessionHistoryPage => ({
    entries: newestOf(agentId).filter(session => session.title.toLowerCase().includes(query.toLowerCase())).map(conversationRowOf),
    before: null,
})

const DEFAULT_MODEL = { connectionId: 'demo-claude', model: 'claude-sonnet-5-6' }

const AI_CONNECTIONS: BootParts['aiConnections'] = {
    ...connectionsListSchema.parse({
        connections: [connectionSummarySchema.parse({ id: DEFAULT_MODEL.connectionId, name: 'Claude', provider: 'anthropic', models: [DEFAULT_MODEL.model], connected: true, createdAt: '2026-11-14T09:00:00.000Z' })],
        default: DEFAULT_MODEL,
    }),
    opencodeOffered: false,
    customOffered: false,
    grokOffered: false,
    antigravityOffered: false,
    kimiOffered: false,
    azureOffered: false,
    azureSignInOffered: false,
    microsoftOffered: false,
    routingOffered: false,
    boxRoutingOffered: false,
}

const BOOT: { [K in keyof BootParts]: (id: string | null) => BootParts[K] } = {
    ...VAULT_BOOT,
    ...BRAIN_BOOT,
    ...SHARED_BOOT,
    ...CAPABILITIES_BOOT,
    machineDisk: () => null,
    machineSaturation: () => null,
    machine: () => null,
    changelog: () => ({ entries: [], seenAt: null, side: 'app' }),
    mobileNudge: () => null,
    agentIdeas: () => null,
    aiConnections: () => AI_CONNECTIONS,
    mentionComputers: () => ({ ok: true, computers: [], engine: 'none' }),
    computerAdmin: id => ({ ok: true, computerId: id ?? '', admin: null }),
    foremanConversations: () => FOREMAN_SESSIONS.map(({ row }) => conversationRowOf(row)),
    conversationsDeletable: () => true,
    foremanFiles: () => false,
    foremanCoworker: () => ({ card: false, agent: false }),
    agentThreads: id => threadsOf(id ?? ''),
    agentActivity: () => ({ activities: [] }),
    teamActivity: () => ({ activities: [] }),
    agentArchived: () => ({ entries: [], total: 0 }),
    threadFolders: () => ({ folders: [], available: false }),
    threadPlaces: id => ({ chats: newestOf(id ?? '').length, fromCoworkers: 0, routines: [] }),
    agentSkills: () => [],
    agentContext: () => ({
        model: { connectionId: DEFAULT_MODEL.connectionId, model: DEFAULT_MODEL.model, effort: null, resolvedConnectionId: DEFAULT_MODEL.connectionId, resolvedModel: DEFAULT_MODEL.model, smartRouting: false, ownRoutes: null, loaded: true },
        setup: null,
    }),
    agentConnectors: () => ({ services: [], custom: [] }),
    agentDetail: () => null,
    agentVariables: () => null,
    sessionActiveRun: () => null,
    sessionRunState: () => ({ runId: null }),
    agentRoutesSupport: () => false,
    agentBackupsSupport: () => false,
    agentEmail: id => emailOf(id ?? ''),
    agentRoutines: () => ({ routines: [], canRename: false }),
    agentOutcomes: () => ({}),
    agentTriggers: () => [],
    linkedMacs: () => ({ open: false, macs: [], engineTooOld: false }),
    macChats: () => ({ state: 'offline', chats: [] }),
    agentMemories: () => [],
    agentTables: () => ({ success: true, tables: [] }),
    agentPublished: () => [],
    agentVault: () => null,
    workspaceRoutines: () => ({ routines: [], canRename: false }),
    foremanCheckins: () => null,
    taughtTasks: () => null,
    teaching: () => null,
    agentShares: () => ({ ok: true, shares: [] }),
    memberInstructions: () => null,
    ...ADDON_PARTS,
}

function bootstrap(parts: string): Response {
    const lines = parts.split(',').map((key): BootLine => {
        const [name, id = null] = key.split(':') as [keyof BootParts, string?]
        const answer = BOOT[name]
        if (!answer) {
            unanswered({ kind: 'route', what: `bootstrap ${name}` })
            return { key, error: 'generic' }
        }
        return { key, data: answer(id) }
    })
    return new Response(lines.map(line => JSON.stringify(line)).join('\n') + '\n', { headers: { 'content-type': 'application/x-ndjson' } })
}

// The panels of a coworker opened by hand: its files, its tables and the app library, all empty. The shared
// folder and database are the ones of the Brain.
const READS: { [K in HubReadName]: (...args: HubReadArgs<K>) => HubReadAnswer<K> } = {
    organizationPayments: () => ({ payments: [], next: null }),
    organizationApiKeys: () => [],
    organizationWebhooks: () => [],
    organizationSeatPrice: () => ({ seats: null, tiers: null }),
    clientAccess: () => ({ profiles: [], own: null }),
    clientModels: () => ({ profiles: [], keys: [], own: { settings: null, keyHint: null, keyError: null, spentThisMonthUsd: 0, catalog: [], defaultCapUsd: null, onKey: false }, openRouterModels: [] }),
    clientAiData: () => ({ followsDefaults: true, settings: DEFAULT_AI_DATA }),
    clientProApps: () => ({ apps: [], manual: false }),
    clientReplays: () => true,
    rerunLibrary: () => [],
    ...SHARED_READS,
    agentFiles: () => ({ entries: [], path: '' }),
    agentFile: () => ({ content: '', truncated: false }),
    agentFileHead: () => '',
    agentTableRows: () => ({ columns: [], rows: [], total: 0 }),
    threadPage: (agentId, { options }) => historyPageOf(agentId, options?.query),
    finishedThreads: () => [],
    memoryRecall: () => [],
    taughtTask: () => null,
    taughtRun: () => null,
    catalogPage: () => [],
    catalogSearch: () => [],
}

function hubRead(body: unknown): HubReadLine {
    const { name, args = [] } = (body ?? {}) as { name?: HubReadName; args?: unknown[] }
    if (name && Object.hasOwn(READS, name)) return { data: (READS[name] as (...args: unknown[]) => unknown)(...args) }
    unanswered({ kind: 'route', what: `reads ${name}` })
    return { error: 'generic' }
}

const NO_SCREEN: DesktopSocket = { ok: false, error: '', code: 'desktopNeedsAccount' }

const NO_OPEN_CHATS: OpenChats = { chats: [], last: null }

const HEALTH: AgentHealthResult = {
    statuses: Object.fromEntries(AGENTS.map(agent => [agent.id, (agent.status as AgentHealthResult['statuses'][string]) ?? 'idle'])),
    links: [],
    spaceIds: SPACE_IDS,
}

const foremanConversation = (sessionId: string | null) => {
    const session = sessionOf(sessionId ?? FOREMAN_GENERAL_ID) ?? FOREMAN_SESSIONS[0].row
    return { sessionId: session.id, ...snapshotOf(session.id) }
}

const previews: Database['public']['Functions']['coworker_previews']['Returns'] = AGENTS.map(agent => {
    const latest = sessionsOf(agent.id).at(-1)!
    return {
        agent_id: agent.id,
        session_id: latest.id,
        title: latest.title,
        status: latest.status,
        updated_at: latest.updated_at,
        last_message: latest.last_message,
        last_message_at: latest.last_message_at,
        last_message_from: latest.last_message_from,
        last_message_author_id: null,
    }
})

export const NORTHWIND_BACKEND: DemoBackend = {
    tables: {
        agents: [...AGENTS, FOREMAN_ROW] as unknown as DemoRow[],
        spaces: SPACES as unknown as DemoRow[],
        space_members: [],
        sessions: ALL_SESSIONS as unknown as DemoRow[],
        notifications: [],
        session_reads: sessionReads,
        workspace_getting_started: [],
    },
    writes: { session_reads: recordReads },
    rpc: {
        coworker_previews: () => previews,
        unseen_runs: () => [],
    },
    routes: {
        '/api/bootstrap': ({ url }) => bootstrap(url.searchParams.get('parts') ?? ''),
        'POST /api/reads': ({ body }) => hubRead(body),
        'POST /api/agents/:id/desktop': () => NO_SCREEN,
        '/api/agents/health': () => HEALTH,
        '/api/agents/schedules': () => [],
        '/api/chat/foreman/state': () => ({ phase: 'companion', surface: 'engine' }),
        '/api/chat/foreman/engine': ({ url }) => foremanConversation(url.searchParams.get('sessionId')),
        '/api/chat/foreman/engine/messages': ({ url }): TranscriptTail => ({ ...snapshotOf(url.searchParams.get('sessionId') ?? ''), from: null }),
        'POST /api/chat/foreman/engine': ({ body }) => reply(body, FOREMAN_GENERAL_ID),
        'POST /api/chat': ({ body }) => reply(body, null),
        '/api/agents/:id/open-chats': () => NO_OPEN_CHATS,
        'POST /api/agents/:id/open-chats': () => NO_OPEN_CHATS,
        '/api/agents/:id/general': ({ params }) => {
            const general = GENERALS.find(session => session.agent_id === params.id)
            return { general: general ? { id: general.id, engineSessionId: general.engine_session_id } : null }
        },
        '/api/sessions/:id/snapshot': ({ params }) => snapshotOf(params.id),
        '/api/sessions/:id/transcript': ({ params }): TranscriptTail => ({ ...snapshotOf(params.id), from: null }),
        'POST /api/getting-started/sync': () => ({ visible: false }),
        '/api/provider-status': () => ({ incidents: [] }),
        // The Rewind of the year is the visitor's own, never Northwind's.
        '/api/v1/rewind': () => new Response(null, { status: 404 }),
        '/api/ai-connections': () => AI_CONNECTIONS,
        ...SETTINGS_ROUTES,
        ...VAULT_ROUTES,
    },
    actions: [
        answering(findIdleSessionsAction, () => []),
        answering(peekPendingRequestsAction, () => ({})),
        answering(listMentionMembersAction, () => []),
        answering(fetchSessionFeedbackAction, () => []),
        answering(readRoutineOfferAction, () => null),
        answering(listConversationRoutineRunsAction, () => null),
        answering(loadCheckinPointsAction, () => []),
        answering(listSkillProposalsAction, () => []),
        answering(refreshAiConnectionsAction, () => AI_CONNECTIONS),
        ...ADDON_ACTIONS,
        ...CARD_ACTIONS,
        ...SETTINGS_ACTIONS,
        ...VAULT_ACTIONS,
        ...BRAIN_ACTIONS,
        ...SHARED_ACTIONS,
        ...CAPABILITIES_ACTIONS,
    ],
}
