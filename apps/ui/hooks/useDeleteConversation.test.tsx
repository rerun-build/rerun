// @vitest-environment happy-dom
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { WorkspaceConversationRow } from '@/lib/chat/workspace-conversations'

const actions = vi.hoisted(() => ({ deleteConversationAction: vi.fn(), conversationsDeletableAction: vi.fn(async () => true), setConversationPinAction: vi.fn() }))
const notify = vi.hoisted(() => ({ toast: Object.assign(vi.fn(), { error: vi.fn() }) }))
vi.mock('@/app/api/_actions/session.actions', () => actions)
vi.mock('sonner', () => notify)
vi.mock('@/supabase/client', () => ({ createClient: () => ({}) }))
vi.mock('next-intl', async () => {
    const { createTranslator } = await import('use-intl')
    const { loadMessages } = await import('@rerun/i18n/messages')
    const messages = await loadMessages('en')
    return { useLocale: () => 'en', useTranslations: (namespace: string) => createTranslator({ locale: 'en', messages, namespace: namespace as never }) }
})

const { useDeleteConversation } = await import('./useDeleteConversation')
const { useConversationGone } = await import('@/lib/chat/conversation-gone')
const { useWorkspaceConversationsStore } = await import('@/stores/workspace-conversations.store')

const QUOTE = { id: 'quote', agent_id: 'scout', title: 'Quote', archived_at: null, updated_at: '2026-12-31T08:00:00.000Z' } as WorkspaceConversationRow

const gone = vi.fn()
const held = () => [...useWorkspaceConversationsStore.getState().rows!.keys()]
const leaving = () => [...useWorkspaceConversationsStore.getState().leaving]
const dialog = () => document.querySelector('[role="alertdialog"]')
const press = (label: string) => act(async () => [...dialog()!.querySelectorAll('button')].find(button => button.textContent === label)!.click())

let deletion: ReturnType<typeof useDeleteConversation>
const expose = (hook: typeof deletion) => {
    deletion = hook
}
let root: Root

function Harness() {
    const hook = useDeleteConversation()
    expose(hook)
    useConversationGone(gone)
    return hook.dialog
}

const mount = async () => {
    root = createRoot(document.body.appendChild(document.createElement('div')))
    await act(async () => root.render(createElement(Harness)))
}

beforeEach(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    vi.clearAllMocks()
    useWorkspaceConversationsStore.setState({ scope: { workspaceId: 7, userId: 'ada', routines: false, coworkerIds: ['scout'], foreman: null }, rows: new Map([['quote', QUOTE]]), leaving: new Set() })
})

afterEach(() => {
    act(() => root.unmount())
    document.body.replaceChildren()
})

describe('deleting a conversation', () => {
    it('asks first, and Cancel changes nothing', async () => {
        await mount()
        act(() => deletion.ask('quote'))
        expect(dialog()!.textContent).toContain('Delete this conversation?')
        await press('Cancel')
        expect(actions.deleteConversationAction).not.toHaveBeenCalled()
        expect(held()).toEqual(['quote'])
        expect(gone).not.toHaveBeenCalled()
    })

    it('leaves the list at once, and closes its tab once the hub took it', async () => {
        let answer!: (result: { ok: true }) => void
        actions.deleteConversationAction.mockReturnValueOnce(new Promise(resolve => (answer = resolve)))
        await mount()
        act(() => deletion.ask('quote'))
        await press('Delete')
        expect(actions.deleteConversationAction).toHaveBeenCalledExactlyOnceWith('quote')
        expect(leaving()).toEqual(['quote'])
        expect(gone).not.toHaveBeenCalled()
        await act(async () => answer({ ok: true }))
        expect(held()).toEqual([])
        expect(leaving()).toEqual([])
        expect(gone).toHaveBeenCalledExactlyOnceWith('quote')
        expect(notify.toast).toHaveBeenCalledExactlyOnceWith('Conversation deleted')
    })

    it('keeps the row and the tab, and says why, when the hub refuses or never answers', async () => {
        actions.deleteConversationAction.mockResolvedValueOnce({ ok: false, error: 'no', code: 'conversationNotArchivable' }).mockRejectedValueOnce(new Error('offline'))
        await mount()
        for (let attempt = 0; attempt < 2; attempt++) {
            act(() => deletion.ask('quote'))
            await press('Delete')
        }
        expect(held()).toEqual(['quote'])
        expect(leaving()).toEqual([])
        expect(gone).not.toHaveBeenCalled()
        expect(notify.toast).not.toHaveBeenCalled()
        expect(notify.toast.error).toHaveBeenCalledTimes(2)
        expect(notify.toast.error).toHaveBeenCalledWith("General can't be archived or deleted.")
    })

    it('says why it is off on a machine that cannot delete, and stays on when that could not be read', async () => {
        actions.conversationsDeletableAction.mockResolvedValueOnce(false)
        await mount()
        expect(deletion.lockedReason).toContain('Update the machine')
        act(() => root.unmount())
        actions.conversationsDeletableAction.mockRejectedValueOnce(new Error('offline'))
        await mount()
        expect(deletion.lockedReason).toBeUndefined()
    })

    it('comes back on its own once the machine is updated', async () => {
        vi.useFakeTimers()
        try {
            actions.conversationsDeletableAction.mockResolvedValueOnce(false)
            await mount()
            await act(async () => void (await vi.advanceTimersByTimeAsync(0)))
            expect(deletion.lockedReason).toContain('Update the machine')
            await act(async () => void (await vi.advanceTimersByTimeAsync(60_000)))
            expect(deletion.lockedReason).toBeUndefined()
            await act(async () => void (await vi.advanceTimersByTimeAsync(300_000)))
            expect(actions.conversationsDeletableAction).toHaveBeenCalledTimes(2)
        } finally {
            vi.useRealTimers()
        }
    })
})
