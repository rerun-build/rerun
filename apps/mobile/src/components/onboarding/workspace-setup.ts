import { sleep, type ForemanTrialResult } from '@rerun/contracts'

import { ApiError } from '@/api/client'

export type SetupSteps = {
    startWorkspace: () => Promise<ForemanTrialResult>
    claimEngine: () => Promise<void>
    engineAnswers: () => Promise<boolean>
    finish: () => Promise<void>
}

// `blocked`: the workspace cannot be started from the app, only the web takes it further.
// `purchase`: the store sells the plan to this build, and the workspace starts once it is bought.
// `refused`: the hub turned the start away, which is what it does when no machine is left.
// `slow`: the machine is claimed and has not answered yet; `failed`: a step did not go through.
export type SetupOutcome = 'ready' | 'blocked' | 'purchase' | 'refused' | 'slow' | 'failed' | 'left'

const ENGINE_PATIENCE_MS = 90_000
const ENGINE_POLL_MS = 2_000

// What the welcome page does after its questions, in the same order: the workspace is started, its
// machine claimed and waited for, then the onboarding is closed. Every step can be run again. No
// machine is claimed before the plan is bought where the store sells it.
// `onPhase` says what is being waited for: the machine booked, then its Chief of Staff woken.
export async function setUpWorkspace(steps: SetupSteps, live: () => boolean, { patienceMs = ENGINE_PATIENCE_MS, pollMs = ENGINE_POLL_MS, onPhase }: { patienceMs?: number; pollMs?: number; onPhase?: (phase: 'machine' | 'waking') => void } = {}): Promise<SetupOutcome> {
    try {
        onPhase?.('machine')
        const start = await steps.startWorkspace()
        if (!start.entitled) return start.purchaseRequired ? 'purchase' : 'blocked'
        await steps.claimEngine()
        onPhase?.('waking')
        const deadline = Date.now() + patienceMs
        while (live() && !(await steps.engineAnswers().catch(() => false))) {
            if (Date.now() > deadline) return 'slow'
            await sleep(pollMs)
        }
        if (!live()) return 'left'
        await steps.finish()
        return 'ready'
    } catch (error) {
        return error instanceof ApiError && error.status === 409 ? 'refused' : 'failed'
    }
}
