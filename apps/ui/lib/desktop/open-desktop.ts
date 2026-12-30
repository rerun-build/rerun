'use client'

import type { DesktopViewMode } from '@rerun/contracts'

import type { DesktopSocket } from '@/app/api/_actions/desktop.actions'
import { withinReadLimit } from '@/lib/reads/time-limit'

// A little past what the hub gives the machine to start a screen (45 s), so its own answer comes first.
const OPEN_LIMIT_MS = 50_000

// Opens the screen of a coworker, to watch it or drive it. Always answers: a hub that says nothing is a
// screen out of reach. Whoever leaves before the answer aborts `stop`: a browser on HTTP/1.1 holds six
// connections to the hub, and the ones left waiting on a machine would keep every other request out.
export async function openDesktop(agentId: string, mode: DesktopViewMode, stop?: AbortSignal): Promise<DesktopSocket> {
    const { timeZone } = Intl.DateTimeFormat().resolvedOptions()
    try {
        return await withinReadLimit(async signal => {
            const response = await fetch(`/api/agents/${encodeURIComponent(agentId)}/desktop`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ mode, timeZone }), signal })
            if (!response.ok) throw new Error(`desktop answered ${response.status}`)
            return (await response.json()) as DesktopSocket
        }, OPEN_LIMIT_MS, stop)
    } catch (err) {
        if (!stop?.aborted) console.warn('[desktop] screen not opened', err)
        return { ok: false, error: '', code: 'desktopUnreachable' }
    }
}
