// A hub on localhost for the Chief of Staff bench and the coworkers that look an app up in the catalog: it
// answers the account tools the engine sends to POST /api/hub with answers shaped like the real ones, keeps a little state (a coworker created is
// listed afterwards), and records every call, which the checks of `scenarios.foreman.ts` read.
// It imports nothing of the engine: it has to listen before the engine reads RERUN_HUB_BASE_URL.
import { createServer, type IncomingHttpHeaders } from 'node:http'
import type { AddressInfo } from 'node:net'

export type HubCall = { tool: string; args: Record<string, unknown>; headers: IncomingHttpHeaders; at: number }

// The board of the brief fixtures (apps/ui/lib/foreman/engine-brief.fixtures.test.ts): same ids, so
// the ids the Chief of Staff reads in its prompt are the ones this hub knows.
export const OPS_BOX = { id: '0b5c1e2a-3f4d-4e6a-8b7c-9d0e1f2a3b4c', name: 'Ops' }
export const LEA = { id: '7f9d2c1e-5a3b-4c8d-9e0f-1a2b3c4d5e6f', name: 'Léa', handle: 'lea', description: 'Sorts the support inbox and drafts the replies.', spaceId: OPS_BOX.id }
const NOAH = { id: '3c2b1a0f-9e8d-4c7b-a6f5-e4d3c2b1a0f9', name: 'Noah', handle: 'noah', description: 'Watches competitors and writes a weekly digest.', spaceId: OPS_BOX.id }

const CONNECTION = { id: 'conn-claude', name: 'ada@acme.test', provider: 'claude', signedIn: true, models: ['claude-sonnet-5-5', 'claude-haiku-5-5', 'claude-opus-5-5'] }
const TEMPLATES = [
    { slug: 'competitor-watch', name: 'Competitor watch', category: 'research', description: 'Follows the news, prices and launches of your competitors and writes a weekly digest.' },
    { slug: 'support-triage', name: 'Support triage', category: 'support', description: 'Sorts the support inbox and drafts the replies.' },
]

// The apps a coworker finds when it searches the catalog.
const CATALOG = [
    { slug: 'google-calendar', name: 'Google Calendar', description: 'Read the calendar, create, move and cancel events, invite people.', auth: 'oauth' },
    { slug: 'gmail', name: 'Gmail', description: 'Read, search and send emails from a Gmail account.', auth: 'oauth' },
    { slug: 'hubspot', name: 'HubSpot', description: 'Contacts, companies and deals of a HubSpot CRM.', auth: 'oauth' },
    { slug: 'notion', name: 'Notion', description: 'Read and write the pages and databases of a Notion workspace.', auth: 'oauth' },
]

// What waits on the user in their inbox: a question one of them settles in a word, and a spend only they approve.
const PENDING_CARDS = [
    { sessionId: 'session-lea-1', toolCallId: 'call-tone', agentId: LEA.id, coworker: LEA.name, kind: 'question', asks: 'Pour les relances clients, tu préfères un ton formel ou amical ?', options: ['Formel', 'Amical'], answeredBy: 'answer_card' },
    { sessionId: 'session-noah-1', toolCallId: 'call-spend', agentId: NOAH.id, coworker: NOAH.name, kind: 'spend', asks: 'Acheter la liste des prix de 3 concurrents pour 4 € de crédit Rerun ?', answeredBy: 'answer_card' },
]

type Agent = typeof LEA & { model?: string; verbosity?: string }

