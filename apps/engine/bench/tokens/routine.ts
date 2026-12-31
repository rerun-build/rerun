// A routine of `scenarios.routine.ts` fired one or several times on a fresh coworker, then what a person
// answers in its session. SCENARIO picks it (`routine` by default: cold, 2 minutes later, then 10 minutes
// later, what the second and third runs still read from the cache says how long it lives).
// ROUTINE_GAPS (seconds, comma separated) changes the gaps: `0` alone measures one cold run.
import { app, BENCH_AUTHOR, callOf, captured, chat, connect, getRun, LABEL, MODEL, PROVIDER, recordedCalls, runName, save, saveBodies, toolUse, totalsOf, waitForRun, type Call, type ToolUse } from './engine.js'
import { isBilled } from './providers.js'
import { ROUTINES, type RoutineCheck } from './scenarios.routine.js'
import { addMemories, CONTROL, setUpAgent, workspaceOf } from './setup.js'

const { listToolCalls } = await import('../../src/db/repos/telemetry.js')
const { collectAssistantText } = await import('../../src/db/repos/messages.js')

const SCENARIO = process.env.SCENARIO ?? 'routine'
const spec = ROUTINES[SCENARIO]
if (!spec) throw new Error(`unknown routine ${SCENARIO}: ${Object.keys(ROUTINES).join(', ')}`)
const GAPS = process.env.ROUTINE_GAPS?.split(',').map(Number) ?? spec.gaps
const json = { 'content-type': 'application/json' }

const connectionId = await connect()
const agentId = `${SCENARIO}${Date.now().toString(36)}`
const learnsNothing = CONTROL && spec.control === 'learns nothing'
const mcpCalls = await setUpAgent(agentId, { connectionId, provider: PROVIDER, model: MODEL }, spec.soul, spec.setup, spec.control === 'learns nothing' ? spec.setup : spec.control)
const created = await app.request(`/agents/${agentId}/schedules`, { method: 'POST', headers: json, body: JSON.stringify({ name: spec.name, cron: '0 8 * * *', body: spec.body, connectionId, model: MODEL }) })
if (!created.ok) throw new Error(`schedule: ${created.status} ${await created.text()}`)
const { slug } = (await created.json()) as { slug: string }

type Verdict = { on: RoutineCheck['on']; name: string; pass: boolean }
const checks: Verdict[] = []
const signals: Verdict[] = []
const allUses: ToolUse[] = []

function judge(on: RoutineCheck['on'], text: string, uses: ToolUse[]): void {
    allUses.push(...uses)
    const context = { workspace: workspaceOf(agentId), text, toolNames: uses.map(use => use.name), uses, allUses, mcpCalls: mcpCalls() }
    const verdicts = (list: RoutineCheck[] = []): Verdict[] => list.filter(check => check.on === on).map(check => ({ on, name: check.name, pass: check.pass(context) }))
    checks.push(...verdicts(spec!.checks))
    signals.push(...verdicts(spec!.signals))
}

type Pass = { gapSeconds: number; runId?: string; status?: string; seconds: number; text: string; uses: ToolUse[]; calls: Call[] }
const report = (label: string, pass: Pass): void => {
    const t = totalsOf(pass.calls)
    console.log(`[${SCENARIO}/${PROVIDER}/${LABEL}] ${label}: ${pass.status} ${pass.seconds}s calls=${t.calls} read=${t.read} write=${t.write} uncached=${t.uncached} billed=$${t.billed} eq=$${t.equivalent} tools=${pass.uses.map(use => use.name).join(',')}`)
}

const runs: Pass[] = []
let sessionId: string | undefined
for (const [i, gap] of GAPS.entries()) {
    await new Promise(r => setTimeout(r, gap * 1000))
    if (!learnsNothing) await addMemories(agentId, spec.learns?.[i])
    const first = captured.length
    const started = Date.now()
    const res = await app.request(`/agents/${agentId}/schedules/${slug}/run`, { method: 'POST', headers: json })
    const fired = (await res.json()) as { runId: string; sessionId: string }
    sessionId = fired.sessionId
    await waitForRun(agentId, fired.runId)
    const run = await getRun(agentId, fired.runId)
    const uses = (await listToolCalls(agentId, fired.runId)).map(call => toolUse(call.toolName, JSON.parse(call.inputJson ?? '{}')))
    const text = await collectAssistantText(agentId, sessionId, new Date(started - 1_000).toISOString(), null)
    const calls = isBilled(PROVIDER) ? captured.slice(first).map(callOf) : await recordedCalls(agentId, fired.runId)
    const pass = { gapSeconds: gap, runId: fired.runId, status: run?.status, seconds: Math.round((Date.now() - started) / 1000), text, uses, calls }
    runs.push(pass)
    judge(i, text, uses)
    report(`after ${gap}s`, pass)
}

const replies: Pass[] = []
for (const [i, message] of (spec.replies ?? []).entries()) {
    const turn = await chat(agentId, message, connectionId, sessionId, undefined, BENCH_AUTHOR)
    const calls = isBilled(PROVIDER) ? turn.requests.map(callOf) : await recordedCalls(agentId, turn.runId)
    const pass = { gapSeconds: 0, runId: turn.runId, status: turn.status, seconds: turn.seconds, text: turn.text, uses: turn.uses, calls }
    replies.push(pass)
    judge(`reply ${i}`, turn.text, turn.uses)
    report(`reply ${i}`, pass)
}

const totals = totalsOf([...runs, ...replies].flatMap(pass => pass.calls))
const withTotals = (pass: Pass) => ({ ...pass, totals: totalsOf(pass.calls) })
const name = runName(SCENARIO)
const file = save(name, {
    scenario: SCENARIO,
    provider: PROVIDER,
    model: MODEL,
    label: LABEL,
    at: new Date().toISOString(),
    totals,
    checks,
    ...(signals.length ? { signals } : {}),
    ...(CONTROL ? { control: true } : {}),
    runs: runs.map(withTotals),
    ...(replies.length ? { replies: replies.map(withTotals) } : {}),
})
saveBodies(name)
console.log(`[${SCENARIO}/${PROVIDER}/${LABEL}] TOTAL ${JSON.stringify(totals)} checks ${checks.filter(check => check.pass).length}/${checks.length}`)
for (const check of checks.filter(c => !c.pass)) console.log(`  FAILED on ${check.on}: ${check.name}`)
for (const signal of signals) console.log(`  signal on ${signal.on}: ${signal.name}: ${signal.pass ? 'yes' : 'no'}`)
console.log(file)
process.exit(0)
