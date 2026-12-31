// @vitest-environment happy-dom
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { WorkspaceConversationRow } from '@/lib/chat/workspace-conversations'

const actions = vi.hoisted(() => ({ archiveConversationAction: vi.fn(), restoreConversationAction: vi.fn(), setConversationPinAction: vi.fn() }))
const notify = vi.hoisted(() => ({ toast: Object.assign(vi.fn(() => 'toast-1'), { error: vi.fn(), dismiss: vi.fn() }) }))
vi.mock('@/app/api/_actions/session.actions', () => actions)
vi.mock('sonner', () => notify)
vi.mock('@/supabase/client', () => ({ createClient: () => ({}) }))
vi.mock('next-intl', () => ({ useTranslations: () => Object.assign((key: string) => key, { has: () => true }) }))

const { useArchiveConversation } = await import('./useArchiveConversation')
const { useConversationGone } = await import('@/lib/chat/conversation-gone')
const { useWorkspaceConversationsStore } = await import('@/stores/workspace-conversations.store')

const QUOTE = { id: 'quote', agent_id: 'scout', title: 'Quote', archived_at: null, updated_at: '2026-12-31T08:00:00.000Z' } as WorkspaceConversationRow

const gone = vi.fn()
const held = () => [...useWorkspaceConversationsStore.getState().rows!.keys()]
const undo = () => (notify.toast.mock.calls as unknown as [string, { action: { onClick: () => void } }][])[0][1].action.onClick()

let archive: (sessionId: string) => Promise<void>
const expose = (hook: typeof archive) => {
    archive = hook
}
let root: Root

function Harness() {
    expose(useArchiveConversation())
    useConversationGone(gone)
    return null
}

beforeEach(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    vi.clearAllMocks()
    useWorkspaceConversationsStore.setState({ scope: { workspaceId: 7, userId: 'ada', routines: false, coworkerIds: ['scout'], foreman: null }, rows: new Map([['quote', QUOTE]]), leaving: new Set() })
    root = createRoot(document.createElement('div'))
    act(() => root.render(createElement(Harness)))
})

afterEach(() => act(() => root.unmount()))

describe('archiving a conversation', () => {
    it('drops the row and closes its tab once the hub took it, then Undo brings it back', async () => {
        actions.archiveConversationAction.mockResolvedValueOnce({ ok: true })
        actions.restoreConversationAction.mockResolvedValueOnce({ ok: true })
        await act(() => archive('quote'))
        expect(held()).toEqual([])
        expect(gone).toHaveBeenCalledExactlyOnceWith('quote')
        await act(async () => undo())
        expect(actions.restoreConversationAction).toHaveBeenCalledWith('quote')
        expect(held()).toEqual(['quote'])
    })

    it('waits for the archive to be done before an Undo restores it', async () => {
        let answer!: (result: { ok: true }) => void
        actions.archiveConversationAction.mockReturnValueOnce(new Promise(resolve => (answer = resolve)))
        actions.restoreConversationAction.mockResolvedValueOnce({ ok: true })
        const archiving = archive('quote')
        await act(async () => undo())
        expect(actions.restoreConversationAction).not.toHaveBeenCalled()
        await act(async () => {
            answer({ ok: true })
            await archiving
        })
        expect(actions.restoreConversationAction).toHaveBeenCalledTimes(1)
        expect(held()).toEqual(['quote'])
    })

    it('keeps the row and the tab when the hub refuses or never answers', async () => {
        actions.archiveConversationAction.mockResolvedValueOnce({ ok: false, error: 'no', code: 'conversationNotArchivable' }).mockRejectedValueOnce(new Error('offline'))
        await act(() => archive('quote'))
        await act(() => archive('quote'))
        expect(held()).toEqual(['quote'])
        expect(useWorkspaceConversationsStore.getState().leaving.size).toBe(0)
        expect(gone).not.toHaveBeenCalled()
        expect(notify.toast.dismiss).toHaveBeenCalledWith('toast-1')
        expect(notify.toast.error).toHaveBeenCalledTimes(2)
    })

    it('puts it away again when the hub refuses to restore it', async () => {
        actions.archiveConversationAction.mockResolvedValueOnce({ ok: true })
        actions.restoreConversationAction.mockResolvedValueOnce({ ok: false, error: 'no', code: 'generic' })
        await act(() => archive('quote'))
        await act(async () => undo())
        expect(held()).toEqual([])
        expect(notify.toast.error).toHaveBeenCalledTimes(1)
    })
})
