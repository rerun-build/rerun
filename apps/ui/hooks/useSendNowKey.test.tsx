// @vitest-environment happy-dom
import { act, type KeyboardEvent } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { ComposerQueue } from '@/components/chat/ChatComposer'

import { useSendNowKey } from './useSendNowKey'

type KeyDown = ReturnType<typeof useSendNowKey>['onKeyDown']

let root: Root

const queueOf = (editingId: string | null): ComposerQueue => ({
    items: ['a', 'b'].map(id => ({ id, text: id, createdAt: 0, behindRunId: 'run-1' })),
    pending: false,
    enqueue: vi.fn(),
    onSendNow: vi.fn(),
    onRemove: vi.fn(),
    onMove: vi.fn(),
    onClear: vi.fn(),
    editingId,
})

function Probe({ queue, onRender }: { queue: ComposerQueue; onRender: (onKeyDown: KeyDown) => void }) {
    onRender(useSendNowKey({ busy: true, queue, sideMode: false }).onKeyDown)
    return null
}

const pressInEmptyBox = (queue: ComposerQueue) => {
    let onKeyDown: KeyDown | undefined
    act(() => root.render(<Probe queue={queue} onRender={given => (onKeyDown = given)} />))
    onKeyDown?.({ key: 'Enter', metaKey: true, ctrlKey: false, shiftKey: false, altKey: false, defaultPrevented: false, nativeEvent: { isComposing: false }, preventDefault: () => {} } as KeyboardEvent<HTMLTextAreaElement>, false)
}

beforeEach(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    root = createRoot(document.createElement('div'))
})

afterEach(() => act(() => root.unmount()))

describe('useSendNowKey from an empty box', () => {
    it('sends the first message in line', () => {
        const queue = queueOf(null)
        pressInEmptyBox(queue)
        expect(queue.onSendNow).toHaveBeenCalledWith('a')
    })

    it('sends nothing while that message is being rewritten', () => {
        const queue = queueOf('a')
        pressInEmptyBox(queue)
        expect(queue.onSendNow).not.toHaveBeenCalled()
    })
})
