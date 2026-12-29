import type { ModelMessage } from 'ai'
import { RERUN_CONNECTION_ID, providerSwitchEntry, routeEntry } from '@rerun/contracts'
import { forgetCliThread, rememberCliThread } from '../../agents/cli-threads.js'
import { appendMessage, lastMessageId, setMessageToolCalls } from '../../db/repos/messages.js'
import type { MessageRow } from '../../db/schema.js'
import { setRunProgress } from '../run-control.js'
import type { AttemptState } from './state.js'

type TurnWrites = {
    storeMessages: (messages: ModelMessage[]) => Promise<MessageRow[]>
    storeSwitches: (rows: MessageRow[]) => Promise<Map<string, unknown[]>>
    writeSidecar: (sidecar: Map<string, unknown[]>) => Promise<void>
    keepCliThread: () => Promise<void>
}

// What a turn leaves in its conversation: its messages, the lines shown beside them, and the CLI
// thread the next turn resumes.
export function turnWrites({ state, sessionId, runId, failed }: { state: AttemptState; sessionId: string; runId: string; failed: (what: string, level?: 'warn' | 'error') => (err: unknown) => undefined }): TurnWrites {
    return {
        storeMessages: async messages => {
            const rows: MessageRow[] = []
            for (const message of messages) {
                const row = await appendMessage(state.agent.id, sessionId, message).catch(failed(`storing the ${message.role} message`, 'error'))
                if (row) rows.push(row)
            }
            // The turn is in the transcript now: a side question asked before the run lets go of the
            // session would otherwise read it twice.
            setRunProgress(runId, () => [])
            return rows
        },
        // Each switch line this attempt opened with sits beside its first answer, where a reload puts it
        // back. With nothing written, they wait for the next message the run stores.
        storeSwitches: async rows => {
            const sidecar = new Map<string, unknown[]>()
            const first = rows.find(row => row.role === 'assistant')
            const route = first && state.unstoredRoute ? [routeEntry(state.unstoredRoute)] : []
            if (route.length) state.unstoredRoute = undefined
            if (first && (route.length || state.unstoredSwitches.length)) sidecar.set(first.id, [...route, ...state.unstoredSwitches.splice(0).map(providerSwitchEntry)])
            return sidecar
        },
        writeSidecar: async sidecar => {
            for (const [rowId, calls] of sidecar) await setMessageToolCalls(state.agent.id, rowId, calls).catch(failed('storing the calls beside a message'))
        },
        // The thread is only worth resuming once it holds the same turns as the session: the marker is
        // the last message written, so anything appended after this turn sends the next one to a new thread.
        keepCliThread: async () => {
            const throughMessageId = state.cliThreadId ? await lastMessageId(state.agent.id, sessionId) : undefined
            if (!state.cliThreadId || !throughMessageId) return forgetCliThread(state.agent.id, sessionId)
            rememberCliThread(state.agent.id, sessionId, { threadId: state.cliThreadId, connectionId: state.connection?.id ?? RERUN_CONNECTION_ID, throughMessageId })
        },
    }
}
