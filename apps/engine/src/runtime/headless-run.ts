import type { ModelOverride } from '../agents/providers.js'
import type { LoadedAgent } from '../agents/types.js'
import { startRun } from '../db/repos/runs.js'
import type { LimitResume } from './limit-resume.js'
import { runAgent, type AgentRun, type RunTrigger } from './loop.js'
import { mergeRunStream } from './run-stream-merge.js'
import { registerRun } from './stream.js'

// A run nobody is streaming over HTTP (schedule, trigger, call_agent). It still publishes its
// UI message stream to the run hub, so the dashboard can attach to it later and replay it from
// the start. The returned promise settles as soon as `runAgent` hands back, so callers keep the
// error they used to get for a failed run preparation instead of losing it inside the stream.
// `resume` carries on a run paused on a spent subscription: the turn is already stored, `message` is not sent.
export async function startHeadlessRun(agent: LoadedAgent, sessionId: string, message: string, override: ModelOverride | undefined, trigger: RunTrigger, opts: { runId?: string; resume?: LimitResume } = {}): Promise<AgentRun> {
    const run = await startRun(agent.id, sessionId, opts.runId)

    let started!: (value: AgentRun) => void
    let failed!: (reason: unknown) => void
    const startedPromise = new Promise<AgentRun>((resolve, reject) => {
        started = resolve
        failed = reject
    })

    const registered = registerRun(run.id, async writer => {
        let agentRun: AgentRun
        try {
            agentRun = await runAgent(agent, sessionId, message, override, writer, run.id, trigger, opts.resume)
        } catch (err) {
            failed(err)
            throw err
        }
        started(agentRun)
        mergeRunStream(writer, agentRun)
    })

    // No body means nothing drains the run, so it would never start and the caller would wait
    // forever. It cannot happen with a stream-backed response, but the deadlock is worth ruling out.
    if (!registered.body) throw new Error('failed to open the run stream')

    return startedPromise
}
