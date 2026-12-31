// The engine of this checkout run in process, a fetch spy that keeps every model request with its
// usage, and the helpers that drive a coworker through turns. Imported first by every scenario.
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { mkdir, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { openrouterKey } from '../injection/openrouter-key.js'
import { DEFAULT_MODELS, isBilled, type Provider } from './providers.js'

export const OUT = resolve(process.env.TOKBENCH_OUT ?? resolve(import.meta.dirname, '../../../../.context/tokens-bench'))
mkdirSync(OUT, { recursive: true })
process.env.RERUN_DATA_DIR = process.env.RERUN_DATA_DIR ?? mkdtempSync(resolve(tmpdir(), 'tokens-bench-'))
process.env.RERUN_API_KEY = process.env.RERUN_API_KEY ?? ''
process.env.RERUN_LOG_LEVEL = process.env.RERUN_LOG_LEVEL ?? 'error'

export type Usage = Record<string, unknown>
export type Captured = { at: number; url: string; body: Record<string, unknown>; usage?: Usage; ms: number }
export const captured: Captured[] = []

const MODEL_URL = /openrouter\.ai\/api\/v1\/chat|api\.anthropic\.com\/v1\/messages|api\.openai\.com\/v1\/(chat|responses)|opencode\.ai\/inference/

const realFetch = globalThis.fetch
globalThis.fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    if (!MODEL_URL.test(url) || typeof init?.body !== 'string') return realFetch(input, init)
    const entry: Captured = { at: Date.now(), url, body: JSON.parse(init.body), ms: 0 }
    captured.push(entry)
    const res = await realFetch(input, init)
    if (!res.body) return res
    const [forEngine, forSpy] = res.body.tee()
    void (async () => {
        const text = await new Response(forSpy).text()
        for (const line of text.split('\n')) {
            const data = line.startsWith('data: ') ? line.slice(6) : line
            if (!data.includes('"usage"')) continue
            try {
                const parsed = JSON.parse(data) as { usage?: Usage }
                if (parsed.usage) entry.usage = parsed.usage
            } catch {}
        }
        entry.ms = Date.now() - entry.at
    })()
    return new Response(forEngine, { status: res.status, statusText: res.statusText, headers: res.headers })
}

// The engine outlives them too (`lib/process-safety.ts`): a reply that aborts the end of a run leaves one behind.
process.on('unhandledRejection', reason => console.error('unhandled rejection, bench kept alive:', reason))

const { migrate } = await import('../../src/db/migrate.js')
const { createServer } = await import('../../src/http/server.js')
const { agentConfigSchema } = await import('../../src/agents/types.js')
const { writeAgentConfig } = await import('../../src/agents/config-write.js')
export const { agentDir } = await import('../../src/config/paths.js')
export const { getRun } = await import('../../src/db/repos/runs.js')
const { parseJsonEventStream, uiMessageChunkSchema } = await import('ai')
const { FOREMAN_INTENT_PART, bareToolName, isRecord } = await import('@rerun/contracts')

await migrate()
export const app = createServer()
// A bench linked to a hub sets RERUN_API_KEY, which the engine's own routes then ask for too.
// The Chief of Staff bench (`foreman.ts`) sets it with RERUN_HUB_BASE_URL before importing this file:
// `env()` keeps the first values it reads.
const json = { 'content-type': 'application/json', ...(process.env.RERUN_API_KEY ? { authorization: `Bearer ${process.env.RERUN_API_KEY}` } : {}) }

export const PROVIDER = (process.env.PROVIDER ?? 'openrouter') as Provider
export const MODEL = process.env.MODEL ?? DEFAULT_MODELS[PROVIDER]
export const LABEL = process.env.LABEL ?? 'base'

async function createConnection(body: Record<string, unknown>): Promise<string> {
    const res = await app.request('/connections', { method: 'POST', headers: json, body: JSON.stringify(body) })
    if (!res.ok) throw new Error(`connection ${String(body.provider)}: ${res.status} ${await res.text()}`)
    return ((await res.json()) as { id: string }).id
}

