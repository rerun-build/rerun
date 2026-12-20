import { env } from '../../config/env.js'

// Every address of Microsoft a Copilot connection calls, moved onto `RERUN_COPILOT_TEST_ORIGIN` when it
// is set: path and query stay, the scheme follows (`wss` for a WebSocket on an `http` test origin).
export function copilotEndpoint(real: string): string {
    const origin = env().RERUN_COPILOT_TEST_ORIGIN
    if (!origin) return real
    const target = new URL(real)
    const test = new URL(origin)
    target.host = test.host
    target.protocol = target.protocol === 'wss:' || target.protocol === 'ws:' ? (test.protocol === 'https:' ? 'wss:' : 'ws:') : test.protocol
    return target.toString()
}
