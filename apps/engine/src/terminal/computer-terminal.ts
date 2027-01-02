import { bestEffort, type RemoteMethod, type RemoteParams, type TerminalSize } from '@rerun/contracts'
import { newId } from '../lib/ids.js'
import { RemoteCallError } from '../remote/connection.js'
import { liveConnection } from '../remote/registry.js'
import type { OpenedTerminal, TerminalEvents } from './types.js'

type ComputerTerminal = { computerId: string; jobId?: string; author: string; size: TerminalSize }

// A terminal on a linked computer, over the socket its desktop app keeps with the engine.
export async function openComputerTerminal({ computerId, jobId, author, size }: ComputerTerminal, { output, exited }: TerminalEvents): Promise<OpenedTerminal> {
    const connection = liveConnection(computerId)
    if (!connection) throw new RemoteCallError('disconnected', 'The computer is offline.')
    const termId = newId()
    const stopListening = connection.onEvent(event => {
        if (event.event === 'terminal.output' && event.termId === termId) output(event.data)
        if (event.event === 'terminal.exited' && event.termId === termId) {
            leave()
            exited({ exitCode: event.exitCode, reason: event.reason })
        }
    })
    const stopWaiting = connection.onClose(() => {
        leave()
        exited({ exitCode: null, reason: 'disconnected' })
    })
    const leave = () => {
        stopListening()
        stopWaiting()
    }
    // What the computer does not take (it went away, the shell ended) is told by its events.
    const tell = <M extends RemoteMethod>(method: M, params: RemoteParams<M>) => bestEffort(connection.call(method, params), 'terminal: not taken by the computer')
    const close = () => {
        leave()
        tell('terminal.close', { termId })
    }
    try {
        const { title } = await connection.call('terminal.open', { termId, ...size, ...(jobId ? { jobId } : {}), author })
        return {
            title,
            handle: {
                input: data => {
                    tell('terminal.input', { termId, data })
                    return true
                },
                resize: next => tell('terminal.resize', { termId, ...next }),
                ack: chars => tell('terminal.ack', { termId, chars }),
                end: close,
            },
        }
    } catch (err) {
        close()
        throw err
    }
}
