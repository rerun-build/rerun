import { DESKTOP_WS_PATH } from '@rerun/contracts'

import { NoEngineError } from '@/app/api/_services/workspace-engine.service'
import { engineSocketUrl } from '@/app/api/_services/engine-socket.service'
import { buildBaseUrl } from '@/lib/engine/base-url'
import { supportsDesktop } from '@/lib/engine/client'
import { mintDesktopTicket, type DesktopTicketClaims } from '@/lib/engine/engine-ticket'
import type { EngineConnection } from '@/lib/engine/types'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { selectMaybeSingle } from '@/supabase/supabase-helpers'
import { AppError, type ErrorCode } from '@/lib/i18n/action-error'

const DESKTOP_ENGINE_COLUMNS = ['engine_host', 'engine_api_key', 'host_id', 'box_index'] as const

export class DesktopUnavailableError extends AppError {
    constructor(code: ErrorCode) {
        super(code)
        this.name = 'DesktopUnavailableError'
    }
}

export type WorkspaceDesktop = { conn: EngineConnection; socketBase: string }

// The address every socket a person opens on the machine shares (a screen, a terminal): the one its host relays.
export async function workspaceSocket(workspaceId: number, refusals: { supports?: (conn: EngineConnection) => Promise<boolean>; needsUpdate: ErrorCode; notHereYet: ErrorCode }): Promise<WorkspaceDesktop> {
    const supabase = createServiceRoleClient()
    const { data } = await selectMaybeSingle(supabase, 'engine_pool', DESKTOP_ENGINE_COLUMNS, { claimed_by_workspace_id: workspaceId })
    if (!data?.engine_host) throw new NoEngineError()
    const conn = { baseUrl: buildBaseUrl(data.engine_host), apiKey: data.engine_api_key }
    if (refusals.supports && !(await refusals.supports(conn))) throw new DesktopUnavailableError(refusals.needsUpdate)
    const socketBase = await engineSocketUrl(conn, data.host_id, data.box_index, DESKTOP_WS_PATH)
    if (!socketBase) throw new DesktopUnavailableError(refusals.notHereYet)
    return { conn, socketBase }
}

export async function resolveWorkspaceDesktop(workspaceId: number): Promise<WorkspaceDesktop> {
    return workspaceSocket(workspaceId, { supports: supportsDesktop, needsUpdate: 'desktopNeedsUpdate', notHereYet: 'desktopNotHereYet' })
}

// Every agent of a machine answers on the same address: the ticket is what picks the screen.
export function desktopSocketUrl(desktop: WorkspaceDesktop, claims: DesktopTicketClaims): string {
    return `${desktop.socketBase}?ticket=${encodeURIComponent(mintDesktopTicket(desktop.conn.apiKey ?? '', claims))}`
}