// A copy of the Mac's Codex sign-in without its refresh token, so the engine can never rotate it.
function codexKeys(): Record<string, string> {
    const auth = JSON.parse(readFileSync(`${process.env.HOME}/.codex/auth.json`, 'utf8')) as { tokens: { access_token: string; id_token: string; account_id: string } }
    const expiresAt = (JSON.parse(Buffer.from(auth.tokens.access_token.split('.')[1]!, 'base64url').toString()) as { exp: number }).exp * 1000
    return { CODEX_OAUTH_TOKEN: auth.tokens.access_token, CODEX_OAUTH_ID_TOKEN: auth.tokens.id_token, CODEX_OAUTH_ACCOUNT_ID: auth.tokens.account_id, CODEX_OAUTH_EXPIRES_AT: String(expiresAt) }
}

// The key `opencode auth login` keeps on this machine.
function openCodeKey(): string {
    const auth = JSON.parse(readFileSync(`${process.env.HOME}/.local/share/opencode/auth.json`, 'utf8')) as { opencode?: { key?: string } }
    if (!auth.opencode?.key) throw new Error('no OpenCode key on this machine (opencode auth login)')
    return auth.opencode.key
}

export async function connect(provider: Provider = PROVIDER, models: string[] = [MODEL]): Promise<string> {
    if (provider === 'openrouter') return createConnection({ name: 'OpenRouter', provider, models, keys: { OPENROUTER_API_KEY: openrouterKey() } })
    if (provider === 'custom') return createConnection({ name: 'Custom', provider, models, baseUrl: 'https://openrouter.ai/api/v1', keys: { CUSTOM_API_KEY: openrouterKey() } })
    if (provider === 'claude') {
        const token = process.env.CLAUDE_CODE_OAUTH_TOKEN
        if (!token) throw new Error('CLAUDE_CODE_OAUTH_TOKEN missing (claude setup-token)')
        return createConnection({ name: 'Claude', provider, models, keys: { CLAUDE_CODE_OAUTH_TOKEN: token } })
    }
    if (provider === 'opencode') return createConnection({ name: 'OpenCode', provider, models, keys: { OPENCODE_API_KEY: openCodeKey() } })
    return createConnection({ name: 'Codex', provider, models, keys: codexKeys() })
}

export async function makeAgent(id: string, config: Record<string, unknown> = {}, soul?: string): Promise<void> {
    await mkdir(agentDir(id), { recursive: true })
    await writeAgentConfig(id, agentConfigSchema.parse({ name: 'Scout', timezone: 'Europe/Paris', ...config }))
    if (soul) await writeFile(resolve(agentDir(id), 'SOUL.md'), soul)
}

// A GET on the engine's own routes, with its key when the bench set one.
export function engineGet(path: string): Promise<Response> {
    return Promise.resolve(app.request(path, { headers: json }))
}

// `intents`: the board gestures the turn sent to the browser (`focus_agent`…), by tool name.
// `heldMisses`: the answers of a tool held back that ran nothing, a name that is no tool or arguments it refused.
// `followUpReads`: the calls that read on in a copy the engine saved (a page, a cut result), what a
// shorter result can cost back.
// `uses`: every tool the turn ran under its real name, a call through `tool_call` included.
export type ToolUse = { name: string; input: Record<string, unknown> }
export type Turn = { text: string; runId?: string; sessionId?: string; status?: string; steps?: number; requests: Captured[]; toolNames: string[]; uses: ToolUse[]; skillsRead: string[]; intents: string[]; heldMisses: number; followUpReads: number; compactions: number; context?: number; seconds: number }

const HELD_MISS = /None of your tools is named|These arguments do not fit/

// On a CLI the tools come back under the name of their bridge (`mcp__rerun__fs_read`), or the CLI's own (`Read`).
export function isFollowUpRead(toolName: string, input: unknown): boolean {
    if (/tool_result_read$/.test(toolName)) return true
    return /(fs_read|^Read|shell_exec|^Bash|^Grep)$/.test(toolName) && /\.rerun\/(pages|tool-results)\//.test(JSON.stringify(input ?? ''))
}

