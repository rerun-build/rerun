// @vitest-environment happy-dom
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import type { SessionHistoryEntry } from '@rerun/contracts'

vi.mock('next-intl', async () => {
    const { createTranslator } = await import('use-intl')
    const { loadMessages } = await import('@rerun/i18n/messages')
    const messages = await loadMessages('en')
    return { useLocale: () => 'en', useTranslations: (namespace: string) => createTranslator({ locale: 'en', messages, namespace: namespace as never }) }
})
const listAgentSessionsAction = vi.hoisted(() => vi.fn())
vi.mock('@/app/api/_actions/session.actions', () => ({ listAgentSessionsAction, listAgentThreadPlacesAction: vi.fn(async () => null), listArchivedAgentSessionsAction: vi.fn(async () => ({ entries: [], total: 0 })), listFinishedThreadsAction: vi.fn(async () => []), conversationsDeletableAction: vi.fn(async () => true) }))
vi.mock('@/app/api/_actions/thread-folders.actions', () => ({ listThreadFoldersAction: vi.fn(async () => ({ folders: [{ id: 'f1', name: 'Clients', parentId: null, count: 0, conversationIds: [] }], available: true })) }))
vi.mock('@/hooks/useUnseenGroups', () => ({ useCountedUnseenSessionIds: () => new Set() }))
vi.mock('@/hooks/useAttentionSessions', () => ({ useAttentionSessions: () => [] }))
vi.mock('@/stores/unseen-runs.store', () => ({ useUnseenRunsStore: (select: (state: unknown) => unknown) => select({ runs: [], markSeen: vi.fn() }) }))
vi.mock('@/stores/board.store', () => ({ useBoardStore: (select: (state: unknown) => unknown) => select({ sessions: [] }) }))
vi.mock('@/components/dialogs/ConfirmDialog', () => ({ ConfirmDialog: () => null }))
// NumberFlow draws through a custom element happy-dom cannot run.
vi.mock('@number-flow/react', () => ({ default: ({ value }: { value: number }) => String(value) }))

const { AgentChatsList } = await import('./AgentChatsList')
// Loaded ahead: the first read would otherwise wait for it past the render.
await import('@/app/api/reads/reads')
// happy-dom cancels the Web Animations motion starts, and vitest reports each cancel as an error.
const { MotionGlobalConfig } = await import('motion')
MotionGlobalConfig.skipAnimations = true

const quarterly: SessionHistoryEntry = {
    id: 't1',
    agentId: 'a',
    engineSessionId: 'engine-t1',
    title: 'Quarterly review',
    status: 'idle',
    updatedAt: '2026-12-29T12:00:00Z',
    source: 'dashboard',
    originAgentId: null,
    originAgentName: null,
    automationName: null,
    outcome: null,
    kind: 'thread',
    createdAt: '2026-12-29T12:00:00Z',
    firstMessage: null,
    archivedAt: null,
}

let container: HTMLDivElement
let root: Root

beforeEach(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
})

afterEach(() => {
    act(() => root.unmount())
    container.remove()
    vi.unstubAllGlobals()
})

// RER-1906: the row is a field meanwhile, and still knows the title it showed.
it('scrambles a title renamed from the list into the new one, its row never dragged meanwhile', async () => {
    listAgentSessionsAction.mockResolvedValue({ entries: [quarterly], before: null })
    const onRename = vi.fn(async () => true)
    await act(async () => root.render(createElement(AgentChatsList, { agentId: 'a', agentName: 'Closer', activeSessionId: null, initialFilter: 'all', onSelect: vi.fn(), onRename, onThreadGone: vi.fn(), onCreateNew: vi.fn(), onClose: vi.fn() })))
    const letters = () => [...container.querySelectorAll('button span.truncate.text-sm > [aria-hidden]')].map(node => node.textContent)
    expect(container.textContent).toContain('Folders')
    expect(letters()).toEqual([])

    await act(async () => {
        container.querySelector('button[aria-label="More for Quarterly review"]')!.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerType: 'mouse' }))
    })
    await act(async () => [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find(item => item.textContent?.includes('Rename'))!.click())
    const field = container.querySelector<HTMLInputElement>('input[aria-label="Conversation name"]')!
    expect(field.closest('[aria-disabled="true"]')).toBeNull()
    await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, 'Pipeline')
        field.dispatchEvent(new Event('input', { bubbles: true }))
    })
    vi.stubGlobal('requestAnimationFrame', () => 0)
    await act(async () => {
        field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    })

    expect(onRename).toHaveBeenCalledWith('t1', 'Pipeline')
    expect(letters()).toEqual(['Quarterly review'])
    expect(container.querySelector('button span.truncate.text-sm > .sr-only')?.textContent).toBe('Pipeline')
})
