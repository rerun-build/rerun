'use client'

import { terminalEmbedAnswerSchema, terminalEmbedSchema, type TerminalEmbed, type TerminalEmbedMessage } from '@rerun/contracts'
import { useCallback, useEffect, useRef, useState } from 'react'

import type { TerminalSocket } from '@/app/api/_actions/terminal.actions'
import { cn } from '@/lib/utils'

import { TerminalView } from './TerminalView'
import type { TerminalStatus } from './types'

declare global {
    interface Window {
        rerunTerminal?: unknown
        rerunTerminalAnswer?: (answer: unknown) => void
    }
}

const tell = (message: TerminalEmbedMessage) => window.ReactNativeWebView?.postMessage(JSON.stringify(message))

// The terminal inside the mobile app's web view: the same one as in the window of the web app.
export function EmbeddedTerminal({ theme }: { theme: 'light' | 'dark' }) {
    const [embedded, setEmbedded] = useState<TerminalEmbed | null>(null)
    const [status, setStatus] = useState<TerminalStatus>({ state: 'connecting' })
    const asked = useRef(new Map<number, (socket: TerminalSocket) => void>())
    const lastId = useRef(0)

    useEffect(() => {
        window.rerunTerminalAnswer = raw => {
            const answer = terminalEmbedAnswerSchema.safeParse(raw).data
            if (!answer) return
            asked.current.get(answer.id)?.('socketUrl' in answer ? { ok: true, socketUrl: answer.socketUrl } : { ok: false, error: answer.error, denied: answer.denied ? 'forbidden' : undefined })
            asked.current.delete(answer.id)
        }
        const take = (value: unknown) => setEmbedded(terminalEmbedSchema.safeParse(value).data ?? null)
        take(window.rerunTerminal)
        return () => {
            delete window.rerunTerminalAnswer
        }
    }, [])

    const connect = useCallback(
        () =>
            new Promise<TerminalSocket>(resolve => {
                const id = ++lastId.current
                asked.current.set(id, resolve)
                tell({ kind: 'connect', id })
            }),
        [],
    )

    return (
        <main className={cn('h-dvh w-screen overflow-hidden bg-background text-foreground', theme)}>
            {embedded && <TerminalView kind={embedded.kind} title={embedded.title} status={status} connect={connect} onStatus={setStatus} focusKey={embedded.kind === 'shell' ? 'open' : undefined} className="h-full" />}
        </main>
    )
}