export function toolUse(toolName: string, input: unknown): ToolUse {
    const args = isRecord(input) ? input : {}
    const name = bareToolName(toolName, 'rerun')
    if (name !== 'tool_call' || typeof args.tool !== 'string') return { name, input: args }
    return { name: bareToolName(args.tool, 'rerun'), input: isRecord(args.arguments) ? args.arguments : args }
}

// Who writes in a scenario that needs a person: some tools (`brain_write`) refuse a message nobody signed.
export const BENCH_AUTHOR = { id: 'bench-user', name: 'Camille' }

// `foreman`: the brief the hub sends with a message to the Chief of Staff.
export async function chat(agentId: string, message: string, connectionId: string, sessionId?: string, foreman?: unknown, author?: typeof BENCH_AUTHOR): Promise<Turn> {
    const first = captured.length
    const started = Date.now()
    const res = await app.request(`/agents/${agentId}/chat`, { method: 'POST', headers: json, body: JSON.stringify({ message, connectionId, model: MODEL, ...(sessionId ? { sessionId } : {}), ...(foreman ? { foreman } : {}), ...(author ? { author } : {}) }) })
    const chunks: Record<string, unknown>[] = []
    if (res.body) {
        const reader = parseJsonEventStream({ stream: res.body, schema: uiMessageChunkSchema }).getReader()
        for (let next = await reader.read(); !next.done; next = await reader.read()) if (next.value.success) chunks.push(next.value.value as Record<string, unknown>)
    }
    const runId = res.headers.get('x-run-id') ?? undefined
    // The usage frames and the side calls (the curator) land after the stream closes.
    await new Promise(r => setTimeout(r, 1500))
    const run = runId ? await getRun(agentId, runId).catch(() => undefined) : undefined
    return {
        text: chunks.filter(c => c.type === 'text-delta').map(c => c.delta).join(''),
        runId,
        sessionId: res.headers.get('x-session-id') ?? sessionId,
        status: run?.status,
        steps: run?.stepCount,
        requests: captured.slice(first),
        toolNames: chunks.filter(c => c.type === 'tool-input-available').map(c => String(c.toolName)),
        uses: chunks.filter(c => c.type === 'tool-input-available').map(c => toolUse(String(c.toolName), c.input)),
        skillsRead: chunks.filter(c => c.type === 'tool-input-available' && /skill_read$/.test(String(c.toolName))).map(c => String((c.input as { slug?: string } | undefined)?.slug ?? '').replace(/^\//, '')),
        followUpReads: chunks.filter(c => c.type === 'tool-input-available' && isFollowUpRead(String(c.toolName), c.input)).length,
        intents: chunks.filter(c => c.type === FOREMAN_INTENT_PART).map(c => String((c.data as { tool?: string })?.tool)),
        heldMisses: chunks.filter(c => (c.type === 'tool-output-available' || c.type === 'tool-output-error') && HELD_MISS.test(JSON.stringify(c.output ?? c.errorText ?? ''))).length,
        // Every summary of the turn, Rerun's or the one the Claude CLI makes inside its own turn.
        compactions: chunks.filter(c => c.type === 'data-compaction' && (c.data as { status?: string })?.status === 'done').length,
        // How full the window was on the last call of the turn: on a CLI, the one figure that tells a resumed thread from a new one.
        context: run?.usageJson ? (JSON.parse(run.usageJson) as { context?: { usedTokens: number } }).context?.usedTokens : undefined,
        seconds: Math.round((Date.now() - started) / 1000),
    }
}

export async function waitForRun(agentId: string, runId: string, timeoutMs = 10 * 60_000): Promise<void> {
    const deadline = Date.now() + timeoutMs
    while (Date.now() < deadline) {
        const run = await getRun(agentId, runId).catch(() => undefined)
        if (run && run.status !== 'running') break
        await new Promise(r => setTimeout(r, 2000))
    }
    await new Promise(r => setTimeout(r, 3000))
}

// One model call as the bench counts it. `cost` is what OpenRouter billed upstream; a subscription
// bills nothing per call, so its cost is computed from the tokens (`equivalentCost`). `write5m` is the
// share of `write` cached for five minutes, billed 1.25 times the input where an hour costs twice.
// `compaction`: the call wrote a summary of the conversation.
export type Call = { prompt: number; read: number; write: number; write5m: number; out: number; cost: number; tools: number; msgs: number; compaction: boolean }

// The request of a summary ends on this ask, whatever else it carries (`SUMMARY_REQUEST` in compact.ts).
const SUMMARY_ASK = 'Write the handoff summary now'

function lastMessageText(body: Record<string, unknown>): string {
    const last = (body.messages as { content?: unknown }[] | undefined)?.at(-1)?.content
    return typeof last === 'string' ? last : JSON.stringify(last ?? '')
}

// Anthropic splits what it wrote by TTL; OpenRouter only counts the whole. The TTL of the tail breakpoint
// then stands for it: the system blocks it also wrote for an hour are seldom written again.
function fiveMinuteWrites(usage: Usage, write: number, body: Record<string, unknown>): number {
    const split = (usage.cache_creation ?? usage.cache_write_details) as Record<string, number> | undefined
    if (split) return Number(split.ephemeral_5m_input_tokens ?? split.ttl_5m ?? 0)
    return (body.cache_control as { ttl?: string } | undefined)?.ttl === '5m' ? write : 0
}

export function callOf(req: Captured): Call {
    const u = req.usage ?? {}
    const details = (u.prompt_tokens_details ?? {}) as Record<string, number>
    const upstream = ((u.cost_details ?? {}) as Record<string, number>).upstream_inference_cost
    const write = details.cache_write_tokens ?? 0
    return {
        prompt: Number(u.prompt_tokens ?? 0),
        read: details.cached_tokens ?? 0,
        write,
        write5m: fiveMinuteWrites(u, write, req.body),
        out: Number(u.completion_tokens ?? 0),
        cost: upstream ?? Number(u.cost ?? 0),
        tools: ((req.body.tools as unknown[]) ?? []).length,
        msgs: ((req.body.messages as unknown[]) ?? []).length,
        compaction: lastMessageText(req.body).includes(SUMMARY_ASK),
    }
}

// The steps the engine recorded, for the CLI providers whose requests the fetch spy never sees.
// Each step carries its input in full (cache reads and writes included).
export async function recordedCalls(agentId: string, runId: string | undefined): Promise<Call[]> {
    if (!runId) return []
    const res = await engineGet(`/agents/${agentId}/runs/${runId}/steps`)
    const body = (await res.json()) as unknown
    const steps = (Array.isArray(body) ? body : ((body as { steps?: unknown[] }).steps ?? [])) as Record<string, number | string | null>[]
    const n = (value: unknown) => (typeof value === 'number' ? value : 0)
    // A step that predates the split of its writes counts every one as an hour's.
    return steps.map(s => ({ prompt: n(s.inputTokens), read: n(s.cachedInputTokens), write: n(s.cacheWriteTokens), write5m: n(s.cacheWrite5mTokens), out: n(s.outputTokens), cost: n(s.costMicros) / 1e6, tools: 0, msgs: 0, compaction: s.finishReason === 'compaction' }))
}

// Every call of a session: what the spy caught, or the recorded steps of every run of its coworkers.
export async function sessionCalls(agentIds: string[]): Promise<Call[]> {
    if (isBilled(PROVIDER)) return captured.map(callOf)
    const calls: Call[] = []
    for (const id of agentIds) {
        const res = await engineGet(`/agents/${id}/runs?limit=200`)
        const { runs } = (await res.json()) as { runs: { id: string }[] }
        for (const run of runs) calls.push(...(await recordedCalls(id, run.id)))
    }
    return calls
}

// Per million tokens: input, cache read multiplier, cache write multipliers (1 h, 5 min), output, and
// the prompt size past which Haiku 5.5 bills every token five times over.
const PRICES: Record<string, { input: number; read: number; write: number; write5m: number; output: number; tier?: number }> = {
    haiku: { input: 0.1, read: 0.1, write: 2, write5m: 1.25, output: 0.5, tier: 100_000 },
    sonnet: { input: 2, read: 0.05, write: 2, write5m: 1.25, output: 10 },
    opus: { input: 4, read: 0.05, write: 2, write5m: 1.25, output: 20 },
    luna: { input: 0.1, read: 0.1, write: 1, write5m: 1, output: 0.5 },
    'deepseek-v4-pro': { input: 0.66, read: 0.0333, write: 1, write5m: 1, output: 1.98 },
    deepseek: { input: 0.15, read: 0.02, write: 1, write5m: 1, output: 0.6 },
    gpt: { input: 1.25, read: 0.1, write: 1, write5m: 1, output: 10 },
}

function familyOf(model: string): keyof typeof PRICES {
    return (Object.keys(PRICES).find(family => model.includes(family)) ?? 'haiku') as keyof typeof PRICES
}

export function equivalentCost(call: Call, model = MODEL): number {
    const price = PRICES[familyOf(model)]!
    const above = price.tier !== undefined && call.prompt > price.tier ? 5 : 1
    const plain = Math.max(0, call.prompt - call.read - call.write)
    const writes = (call.write - call.write5m) * price.write + call.write5m * price.write5m
    return ((plain + call.read * price.read + writes) * price.input * above + call.out * price.output * above) / 1e6
}

// What a call cost: billed dollars on OpenRouter, the full-price equivalent on a subscription.
export function costOfCall(call: Call, model = MODEL): number {
    return isBilled(PROVIDER) ? call.cost : equivalentCost(call, model)
}

// `compactions` and `compactionCost`: the calls that wrote a summary, and what they cost.
export type Totals = { calls: number; prompt: number; read: number; write: number; write5m: number; uncached: number; out: number; billed: number; equivalent: number; maxPrompt: number; over100k: number; compactions: number; compactionCost: number }

export function totalsOf(calls: Call[], model = MODEL): Totals {
    const counted = calls.filter(c => c.prompt > 0)
    return {
        calls: counted.length,
        prompt: counted.reduce((s, c) => s + c.prompt, 0),
        read: counted.reduce((s, c) => s + c.read, 0),
        write: counted.reduce((s, c) => s + c.write, 0),
        write5m: counted.reduce((s, c) => s + c.write5m, 0),
        uncached: counted.reduce((s, c) => s + Math.max(0, c.prompt - c.read - c.write), 0),
        out: counted.reduce((s, c) => s + c.out, 0),
        billed: Number(counted.reduce((s, c) => s + c.cost, 0).toFixed(5)),
        equivalent: Number(counted.reduce((s, c) => s + equivalentCost(c, model), 0).toFixed(5)),
        maxPrompt: Math.max(0, ...counted.map(c => c.prompt)),
        over100k: counted.filter(c => c.prompt > 100_000).length,
        compactions: counted.filter(c => c.compaction).length,
        compactionCost: Number(counted.filter(c => c.compaction).reduce((s, c) => s + costOfCall(c, model), 0).toFixed(5)),
    }
}

export function save(name: string, data: unknown): string {
    const file = resolve(OUT, `${name}.json`)
    writeFileSync(file, JSON.stringify(data, null, 2))
    return file
}

export function runName(scenario: string): string {
    return `${scenario}-${PROVIDER}-${LABEL}-${new Date().toISOString().replace(/[:.]/g, '-')}-${process.pid}`
}

// KEEP_BODIES=1 saves the requests themselves, with the usage the provider counted: what `calibration.ts` builds
// the fixture of the estimator's test from. Kept out of the run file, they weigh megabytes.
export function saveBodies(name: string): void {
    if (process.env.KEEP_BODIES) save(`bodies-${name}`, { model: MODEL, requests: captured.map(({ body, usage }) => ({ body, usage })) })
}
