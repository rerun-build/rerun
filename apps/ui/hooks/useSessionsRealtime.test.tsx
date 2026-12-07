// @vitest-environment happy-dom
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

type Options = { enabled: boolean; filter: { column: string; in: readonly string[] } }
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

import { useSessionsRealtime } from './useSessionsRealtime'

const BOARD = useBoardStore.getState()
const PREVIEWS = useCoworkerPreviewsStore.getState()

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
})
