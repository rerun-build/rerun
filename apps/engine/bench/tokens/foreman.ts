// Replays one conversation of `scenarios.foreman.ts` with the Chief of Staff, on the brief the hub
// writes and against a fake hub, and writes its calls, totals and checks in the format of
// `session.ts`, which `compare.ts` reads as it is. SCENARIO, PROVIDER, MODEL and LABEL pick the run.
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { startFakeHub } from './fake-hub.js'

// Before the engine is imported: `env()` keeps the first values it reads.
const hub = await startFakeHub()
process.env.RERUN_HUB_BASE_URL = hub.url
process.env.RERUN_API_KEY = process.env.RERUN_API_KEY || 'bench-engine-key'

const { agentDir, callOf, captured, chat, connect, engineGet, LABEL, MODEL, PROVIDER, recordedCalls, runName, save, totalsOf } = await import('./engine.js')
const { FOREMAN_SCENARIOS, NOTION_MCP_SCRIPT, readMcpLog } = await import('./scenarios.foreman.js')
const { FOREMAN_AGENT_ID, foremanBriefSchema } = await import('@rerun/contracts')
const { ensureForeman } = await import('../../src/agents/foreman.js')
const { writeAgentConfig } = await import('../../src/agents/config-write.js')
const { agentConfigSchema } = await import('../../src/agents/types.js')
const { configPath } = await import('../../src/config/paths.js')

const SCENARIO = process.env.SCENARIO ?? 'cos-hello'
const spec = FOREMAN_SCENARIOS[SCENARIO]
if (!spec) throw new Error(`unknown scenario ${SCENARIO}: ${Object.keys(FOREMAN_SCENARIOS).join(', ')}`)

const brief = foremanBriefSchema.parse(JSON.parse(readFileSync(resolve(import.meta.dirname, `../../src/runtime/__fixtures__/foreman-brief.${spec.brief}.json`), 'utf8')))
const mcpLogFile = resolve(mkdtempSync(resolve(tmpdir(), 'cos-notion-')), 'calls.jsonl')

const connectionId = await connect()
// Built the way the engine builds it at boot, then pinned to the bench's connection: its settings
// survive the next ensureForeman, its owned fields are written again.
await ensureForeman()
const config = JSON.parse(readFileSync(configPath(FOREMAN_AGENT_ID), 'utf8')) as Record<string, unknown>
await writeAgentConfig(
    FOREMAN_AGENT_ID,
    agentConfigSchema.parse({ ...config, connectionId, provider: PROVIDER, model: MODEL, ...(spec.notion ? { mcpServers: [{ name: 'notion', command: process.execPath, args: [NOTION_MCP_SCRIPT, mcpLogFile] }] } : {}) }),
)
await ensureForeman()

async function cliCalls() {
    const res = await engineGet(`/agents/${FOREMAN_AGENT_ID}/runs?limit=200`)
    const { runs } = (await res.json()) as { runs: { id: string }[] }
    return (await Promise.all(runs.map(run => recordedCalls(FOREMAN_AGENT_ID, run.id)))).flat()
}

let sessionId: string | undefined
const turns: Record<string, unknown>[] = []
const checks: { turn: number; name: string; pass: boolean }[] = []
for (const [i, message] of spec.turns.entries()) {
    const firstHubCall = hub.calls.length
    const turn = await chat(FOREMAN_AGENT_ID, message, connectionId, sessionId, brief)
    sessionId = turn.sessionId ?? sessionId
    const hubCalls = hub.calls.slice(firstHubCall)
    const calls = PROVIDER === 'openrouter' ? turn.requests.map(callOf) : await recordedCalls(FOREMAN_AGENT_ID, turn.runId)
    const ctx = { workspace: resolve(agentDir(FOREMAN_AGENT_ID), 'workspace'), text: turn.text, hubCalls, toolNames: turn.toolNames, intents: turn.intents, mcpLog: readMcpLog(mcpLogFile) }
    for (const check of spec.checks.filter(c => c.turn === i)) checks.push({ turn: i, name: check.name, pass: check.pass(ctx) })
    const t = totalsOf(calls)
    turns.push({ i, message, status: turn.status, steps: turn.steps, tools: turn.toolNames, hubTools: hubCalls.map(call => call.tool), intents: turn.intents, heldMisses: turn.heldMisses, seconds: turn.seconds, text: turn.text, calls, totals: t })
    console.log(`[${SCENARIO}/${PROVIDER}/${LABEL}] turn ${i} ${turn.status} steps=${turn.steps} calls=${t.calls} max=${t.maxPrompt} uncached=${t.uncached} eq=$${t.equivalent} misses=${turn.heldMisses} tools=${turn.toolNames.join(',')} hub=${hubCalls.map(call => call.tool).join(',')} intents=${turn.intents.join(',')}`)
}

const calls = PROVIDER === 'openrouter' ? captured.map(callOf) : await cliCalls()
const totals = totalsOf(calls)
const passed = checks.filter(c => c.pass).length
const file = save(runName(SCENARIO), { scenario: SCENARIO, provider: PROVIDER, model: MODEL, label: LABEL, at: new Date().toISOString(), brief: spec.brief, totals, checks, turns, calls })
console.log(`[${SCENARIO}/${PROVIDER}/${LABEL}] TOTAL ${JSON.stringify(totals)} checks ${passed}/${checks.length}`)
for (const check of checks.filter(c => !c.pass)) console.log(`  FAILED turn ${check.turn}: ${check.name}`)
console.log(file)
await hub.close()
process.exit(0)
