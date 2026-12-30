// @vitest-environment happy-dom
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

type Options = { enabled: boolean; filter: { column: string; in: readonly string[] }; onInsert: (row: object) => void; onUpdate: (row: object) => void; onDelete: (row: { id?: string }) => void; onResync: () => void }
const subscription = vi.hoisted(() => ({ options: null as Options | null }))
vi.mock('@/supabase/useRealtimeSubscription', () => ({
    useRealtimeSubscription: (_table: string, options: Options) => {
        subscription.options = options
    },
}))
vi.mock('@/supabase/client', () => ({ createClient: () => ({}) }))

import type { IsoAgent } from '@/lib/board/types'
import { useBoardStore } from '@/stores/board.store'
import { useCoworkerPreviewsStore } from '@/stores/coworker-previews.store'
import { useWorkspaceConversationsStore } from '@/stores/workspace-conversations.store'

import { useSessionsRealtime } from './useSessionsRealtime'

const BOARD = useBoardStore.getState()
const PREVIEWS = useCoworkerPreviewsStore.getState()
const CONVERSATIONS = useWorkspaceConversationsStore.getState()

const agent = (id: string): IsoAgent => ({ id, name: id, handle: null, description: null, templateId: null, status: 'idle', position: { col: 0, row: 0 }, workspaceId: 7, spaceId: 's1', disabledAt: null, disabledReason: null })

let root: Root | null = null

async function mount() {
    function Probe() {
        useSessionsRealtime(true)
        return null
    }
    root = createRoot(document.createElement('div'))
    await act(async () => root!.render(createElement(Probe)))
}

beforeEach(() => {
    subscription.options = null
    useBoardStore.setState(BOARD, true)
    useCoworkerPreviewsStore.setState(PREVIEWS, true)
    useWorkspaceConversationsStore.setState(CONVERSATIONS, true)
})

afterEach(() => {
    act(() => root?.unmount())
    root = null
})

describe('useSessionsRealtime', () => {
    it('names the coworkers of the board and the ones the previews read, the Chief of Staff among them', async () => {
        useBoardStore.setState({ agents: [agent('scout'), agent('writer')] })
        useCoworkerPreviewsStore.setState({ workspaceId: 7, agentIds: ['chief', 'scout'], loaded: true })
        await mount()
        expect(subscription.options?.enabled).toBe(true)
        expect([...(subscription.options?.filter.in ?? [])].sort()).toEqual(['chief', 'scout', 'writer'])
    })

    it('waits for the previews, so the channel is not opened twice at load', async () => {
        useBoardStore.setState({ agents: [agent('scout')] })
        await mount()
        expect(subscription.options?.enabled).toBe(false)
        act(() => useCoworkerPreviewsStore.setState({ workspaceId: 7, agentIds: ['chief', 'scout'], loaded: true }))
        expect(subscription.options?.enabled).toBe(true)
    })

    it('stays off in a workspace without a coworker: an empty list would hear every session', async () => {
        useCoworkerPreviewsStore.setState({ workspaceId: 7, agentIds: [], loaded: true })
        await mount()
        expect(subscription.options?.enabled).toBe(false)
    })

    it('names a coworker created after the previews were read', async () => {
        useBoardStore.setState({ agents: [agent('scout')] })
        useCoworkerPreviewsStore.setState({ workspaceId: 7, agentIds: ['scout'], loaded: true })
        await mount()
        act(() => useBoardStore.setState({ agents: [agent('scout'), agent('fresh')] }))
        expect([...(subscription.options?.filter.in ?? [])].sort()).toEqual(['fresh', 'scout'])
    })

    it('keeps the list of conversations in step: a row written, one deleted, a channel back', async () => {
        const applySession = vi.fn()
        const forget = vi.fn()
        const reload = vi.fn(async () => {})
        useWorkspaceConversationsStore.setState({ applySession, forget, reload })
        useCoworkerPreviewsStore.setState({ reload: async () => {} })
        useBoardStore.setState({ reconcileSessions: async () => {} })
        await mount()
        const row = { id: 'thread', agent_id: 'scout', title: 'Quote', status: 'idle', updated_at: '2026-11-19T08:00:00.000Z' }
        act(() => subscription.options!.onInsert(row))
        act(() => subscription.options!.onUpdate({ ...row, status: 'working' }))
        expect(applySession.mock.calls).toEqual([[row], [{ ...row, status: 'working' }]])
        act(() => subscription.options!.onDelete({ id: 'thread' }))
        act(() => subscription.options!.onDelete({}))
        expect(forget.mock.calls).toEqual([['thread']])
        act(() => subscription.options!.onResync())
        expect(reload).toHaveBeenCalledTimes(1)
    })
})
