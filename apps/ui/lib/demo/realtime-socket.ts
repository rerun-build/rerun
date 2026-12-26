type PhoenixMessage = [joinRef: string | null, ref: string | null, topic: string, event: string, payload: Record<string, unknown>]

type ChangeBinding = { event: string; schema: string; table?: string; filter?: string }

function joinResponse(payload: Record<string, unknown>) {
    const config = (payload.config ?? {}) as { postgres_changes?: ChangeBinding[] }
    return { postgres_changes: (config.postgres_changes ?? []).map((binding, index) => ({ ...binding, id: index + 1 })) }
}

// The WebSocket the demo gives Supabase realtime: it opens, accepts every join, echoes the bindings a
// `postgres_changes` channel asks for, answers the heartbeats, and never sends a change. Its events are
// plain objects: the proxy's Edge bundle imports this file too, and Edge has no event constructors.
export class DemoRealtimeSocket {
    static readonly CONNECTING = 0
    static readonly OPEN = 1
    static readonly CLOSING = 2
    static readonly CLOSED = 3

    readonly url: string
    readyState = DemoRealtimeSocket.CONNECTING
    binaryType = 'arraybuffer'
    protocol = ''
    extensions = ''
    bufferedAmount = 0
    onopen: ((event: Event) => void) | null = null
    onmessage: ((event: MessageEvent) => void) | null = null
    onerror: ((event: Event) => void) | null = null
    onclose: ((event: CloseEvent) => void) | null = null

    constructor(url: string | URL) {
        this.url = String(url)
        setTimeout(() => {
            if (this.readyState !== DemoRealtimeSocket.CONNECTING) return
            this.readyState = DemoRealtimeSocket.OPEN
            this.onopen?.({ type: 'open' } as Event)
        }, 0)
    }

    send(data: string | ArrayBufferLike | Blob | ArrayBufferView) {
        if (typeof data !== 'string') return
        const [joinRef, ref, topic, event, payload] = JSON.parse(data) as PhoenixMessage
        if (ref === null) return
        const response = event === 'phx_join' ? joinResponse(payload) : {}
        this.reply([joinRef, ref, topic, 'phx_reply', { status: 'ok', response }])
    }

    close() {
        if (this.readyState === DemoRealtimeSocket.CLOSED) return
        this.readyState = DemoRealtimeSocket.CLOSED
        this.onclose?.({ type: 'close', code: 1000, reason: '', wasClean: true } as CloseEvent)
    }

    addEventListener() {}
    removeEventListener() {}
    dispatchEvent() {
        return false
    }

    private reply(message: PhoenixMessage) {
        setTimeout(() => {
            if (this.readyState !== DemoRealtimeSocket.OPEN) return
            this.onmessage?.({ type: 'message', data: JSON.stringify(message) } as MessageEvent)
        }, 0)
    }
}
