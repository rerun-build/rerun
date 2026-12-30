// @vitest-environment happy-dom
import { act, createElement as h, useRef, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { useQueuedMessage } from '@/hooks/useQueuedMessage'

import { useCoworkerQueue } from './useCoworkerQueue'

vi.mock('sonner', () => ({ toast: { error: vi.fn() } }))

const KEY = 'composer-queued-tab-1'

type Options = Parameters<typeof useCoworkerQueue>[0]

let root: Root
let strip: ReturnType<typeof useCoworkerQueue>
let composer: { restore: ReturnType<typeof vi.fn<(text: string) => boolean>> }
let send: ReturnType<typeof vi.fn<Options['send']>>

// `failedRun`: the run ended on an error in this tab, which the chat holds until it is cleared.
function Chat({ failedRun, onRender }: { failedRun: boolean; onRender: (seen: typeof strip) => void }) {
    const queue = useQueuedMessage('tab-1')
    const [hasError, setHasError] = useState(failedRun)
    const composerRef = useRef(composer) as unknown as Options['composerRef']
    onRender(useCoworkerQueue({ active: true, sessionId: 'session-1', queue, status: hasError ? 'error' : 'ready', busy: false, stopping: false, uploading: false, hasError, attachRunId: null, activeRunIdRef: useRef(null), snapshotRun: { sessionId: 'session-1', runId: null }, composerRef, conversationRef: useRef(null), send, stopRun: async () => true, clearFailure: () => setHasError(false), askNotificationPermission: () => {} }))
    return null
}

const open = ({ failedRun = false } = {}) => act(async () => root.render(h(Chat, { failedRun, onRender: seen => (strip = seen) })))
const texts = () => strip.items.map(item => item.text)

beforeEach(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    localStorage.setItem(KEY, JSON.stringify([{ id: 'q1', text: 'Later', createdAt: 0, behindRunId: 'run-gone' }]))
    composer = { restore: vi.fn((_text: string) => true) }
    send = vi.fn<Options['send']>(() => true)
    root = createRoot(document.createElement('div'))
})

afterEach(() => {
    act(() => root.unmount())
    localStorage.clear()
})

describe('useCoworkerQueue on a queue whose run is over', () => {
    it('gives it back to the composer', async () => {
        await open()
        expect(composer.restore).toHaveBeenCalledWith('Later')
        expect(texts()).toEqual([])
    })

    it('leaves it in line while another tab rewrites one of its messages', async () => {
        localStorage.setItem(`${KEY}:editing`, JSON.stringify({ tab: 'other-tab', id: 'q1', at: Date.now() }))
        await open()
        expect(composer.restore).not.toHaveBeenCalled()
        expect(texts()).toEqual(['Later'])
        expect(send).not.toHaveBeenCalled()
    })

    it('sends the first message once it is rewritten, even kept by a draft or a failed run', async () => {
        composer.restore.mockReturnValue(false)
        await open({ failedRun: true })
        await act(async () => strip.onEdit('q1'))
        expect(send).not.toHaveBeenCalled()
        await act(async () => strip.onSaveEdit('q1', 'Sooner'))
        expect(send).toHaveBeenCalledTimes(1)
        expect(send).toHaveBeenCalledWith({ text: 'Sooner' }, { body: { queued: true } })
    })
})
