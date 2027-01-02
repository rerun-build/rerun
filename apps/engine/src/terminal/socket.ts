import { WebSocketServer, type WebSocket } from 'ws'
import { parseRemoteFrame, terminalClientFrameSchema, terminalSizeSchema, type TerminalExitReason, type TerminalHandle, type TerminalServerFrame, type TerminalSize, type TerminalTarget } from '@rerun/contracts'
import { refuseUpgrade, type UpgradeHandler } from '../http/upgrade.js'
import { logger } from '../lib/logger.js'
import { RemoteCallError } from '../remote/connection.js'
import { askTerminalAccess, spendGrant, terminalGrantOf } from './access.js'
import { openComputerTerminal } from './computer-terminal.js'
import { openMachineShell } from './machine-shell.js'
import type { OpenedTerminal, TerminalEvents } from './types.js'

// How often the hub is asked whether the person may still be there, how long one that does not answer
// keeps a terminal open, and how often the other end is asked for a sign of life: a phone that lost its
// network closes nothing, and its shell would stay.
type TerminalChecks = { checkEveryMs?: number; silentForMs?: number; pingEveryMs?: number }

const MAX_FRAME_BYTES = 1024 * 1024
const DEFAULT_SIZE: TerminalSize = { cols: 80, rows: 24 }

function openTarget(target: TerminalTarget, author: string, size: TerminalSize, events: TerminalEvents): OpenedTerminal | Promise<OpenedTerminal> {
    if (target.kind === 'machine') return openMachineShell(size, events)
    return openComputerTerminal({ computerId: target.computerId, jobId: target.jobId, author, size }, events)
}

function whyNotOpened(err: unknown): TerminalExitReason {
    if (!(err instanceof RemoteCallError)) return 'failed'
    if (err.code === 'disconnected' || err.code === 'paused') return err.code
    return err.code === 'capability_off' ? 'switched_off' : 'failed'
}

async function serveTerminal(ws: WebSocket, grant: string, size: TerminalSize, { checkEveryMs = 60_000, silentForMs = 10 * 60_000, pingEveryMs = 30_000 }: TerminalChecks): Promise<void> {
    let handle: TerminalHandle | null = null
    let recheck: NodeJS.Timeout | undefined
    let heard = true
    const send = (frame: TerminalServerFrame) => {
        if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(frame))
    }
    const events: TerminalEvents = {
        output: data => send({ type: 'output', data }),
        exited: exit => {
            handle = null
            send({ type: 'exited', ...exit })
            ws.close()
        },
    }
    const leave = (reason: TerminalExitReason) => {
        handle?.end()
        events.exited({ exitCode: null, reason })
    }

    const pinger = setInterval(() => {
        if (!heard) return ws.terminate()
        heard = false
        ws.ping()
    }, pingEveryMs)
    ws.on('pong', () => (heard = true))
    ws.once('error', () => ws.terminate())
    ws.once('close', () => {
        clearInterval(pinger)
        clearTimeout(recheck)
        handle?.end()
        handle = null
    })
    ws.on('message', (data, isBinary) => {
        heard = true
        const frame = isBinary ? null : parseRemoteFrame(terminalClientFrameSchema, data.toString())
        if (frame?.type === 'input') handle?.input(frame.data)
        if (frame?.type === 'resize') handle?.resize({ cols: frame.cols, rows: frame.rows })
        if (frame?.type === 'ack') handle?.ack(frame.chars)
    })

    const access = await askTerminalAccess(grant, true)
    if (access.state !== 'allowed') return leave(access.state === 'refused' ? 'forbidden' : 'failed')
    if (ws.readyState !== ws.OPEN) return
    const { target, author } = access
    const where = target.kind === 'computer' ? { computerId: target.computerId, jobId: target.jobId } : { machine: true }
    try {
        const opened = await openTarget(target, author, size, events)
        // The person left, or the shell ended, while it was opening.
        if (ws.readyState !== ws.OPEN) return opened.handle.end()
        handle = opened.handle
        send({ type: 'opened', title: opened.title })
        logger.info(where, 'terminal opened')
    } catch (err) {
        logger.warn({ err, ...where }, 'terminal not opened')
        return leave(whyNotOpened(err))
    }

    let answeredAt = Date.now()
    const check = async (): Promise<void> => {
        const { state } = await askTerminalAccess(grant, false)
        if (ws.readyState !== ws.OPEN) return
        if (state !== 'unanswered') answeredAt = Date.now()
        if (state === 'refused') return leave('forbidden')
        if (Date.now() - answeredAt >= silentForMs) return leave('failed')
        recheck = setTimeout(() => void check(), checkEveryMs)
    }
    recheck = setTimeout(() => void check(), checkEveryMs)
}

const sizeOf = (url: URL): TerminalSize => terminalSizeSchema.catch(DEFAULT_SIZE).parse({ cols: Number(url.searchParams.get('cols')), rows: Number(url.searchParams.get('rows')) })

// Terminals share the path of the screens, the one each host already relays to its machines: the ticket
// says which of the two it opens, and `otherwise` takes the rest.
export function terminalUpgradeHandler({ otherwise, ...checks }: TerminalChecks & { otherwise: UpgradeHandler }): UpgradeHandler {
    const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_FRAME_BYTES })
    return (request, socket, head, url) => {
        const grant = terminalGrantOf(url.searchParams.get('ticket'))
        if (!grant) return otherwise(request, socket, head, url)
        if (!spendGrant(grant)) return refuseUpgrade(socket, '401 Unauthorized')
        wss.handleUpgrade(request, socket, head, ws => void serveTerminal(ws, grant, sizeOf(url), checks))
    }
}
