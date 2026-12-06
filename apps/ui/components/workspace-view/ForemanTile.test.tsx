// @vitest-environment happy-dom
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { fetchLiveSessions } from '@/lib/board/live-sessions'
import { useRealtimeSubscription } from '@/supabase/useRealtimeSubscription'

import { useForemanThreadsStatus } from './ForemanTile'

vi.mock('@/supabase/useRealtimeSubscription', () => ({ useRealtimeSubscription: vi.fn() }))
vi.mock('@/supabase/client', () => ({ createClient: () => ({}) }))
vi.mock('@/lib/board/live-sessions', () => ({ fetchLiveSessions: vi.fn() }))

let root: Root | null = null

async function mount() {
    function Probe() {
        useForemanThreadsStatus('foreman-row')
        return null
    }
    root = createRoot(document.createElement('div'))
    await act(async () => root!.render(createElement(Probe)))
}

async function deleted(id: string) {
    const options = vi.mocked(useRealtimeSubscription).mock.calls.at(-1)?.[1] as { onDelete?: (row: { id: string }) => void }
    await act(async () => options.onDelete?.({ id }))
}

beforeEach(() => {
    vi.mocked(fetchLiveSessions)
        .mockReset()
        .mockResolvedValue([{ id: 'live-thread', agentId: 'foreman-row', originAgentId: null, status: 'working' }])
})
afterEach(() => {
    act(() => root?.unmount())
    root = null
})

// RER-796: every DELETE of `sessions`, in every workspace, reaches every tab with only the row's id.
describe("a deleted session and the Chief of Staff's tile", () => {
    it('does not read its sessions again for one it does not hold', async () => {
        await mount()
        expect(fetchLiveSessions).toHaveBeenCalledTimes(1)
        await deleted('a-session-of-another-workspace')
        expect(fetchLiveSessions).toHaveBeenCalledTimes(1)
    })

    it('reads its sessions again when a live one goes', async () => {
        await mount()
        await deleted('live-thread')
        expect(fetchLiveSessions).toHaveBeenCalledTimes(2)
    })
})
