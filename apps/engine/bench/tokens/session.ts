// Replays one conversation of `scenarios.ts` on one provider and writes every model call, the
// totals and the checks to the output folder. SCENARIO, PROVIDER, MODEL and LABEL pick the run.
import type { Call, ToolUse } from './engine.js'
import { startFakeHub } from './fake-hub.js'
import { isBilled } from './providers.js'
import { SCENARIOS, type Check } from './scenarios.js'
import { setSiteVersion, startSite } from './site.js'

const SCENARIO = process.env.SCENARIO ?? 'research'
const spec = SCENARIOS[SCENARIO]
if (!spec) throw new Error(`unknown scenario ${SCENARIO}: ${Object.keys(SCENARIOS).join(', ')}`)

const hub = spec.hub ? await startFakeHub() : undefined

const { BENCH_AUTHOR, callOf, captured, chat, connect, engineGet, LABEL, makeAgent, MODEL, PROVIDER, recordedCalls, runName, save, saveBodies, sessionCalls, totalsOf } = await import('./engine.js')
const { CONTROL, setUpAgent, workspaceOf, writeWorkspaceFiles } = await import('./setup.js')
const { ongoingMeetings, patchMeeting, getMeeting } = await import('../../src/db/repos/meetings.js')
const { insertAgentIndex } = await import('../../src/db/repos/agents.js')
const { appendTranscript } = await import('../../src/meetings/transcript.js')
const { endReport } = await import('../../src/meetings/wake.js')

const connectionId = await connect()
const pin = { connectionId, provider: PROVIDER, model: MODEL }
const agentId = `${SCENARIO}${Date.now().toString(36)}`
const mcpCalls = await setUpAgent(agentId, pin, spec.soul, spec.setup, spec.control)
const callee = spec.setup?.callee
if (callee) {
    await makeAgent(callee.id, { ...pin, name: callee.name }, callee.soul)
    await insertAgentIndex(callee.id, callee.name)
}

const workspace = workspaceOf(agentId)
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

let sessionId: string | undefined
const turns: Record<string, unknown>[] = []
type Verdict = { turn: number; name: string; pass: boolean }
const checks: Verdict[] = []
const signals: Verdict[] = []
const allUses: ToolUse[] = []
// What ran while nobody wrote, between two turns: on OpenRouter, the requests the spy caught then.
let pause: { seconds: number; calls: Call[] } | undefined
for (const [i, template] of spec.turns.entries()) {
    const before = spec.before?.[i]
    if (before?.siteVersion) setSiteVersion(before.siteVersion)
    await writeWorkspaceFiles(agentId, before?.files)
    const callEnd = before?.endCall ? await endCall(before.endCall) : ''
    if (spec.pauseBefore === i) {
        const from = captured.length
        console.log(`[${SCENARIO}/${PROVIDER}/${LABEL}] pause of ${PAUSE_SEC} s`)
        await new Promise(r => setTimeout(r, PAUSE_SEC * 1000))
        pause = { seconds: PAUSE_SEC, calls: isBilled(PROVIDER) ? captured.slice(from).map(callOf) : [] }
    }
    const message = (site ? template.replaceAll('{site}', site.url) : template).replace('{call-end}', () => callEnd || 'The call is over.')
    const turn = await chat(agentId, message, connectionId, sessionId, undefined, spec.signed ? BENCH_AUTHOR : undefined)
    sessionId = turn.sessionId ?? sessionId
    const calls = isBilled(PROVIDER) ? turn.requests.map(callOf) : await recordedCalls(agentId, turn.runId)
    allUses.push(...turn.uses)
    const context = { workspace, text: turn.text, toolNames: turn.toolNames, uses: turn.uses, allUses, mcpCalls: mcpCalls() }
    const verdicts = (list: Check[] = []): Verdict[] => list.filter(check => check.turn === i).map(check => ({ turn: i, name: check.name, pass: check.pass(context) }))
    checks.push(...verdicts(spec.checks))
    signals.push(...verdicts(spec.signals))
    turns.push({ i, message: template, status: turn.status, steps: turn.steps, tools: turn.toolNames, uses: turn.uses, followUpReads: turn.followUpReads, compactions: turn.compactions, context: turn.context, seconds: turn.seconds, text: turn.text, calls, totals: totalsOf(calls) })
    const t = totalsOf(calls)
    console.log(`[${SCENARIO}/${PROVIDER}/${LABEL}] turn ${i} ${turn.status} steps=${turn.steps} compactions=${turn.compactions} context=${turn.context ?? '-'} calls=${t.calls} max=${t.maxPrompt} uncached=${t.uncached} billed=$${t.billed} eq=$${t.equivalent} tools=${turn.toolNames.join(',')}`)
}
await site?.close()

if (callee) {
    const { runs } = (await (await engineGet(`/agents/${callee.id}/runs?limit=1`)).json()) as { runs: unknown[] }
    if (runs.length === 0) throw new Error(`${callee.name} was never called: this run measures nothing`)
}

const calls = await sessionCalls([agentId, ...(callee ? [callee.id] : [])])
const totals = totalsOf(calls)
const passed = checks.filter(c => c.pass).length
const name = runName(SCENARIO)
const pauseInfo = spec.pauseBefore === undefined ? undefined : { beforeTurn: spec.pauseBefore, seconds: pause?.seconds, totals: pause ? totalsOf(pause.calls) : undefined }
const file = save(name, { scenario: SCENARIO, provider: PROVIDER, model: MODEL, label: LABEL, at: new Date().toISOString(), totals, checks, ...(signals.length ? { signals } : {}), ...(CONTROL ? { control: true } : {}), turns, calls, ...(pauseInfo ? { pause: pauseInfo } : {}) })
saveBodies(name)
console.log(`[${SCENARIO}/${PROVIDER}/${LABEL}] TOTAL ${JSON.stringify(totals)} checks ${passed}/${checks.length}`)
for (const check of checks.filter(c => !c.pass)) console.log(`  FAILED turn ${check.turn}: ${check.name}`)
for (const signal of signals) console.log(`  signal turn ${signal.turn}: ${signal.name}: ${signal.pass ? 'yes' : 'no'}`)
console.log(file)
await hub?.close()
process.exit(0)
