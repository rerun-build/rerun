import { mobileApi, type TerminalEmbedAnswer, type TerminalTarget } from '@rerun/contracts'

import { ApiError, hub, type Caller } from '@/api/client'

// What the terminal page is told when it asks for a socket: a fresh one each time, its ticket being spent
// within a minute, or why there is none.
export async function terminalAnswer(caller: Caller, target: TerminalTarget, id: number): Promise<TerminalEmbedAnswer> {
    try {
        const { socketUrl } = await hub(mobileApi.openTerminal, { ...caller, body: target })
        return { id, socketUrl }
    } catch (error) {
        return { id, error: error instanceof Error ? error.message : '', denied: error instanceof ApiError && (error.status === 403 || error.status === 404) }
    }
}