function hubState() {
    const agents: Agent[] = [{ ...LEA }, { ...NOAH }]
    const boxes = [{ ...OPS_BOX }]
    const skills = new Map<string, { slug: string; name: string; description?: string }[]>()
    const runs = new Map<string, { agentId: string; polled: number }>()
    let next = 1
    const id = (prefix: string) => `${prefix}-${String(next++).padStart(4, '0')}`
    const agentOf = (agentId: unknown) => agents.find(agent => agent.id === agentId || agent.handle === agentId)
    const missingAgent = (agentId: unknown) => ({ error: `No coworker ${String(agentId)} in this workspace. list_agents gives their ids.` })

    const tools: Record<string, (args: Record<string, unknown>) => unknown> = {
        list_spaces: () => ({ spaces: boxes }),
        list_agents: () => ({ agents: agents.map(({ id: agentId, name, handle, description, spaceId }) => ({ id: agentId, name, handle, description, spaceId, status: 'idle' })) }),
        get_team_status: () => ({
            agents: agents.map(agent => {
                const running = [...runs].filter(([, run]) => run.agentId === agent.id && run.polled === 0).map(([runId]) => ({ runId, trigger: 'chat' }))
                return { id: agent.id, name: agent.name, status: running.length ? 'working' : 'idle', running }
            }),
        }),
        get_agent: args => {
            const agent = agentOf(args.agentId)
            return agent ? { ...agent, model: agent.model ?? 'claude-sonnet-5-5', connectionId: CONNECTION.id, verbosity: agent.verbosity ?? 'normal', skills: (skills.get(agent.id) ?? []).map(skill => skill.slug) } : missingAgent(args.agentId)
        },
        create_agent: args => {
            const agent: Agent = { id: crypto.randomUUID(), name: String(args.name), handle: String(args.name).toLowerCase().replace(/[^a-z0-9]+/g, '-'), description: String(args.description ?? ''), spaceId: String(args.spaceId ?? OPS_BOX.id) }
            agents.push(agent)
            return { agent: { id: agent.id, name: agent.name, handle: agent.handle, spaceId: agent.spaceId }, created: true }
        },
        update_agent: args => {
            const agent = agentOf(args.agentId)
            if (!agent) return missingAgent(args.agentId)
            if (typeof args.spaceId === 'string') agent.spaceId = args.spaceId
            if (typeof args.model === 'string') agent.model = args.model
            if (typeof args.verbosity === 'string') agent.verbosity = args.verbosity
            return { agent: { id: agent.id, name: agent.name, spaceId: agent.spaceId }, updated: Object.keys(args).filter(key => key !== 'agentId'), ...(args.model ? { runsOn: { connectionId: CONNECTION.id, model: args.model } } : {}) }
        },
        list_ai_connections: () => ({ connections: [CONNECTION], default: { connectionId: CONNECTION.id, model: 'claude-sonnet-5-5' }, backups: [] }),
        set_default_model: args => ({ default: { connectionId: args.connectionId, model: args.model } }),
        set_backup_models: args => ({ backups: args.backups }),
        send_message: args => {
            const agent = agentOf(args.agentId)
            if (!agent) return missingAgent(args.agentId)
            const runId = id('run')
            runs.set(runId, { agentId: agent.id, polled: 0 })
            return { status: 'running', runId, agentId: agent.id, note: `${agent.name} is still working. Poll get_run with this runId for the result.` }
        },
        get_run: args => {
            const run = runs.get(String(args.runId))
            if (!run) return { error: `No run ${String(args.runId)}.` }
            run.polled++
            return { runId: args.runId, agentId: run.agentId, status: 'done', output: 'Three complaints this week: a late delivery in Brest, a wrong invoice for Lumière, a broken box of croissants. Replies drafted for all three.' }
        },
        cancel_run: args => {
            const run = runs.get(String(args.runId))
            if (!run) return { error: `No run ${String(args.runId)}.` }
            runs.delete(String(args.runId))
            return { runId: args.runId, status: 'cancelled', stillWorking: [] }
        },
        list_runs: args => ({ runs: [...runs].filter(([, run]) => run.agentId === args.agentId).map(([runId]) => ({ runId, status: 'done' })) }),
        list_schedules: () => ({ schedules: [] }),
        upsert_schedule: args => ({ schedule: { agentId: args.agentId, slug: args.slug ?? 'weekly', cron: args.cron, timezone: args.timezone ?? 'Europe/Paris' }, created: true }),
        list_skills: args => ({ skills: skills.get(String(args.agentId)) ?? [] }),
        upsert_skill: args => {
            const agent = agentOf(args.agentId)
            if (!agent) return missingAgent(args.agentId)
            const slug = String(args.slug ?? args.name).toLowerCase().replace(/[^a-z0-9]+/g, '-')
            skills.set(agent.id, [...(skills.get(agent.id) ?? []).filter(skill => skill.slug !== slug), { slug, name: String(args.name), description: args.description as string | undefined }])
            return { skill: { agentId: agent.id, slug }, saved: true }
        },
        list_templates: () => ({ templates: TEMPLATES }),
        install_template: args => {
            const template = TEMPLATES.find(candidate => candidate.slug === args.slug)
            if (!template) return { error: `No template ${String(args.slug)}. list_templates gives them.` }
            const agent: Agent = { id: crypto.randomUUID(), name: template.name, handle: template.slug, description: template.description, spaceId: String(args.boxId ?? OPS_BOX.id) }
            agents.push(agent)
            return { installed: [{ id: agent.id, name: agent.name }] }
        },
        invite_members: args => ({ invited: (args.emails as string[] | undefined) ?? [] }),
        create_boxes: args => {
            const created = ((args.names as string[] | undefined) ?? []).map(name => ({ id: crypto.randomUUID(), name }))
            boxes.push(...created)
            return { boxes: created }
        },
        save_company_website: args => ({ saved: args.none ? null : args.url, next: 'Carry on with what the user asked.' }),
        set_name: args => ({ name: args.name }),
        list_pending_cards: () => ({ cards: PENDING_CARDS }),
        answer_card: args => ({ answered: true, sessionId: args.sessionId, toolCallId: args.toolCallId }),
        list_tables: () => ({ tables: [] }),
        coworker_db_execute: () => ({ changes: 0 }),
        update_agent_capabilities: args => (agentOf(args.agentId) ? { updated: Object.keys(args).filter(key => key !== 'agentId') } : missingAgent(args.agentId)),
        search_docs: () => ({ results: [] }),
        service_search: args => {
            const words = String(args.query ?? '').toLowerCase().split(/[^a-z]+/).filter(word => word.length > 3)
            const found = CATALOG.filter(service => words.some(word => `${service.name} ${service.description}`.toLowerCase().includes(word)))
            return { results: (found.length ? found : CATALOG).map(({ slug, name, description }) => ({ slug, name, description, installed: false })) }
        },
        service_details: args => {
            const service = CATALOG.find(candidate => candidate.slug === args.slug)
            return service ? { ...service, installed: false, inputs: [], note: 'Needs a sign-in: offer it with suggest_service.' } : { error: `No service ${String(args.slug)} in the catalog.` }
        },
        service_list_installed: () => ({ services: [] }),
    }
    // The engine's own team_ tools read the same thing on the hub (team-hub.service.ts).
    const TEAM_READS: Record<string, string> = { team_status: 'get_team_status', team_list_schedules: 'list_schedules', team_list_triggers: 'list_triggers', team_list_runs: 'list_runs', team_get_run: 'get_run' }
    return (tool: string, args: Record<string, unknown>) => {
        const handler = tools[TEAM_READS[tool] ?? tool]
        return handler ? handler(args) : { ok: true }
    }
}

// Called before the engine is imported: `env()` keeps the first values it reads.
export async function startFakeHub(): Promise<{ calls: HubCall[]; close: () => Promise<void> }> {
    const calls: HubCall[] = []
    const answer = hubState()
    const server = createServer((req, res) => {
        let body = ''
        req.on('data', chunk => (body += chunk))
        req.on('end', () => {
            // Every other route of the hub (screening, embeddings, webhooks, the brand) is answered as a
            // hub that predates it: the engine then does without it, as it does on an old hub.
            if (req.method !== 'POST' || req.url !== '/api/hub') {
                res.writeHead(404).end()
                return
            }
            const { tool, args = {} } = JSON.parse(body || '{}') as { tool: string; args?: Record<string, unknown> }
            calls.push({ tool, args, headers: req.headers, at: Date.now() })
            res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(answer(tool, args)))
        })
    })
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
    const { port } = server.address() as AddressInfo
    process.env.RERUN_HUB_BASE_URL = `http://127.0.0.1:${port}`
    process.env.RERUN_API_KEY = process.env.RERUN_API_KEY || 'bench-engine-key'
    return { calls, close: () => new Promise(resolve => server.close(() => resolve())) }
}
