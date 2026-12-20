// @vitest-environment happy-dom
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { InboxItem } from '@/hooks/useInboxItems'
import type { InboxRowPeeks } from '@/hooks/useInboxRowPeeks'
import type { PendingRequestPeek } from '@/lib/chat/pending-request-peek'

const actions = vi.hoisted(() => ({
    peek: vi.fn(async (targets: { agentId: string; sessionId: string }[]): Promise<Record<string, PendingRequestPeek | null>> => Object.fromEntries(targets.map(target => [target.sessionId, null]))),
    names: vi.fn(async (slugs: string[]) => slugs.map(slug => ({ slug, name: slug.toUpperCase() }))),
}))
vi.mock('@/app/api/_actions/session.actions', () => ({ peekPendingRequestsAction: actions.peek }))
vi.mock('@/app/api/_actions/services.actions', () => ({ getCatalogServicesBySlugsAction: actions.names }))

const { useInboxRowPeeks } = await import('./useInboxRowPeeks')

const item = (id: string, status: string, updatedAt = '2026-12-22T10:00:00Z'): InboxItem => ({ id, agentId: 'scout', agentName: 'Scout', engineSessionId: `engine-${id}`, status, title: id, message: null, updatedAt, reason: 'mine' }) as InboxItem

const connectPeek = (slug: string): PendingRequestPeek => ({ pending: { kind: 'service', toolCallId: `call-${slug}`, input: { services: [{ slug }] } }, ask: '', before: null, proposal: null }) as PendingRequestPeek

let container: HTMLDivElement
let root: Root
let current: InboxRowPeeks
const keep = (read: InboxRowPeeks) => {
    current = read
}

function Probe({ items, enabled, onRead }: { items: InboxItem[]; enabled: boolean; onRead: (read: InboxRowPeeks) => void }) {
    onRead(useInboxRowPeeks(items, enabled))
    return null
}

async function render(items: InboxItem[], enabled = true) {
    await act(async () => root.render(createElement(Probe, { items, enabled, onRead: keep })))
}

beforeEach(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    container = document.createElement('div')
    root = createRoot(container)
})

afterEach(() => {
    act(() => root.unmount())
    vi.clearAllMocks()
})

describe('the requests of the rows of Needs you', () => {
    it('reads every row that takes a decision in one call, and none until the list is open', async () => {
        const items = [item('a', 'awaiting_question'), item('b', 'awaiting_approval'), item('c', 'awaiting_connector'), item('d', 'error')]
        await render(items, false)
        expect(actions.peek).not.toHaveBeenCalled()

        await render(items)
        expect(actions.peek).toHaveBeenCalledOnce()
        expect(actions.peek.mock.calls[0][0].map(target => target.sessionId)).toEqual(['a', 'b', 'c'])
        expect(current.peekOf(items[0]).state).toBe('unreadable')
    })

    it('reads again only the row whose conversation asked again', async () => {
        await render([item('a', 'awaiting_question'), item('b', 'awaiting_approval')])
        await render([item('a', 'awaiting_question'), item('b', 'awaiting_approval', '2026-12-22T10:05:00Z')])
        expect(actions.peek).toHaveBeenCalledTimes(2)
        expect(actions.peek.mock.calls[1][0].map(target => target.sessionId)).toEqual(['b'])
    })

    it('names the apps to connect in one more call', async () => {
        actions.peek.mockImplementationOnce(async () => ({ a: connectPeek('pennylane'), b: connectPeek('qonto') }))
        await render([item('a', 'awaiting_connector'), item('b', 'awaiting_connector')])
        expect(actions.names).toHaveBeenCalledOnce()
        expect(actions.names).toHaveBeenCalledWith(['pennylane', 'qonto'])
        expect(current.appNameOf('qonto')).toBe('QONTO')
    })
})
