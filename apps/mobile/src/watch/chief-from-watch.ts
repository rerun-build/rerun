import { bestEffort } from '@rerun/contracts'
import type { UIMessageChunk } from 'ai'

import type { Caller } from '@/api/client'
import { fetchForemanConversation } from '@/api/foreman'
import { foremanEndpoints } from '@/chat/endpoints'
import { createChatTransport } from '@/chat/transport'
import { translatorFor } from '@/i18n/translator'
import { backgroundCaller } from '@/notifications/background-caller'

import { keepChiefExchange, readChiefExchange } from './chief-exchange'
import type { WatchChiefOutcome, WatchChiefRequest } from './watch-link'

// What iOS leaves a phone woken in the background, less the time to start: a longer run answers in its
// notification, as it does today.
const CHIEF_WAIT_MS = 25_000

// As much of the answer as a wrist reads; the whole of it stays in General.
export const CHIEF_REPLY_MAX_CHARS = 1200

export function shortReply(text: string): string | null {
    const trimmed = text.trim()
    if (!trimmed) return null
    return trimmed.length > CHIEF_REPLY_MAX_CHARS ? `${trimmed.slice(0, CHIEF_REPLY_MAX_CHARS - 1).trimEnd()}…` : trimmed
}

// The text the Chief of Staff writes in its answer, read until the stream ends or the wait runs out.
export async function streamedReply(stream: ReadableStream<UIMessageChunk>, signal: AbortSignal): Promise<{ text: string; failed: boolean }> {
    const reader = stream.getReader()
    let text = ''
    try {
        while (!signal.aborted) {
            const { done, value } = await reader.read()
            if (done) break
            if (value.type === 'text-delta') text += value.delta
            if (value.type === 'error') return { text, failed: true }
        }
    } catch (error) {
        if (!signal.aborted) throw error
    } finally {
        bestEffort(reader.cancel(), 'mobile.watch.chief-stream-cancel')
    }
    return { text, failed: false }
}

// A message dictated on the watch, sent to the Chief of Staff's General as the phone sends one, its answer
// sent back once written. Past the wait, the watch keeps « Thinking… » and the answer comes in its notification,
// and so it does when the stream drops once the message left: the run goes on (RER-1648).
export async function askChiefFromWatch(request: WatchChiefRequest, callerOf: () => Promise<Caller | null> = () => backgroundCaller(request.workspaceId)): Promise<WatchChiefOutcome> {
    const t = translatorFor('mobileHome')
    const said = request.text.trim()
    const outcome = (status: WatchChiefOutcome['status'], reply: string | null, receipt = ''): WatchChiefOutcome => ({ kind: 'chief', id: request.id, status, said, ...(reply ? { reply } : {}), receipt })
    const caller = await callerOf().catch(error => {
        console.warn('[watch] no session to send from', error)
        return null
    })
    if (!caller || !said) return outcome('failed', null, t('watch.failed'))
    const { workspaceId } = caller
    const before = readChiefExchange(workspaceId)
    keepChiefExchange(workspaceId, { said, reply: null })
    const failedOutcome = () => {
        keepChiefExchange(workspaceId, before)
        return outcome('failed', null, t('watch.failed'))
    }
    const abort = new AbortController()
    const timer = setTimeout(() => abort.abort(), CHIEF_WAIT_MS)
    try {
        let stream: ReadableStream<UIMessageChunk>
        try {
            const general = await fetchForemanConversation(caller)
            const transport = createChatTransport({
                endpoints: foremanEndpoints(() => false, { general: true }),
                sessionRef: { current: general?.sessionId ?? null },
                runRef: { current: null },
                callerRef: { current: caller },
                onSessionRef: { current: () => {} },
                resumeOntoRef: { current: null },
                reconnectFailedRef: { current: false },
                streamDroppedRef: { current: false },
            })
            stream = await transport.sendMessages({ chatId: 'watch', trigger: 'submit-message', messageId: undefined, messages: [{ id: request.id, role: 'user', parts: [{ type: 'text', text: said }] }], abortSignal: abort.signal })
        } catch (error) {
            console.warn('[watch] the message to the Chief of Staff was not sent', error)
            return failedOutcome()
        }
        const read = await streamedReply(stream, abort.signal).catch(error => {
            console.warn('[watch] the answer stopped coming', error)
            return null
        })
        if (read?.failed) return failedOutcome()
        const reply = !read || abort.signal.aborted ? null : shortReply(read.text)
        keepChiefExchange(workspaceId, { said, reply })
        return outcome(reply ? 'answered' : 'thinking', reply)
    } finally {
        clearTimeout(timer)
    }
}
