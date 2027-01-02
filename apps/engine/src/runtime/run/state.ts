import type { ContextOccupancy, ProviderSwitch, RouteChoice } from '@rerun/contracts'
import type { RunModel } from '../../agents/availability.js'
import type { ModelOverride } from '../../agents/providers.js'
import type { QuickRepliesCapture } from '../../agents/quick-replies-stream.js'
import type { LoadedAgent } from '../../agents/types.js'
import type { MessageRow } from '../../db/schema.js'
import type { InRunSummary } from '../compaction/in-run.js'

// Everything one attempt of a run changes as it goes, in one place: the preparation fills it, the
// stream callbacks move it on, and the end of the run reads it back. A backup taking over gets an
// attempt, and a state, of its own.
export type AttemptState = {
    // The agent bound to the connection the attempt bills, once the preparation chose it.
    agent: LoadedAgent
    runOverride: ModelOverride | undefined
    connection: RunModel['connection']
    provider: RunModel['provider']
    model: string
    providerSwitch: ProviderSwitch | undefined
    // The move the conversation stood on when the attempt opened, read only when backups are set.
    standingSwitch?: ProviderSwitch | null
    // The switch lines not stored yet beside a message of the run.
    unstoredSwitches: ProviderSwitch[]
    // The route Smart routing picked for the turn, and its line while it is not stored yet.
    route: RouteChoice | undefined
    unstoredRoute: RouteChoice | undefined
    closeTools: () => Promise<void>
    closeModel: () => Promise<void>
    closeRelays: () => Promise<void>
    // The user's turn, written while the model already answers.
    appendP: Promise<MessageRow | void>
    inRunSummary: InRunSummary | undefined
    // The routine_nothing_new tool was called in this attempt: a backup taking over starts without it.
    nothingNew: boolean
    // The emoji the coworker last set on a message in this attempt.
    reactedWith: string | undefined
    contextUsage: (() => ContextOccupancy | undefined) | undefined
    quickReplies: (() => QuickRepliesCapture | undefined) | undefined
    // The sign-in lease of a CLI provider, given back once its process is gone.
    cliAuthP: Promise<() => void> | undefined
    // The Claude token the CLI was spawned with.
    spawnToken: string | undefined
    cliThreadId: string | undefined
    // Summarises the conversation on the edge of its cache, once the turn is over (`idle-compaction.ts`).
    compactWhenIdle: (() => Promise<void>) | undefined
    // What the last step of the attempt sent and received, as its provider counted it.
    lastContextTokens: number
    steps: number
    // A Claude or ChatGPT turn is one step that ends with the turn: stopped or failed before, it is written
    // with the usage the CLI reported so far.
    writeUnfinishedStep: (finishReason: 'cancelled' | 'error') => Promise<void>
    // Already the go a turn gets after its Claude token was renewed under it: a second one fails.
    afterSignInRenewal: boolean
    settled: boolean
}
