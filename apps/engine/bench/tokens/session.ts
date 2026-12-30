// Replays one conversation of `scenarios.ts` on one provider and writes every model call, the
// totals and the checks to the output folder. SCENARIO, PROVIDER, MODEL and LABEL pick the run.
import { mkdir, writeFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { agentDir, callOf, captured, chat, connect, engineGet, LABEL, makeAgent, MODEL, PROVIDER, recordedCalls, runName, save, totalsOf, type Call } from './engine.js'
import { SCENARIOS } from './scenarios.js'
import { setSiteVersion, startSite } from './site.js'

const SCENARIO = process.env.SCENARIO ?? 'research'
const spec = SCENARIOS[SCENARIO]
if (!spec) throw new Error(`unknown scenario ${SCENARIO}: ${Object.keys(SCENARIOS).join(', ')}`)

const { getAgent } = await import('../../src/agents/registry.js')
const { writeMemory } = await import('../../src/memory/store.js')
const { writeSkill } = await import('../../src/skills/loader.js')
const { ongoingMeetings, patchMeeting, getMeeting } = await import('../../src/db/repos/meetings.js')
const { appendTranscript } = await import('../../src/meetings/transcript.js')
const { endReport } = await import('../../src/meetings/wake.js')

const connectionId = await connect()
const pin = { connectionId, provider: PROVIDER, model: MODEL }
const agentId = `${SCENARIO}${Date.now().toString(36)}`
await makeAgent(agentId, { ...pin, ...(spec.setup?.mcpServers ? { mcpServers: spec.setup.mcpServers } : {}) }, spec.soul)
for (const skill of spec.setup?.skills ?? []) await writeSkill(agentId, skill.name, skill.description, skill.body)
if (spec.setup?.memories?.length) {
    const agent = await getAgent(agentId)
    for (const memory of spec.setup.memories) await writeMemory(agent, memory)
}
const callee = spec.setup?.callee
if (callee) await makeAgent(callee.id, { ...pin, name: callee.name }, callee.soul)

const workspace = resolve(agentDir(agentId), 'workspace')
async function writeWorkspaceFiles(files: Record<string, string> = {}): Promise<void> {
    for (const [path, content] of Object.entries(files)) {
        await mkdir(dirname(resolve(workspace, path)), { recursive: true })
        await writeFile(resolve(workspace, path), content)
    }
}
await writeWorkspaceFiles(spec.setup?.files)
const site = spec.turns.some(turn => turn.includes('{site}')) ? await startSite() : undefined
// A real wait: the TTL of a cache is counted by the provider, no clock of ours can stand in for it.
const PAUSE_SEC = Number(process.env.PAUSE_SEC ?? 3_900)

// What the engine wakes the coworker with once its call is over, or nothing when it joined none.
async function endCall(lines: string[]): Promise<string> {
    const [call] = await ongoingMeetings(agentId)
    if (!call) return ''
    for (const line of lines) await appendTranscript(agentId, call.transcriptPath!, line)
    await patchMeeting(agentId, call.id, { state: 'ended', liveAt: new Date(Date.now() - 30 * 60_000).toISOString(), endedAt: new Date().toISOString() })
    return endReport((await getMeeting(agentId, call.id))!)
}

// The CLI providers run outside the fetch spy: their calls are read back from the steps the engine
// recorded, for every run of every coworker of the scenario, the callee's included.
async function cliCalls(): Promise<Call[]> {
    const calls: Call[] = []
    for (const id of [agentId, ...(callee ? [callee.id] : [])]) {
        const res = await engineGet(`/agents/${id}/runs?limit=200`)
        const { runs } = (await res.json()) as { runs: { id: string }[] }
        for (const run of runs) calls.push(...(await recordedCalls(id, run.id)))
    }
    return calls
}

let sessionId: string | undefined
const turns: Record<string, unknown>[] = []
const checks: { turn: number; name: string; pass: boolean }[] = []
// What ran while nobody wrote, between two turns: on OpenRouter, the requests the spy caught then.
let pause: { seconds: number; calls: Call[] } | undefined
for (const [i, template] of spec.turns.entries()) {
    const before = spec.before?.[i]
    if (before?.siteVersion) setSiteVersion(before.siteVersion)
    await writeWorkspaceFiles(before?.files)
    const callEnd = before?.endCall ? await endCall(before.endCall) : ''
    if (spec.pauseBefore === i) {
        const from = captured.length
        console.log(`[${SCENARIO}/${PROVIDER}/${LABEL}] pause of ${PAUSE_SEC} s`)
        await new Promise(r => setTimeout(r, PAUSE_SEC * 1000))
        pause = { seconds: PAUSE_SEC, calls: PROVIDER === 'openrouter' ? captured.slice(from).map(callOf) : [] }
    }
    const message = (site ? template.replaceAll('{site}', site.url) : template).replace('{call-end}', () => callEnd || 'The call is over.')
    const turn = await chat(agentId, message, connectionId, sessionId)
    sessionId = turn.sessionId ?? sessionId
    const calls = PROVIDER === 'openrouter' ? turn.requests.map(callOf) : await recordedCalls(agentId, turn.runId)
    for (const check of spec.checks.filter(c => c.turn === i)) checks.push({ turn: i, name: check.name, pass: check.pass({ workspace, text: turn.text, toolNames: turn.toolNames }) })
    turns.push({ i, message: template, status: turn.status, steps: turn.steps, tools: turn.toolNames, followUpReads: turn.followUpReads, compactions: turn.compactions, context: turn.context, seconds: turn.seconds, text: turn.text, calls, totals: totalsOf(calls) })
    const t = totalsOf(calls)
    console.log(`[${SCENARIO}/${PROVIDER}/${LABEL}] turn ${i} ${turn.status} steps=${turn.steps} compactions=${turn.compactions} context=${turn.context ?? '-'} calls=${t.calls} max=${t.maxPrompt} uncached=${t.uncached} billed=$${t.billed} eq=$${t.equivalent} tools=${turn.toolNames.join(',')}`)
}
await site?.close()

const calls = PROVIDER === 'openrouter' ? captured.map(callOf) : await cliCalls()
const totals = totalsOf(calls)
const passed = checks.filter(c => c.pass).length
const name = runName(SCENARIO)
const pauseInfo = spec.pauseBefore === undefined ? undefined : { beforeTurn: spec.pauseBefore, seconds: pause?.seconds, totals: pause ? totalsOf(pause.calls) : undefined }
const file = save(name, { scenario: SCENARIO, provider: PROVIDER, model: MODEL, label: LABEL, at: new Date().toISOString(), totals, checks, turns, calls, ...(pauseInfo ? { pause: pauseInfo } : {}) })
// The requests themselves, with the usage the provider counted: what `calibration.ts` builds the
// fixture of the estimator's test from. Kept out of the run file, they weigh megabytes.
if (process.env.KEEP_BODIES) save(`bodies-${name}`, { model: MODEL, requests: captured.map(({ body, usage }) => ({ body, usage })) })
console.log(`[${SCENARIO}/${PROVIDER}/${LABEL}] TOTAL ${JSON.stringify(totals)} checks ${passed}/${checks.length}`)
for (const check of checks.filter(c => !c.pass)) console.log(`  FAILED turn ${check.turn}: ${check.name}`)
console.log(file)
process.exit(0)
