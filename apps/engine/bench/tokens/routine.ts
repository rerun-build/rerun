// The same routine fired three times on a fresh coworker: cold, 2 minutes later, then 10 minutes
// later. What the second and third runs still read from the cache says how long it lives.
// ROUTINE_GAPS (seconds, comma separated) changes the gaps: `0` alone measures one cold run.
import { app, callOf, captured, connect, LABEL, makeAgent, MODEL, PROVIDER, recordedCalls, runName, save, totalsOf, waitForRun, type Call } from './engine.js'
import { isBilled } from './providers.js'

const GAPS = (process.env.ROUTINE_GAPS ?? '0,120,600').split(',').map(Number)
const json = { 'content-type': 'application/json' }

const connectionId = await connect()
const agentId = `routine${Date.now().toString(36)}`
await makeAgent(agentId, { connectionId, provider: PROVIDER, model: MODEL }, 'You are Digest, a monitoring assistant for a small marketing agency in Brittany. Every morning you read a few sources and write a short digest.')
const created = await app.request(`/agents/${agentId}/schedules`, {
    method: 'POST',
    headers: json,
    body: JSON.stringify({
        name: 'Morning digest',
        cron: '0 8 * * *',
        body: 'Read https://en.wikipedia.org/wiki/Brittany and https://en.wikipedia.org/wiki/Rennes, then write a 6-line digest of the most useful facts for a marketing agency to digest.md in your workspace. Then tell me in 3 lines what you wrote.',
        connectionId,
        model: MODEL,
    }),
})
if (!created.ok) throw new Error(`schedule: ${created.status} ${await created.text()}`)
const { slug } = (await created.json()) as { slug: string }

const runs: { gapSeconds: number; runId: string; calls: Call[] }[] = []
for (const gap of GAPS) {
    await new Promise(r => setTimeout(r, gap * 1000))
    const first = captured.length
    const res = await app.request(`/agents/${agentId}/schedules/${slug}/run`, { method: 'POST', headers: json })
    const { runId } = (await res.json()) as { runId: string }
    await waitForRun(agentId, runId)
    const calls = isBilled(PROVIDER) ? captured.slice(first).map(callOf) : await recordedCalls(agentId, runId)
    runs.push({ gapSeconds: gap, runId, calls })
    const t = totalsOf(calls)
    console.log(`[routine/${PROVIDER}/${LABEL}] after ${gap}s: calls=${t.calls} read=${t.read} write=${t.write} uncached=${t.uncached} billed=$${t.billed} eq=$${t.equivalent}`)
}

const totals = totalsOf(runs.flatMap(r => r.calls))
const file = save(runName('routine'), { scenario: 'routine', provider: PROVIDER, model: MODEL, label: LABEL, at: new Date().toISOString(), totals, checks: [], runs: runs.map(r => ({ ...r, totals: totalsOf(r.calls) })) })
console.log(`[routine/${PROVIDER}/${LABEL}] TOTAL ${JSON.stringify(totals)}`)
console.log(file)
process.exit(0)
