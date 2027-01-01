import { connect } from 'node:net'
import { WebSocketServer, type WebSocket } from 'ws'
import { agentExists } from '../agents/loader.js'
import { driverActed, driverJoined, driverLeft, ensureDesktop, viewerJoined, viewerLeft } from './session.js'
import { verifyDesktopTicket, type DesktopTicket } from './ticket.js'
import { askPersonAccess, NOBODY } from '../runtime/person-access.js'
import { logger } from '../lib/logger.js'
import { refuseUpgrade, type UpgradeHandler } from '../http/upgrade.js'

// KeyEvent, PointerEvent, and the extended key event noVNC prefers when the server offers it.
const INPUT_MESSAGE_TYPES = new Set([4, 5, 255])
const SHORTEST_INPUT_MESSAGE = 6

const POINTER_EVENT = 5

// The handshake never opens on one of these bytes with this length, so no RFB state is tracked.
// A pointer that moves with no button down is a person looking around, not one taking the screen.
const isInput = (data: Buffer): boolean => data.length >= SHORTEST_INPUT_MESSAGE && INPUT_MESSAGE_TYPES.has(data[0]!) && (data[0] !== POINTER_EVENT || data[1] !== 0)

// How often the hub is asked whether the person at the screen may still see it, and how long a hub that
// does not answer keeps it open: long enough for one to restart.
type ScreenChecks = { checkEveryMs?: number; silentForMs?: number }

// Asks before the screen opens, then for as long as it is open. False: they may not see it, or left. A
// ticket that names no one is an older hub's, which does not know the question: under one that does, it
// opens nothing, as every coworker of the machine can read the key that signs it.
async function watchAccess(ws: WebSocket, { agentId, personId = NOBODY }: DesktopTicket, { checkEveryMs = 60_000, silentForMs = 10 * 60_000 }: ScreenChecks): Promise<boolean> {
    let answeredAt = Date.now()
    const allowed = async (): Promise<boolean> => {
        const asked = await askPersonAccess(agentId, personId)
        if (asked.state !== 'unanswered') answeredAt = Date.now()
        return asked.state === 'answered' ? asked.access.computer : Date.now() - answeredAt < silentForMs
    }
    let timer: NodeJS.Timeout | undefined
    ws.once('close', () => clearTimeout(timer))
    ws.once('error', () => ws.terminate())
    const check = async (): Promise<boolean> => {
        const open = await allowed()
        if (ws.readyState !== ws.OPEN) return false
        if (!open) {
            logger.info({ agentId }, 'desktop viewer closed: they may not see this screen')
            ws.terminate()
            return false
        }
        timer = setTimeout(() => void check(), checkEveryMs)
        return true
    }
    return check()
}

async function pipeToVnc(ws: WebSocket, ticket: DesktopTicket, checks: ScreenChecks): Promise<void> {
    const { agentId, mode } = ticket
    if (!(await watchAccess(ws, ticket, checks))) return
    let vncPort: number
    try {
        ;({ vncPort } = await ensureDesktop(agentId))
    } catch (err) {
        logger.warn({ err, agentId }, 'desktop viewer refused')
        ws.close(1011, 'desktop unavailable')
        return
    }
    if (ws.readyState !== ws.OPEN) return
    const vnc = connect(vncPort, '127.0.0.1')
    const driving = mode === 'drive'
    viewerJoined(agentId)
    if (driving) driverJoined(agentId)
    const openedAt = Date.now()
    let vncSpoke = false
    let viewerSpoke = false
    let left = false
    const leave = (closedBy: 'viewer' | 'vnc') => {
        if (left) return
        left = true
        // The VNC server speaks first and the viewer answers: which of the two stayed silent says where it broke.
        if (!viewerSpoke) logger.info({ agentId, mode, openMs: Date.now() - openedAt, vncSpoke, closedBy }, 'desktop viewer left before the screen came')
        viewerLeft(agentId)
        if (driving) driverLeft(agentId)
        vnc.destroy()
        ws.close()
    }
    vnc.on('data', chunk => {
        vncSpoke = true
        ws.send(chunk)
    })
    vnc.once('close', () => leave('vnc'))
    vnc.once('error', () => leave('vnc'))
    ws.on('message', data => {
        viewerSpoke = true
        if (driving && isInput(data as Buffer)) driverActed(agentId)
        vnc.write(data as Buffer)
    })
    ws.once('close', () => leave('viewer'))
    ws.once('error', () => leave('viewer'))
}

// A browser reaches it directly, so nothing opens without a ticket. The screen it opens is the one of
// the agent the ticket names, never one the caller picks.
export function desktopUpgradeHandler(checks: ScreenChecks = {}): UpgradeHandler {
    const wss = new WebSocketServer({ noServer: true })
    return (request, socket, head, url) => {
        const ticket = verifyDesktopTicket(url.searchParams.get('ticket'))
        if (!ticket || !agentExists(ticket.agentId)) return refuseUpgrade(socket, '401 Unauthorized')
        wss.handleUpgrade(request, socket, head, ws => void pipeToVnc(ws, ticket, checks))
    }
}
