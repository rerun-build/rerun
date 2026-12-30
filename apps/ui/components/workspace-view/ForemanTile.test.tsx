// @vitest-environment happy-dom
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { Tables } from '@/app/api/database.types'
import { sessionRows } from '@/hooks/useSessionRows'
import { fetchLiveSessions } from '@/lib/board/live-sessions'

import { useForemanThreadsStatus } from './ForemanTile'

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
    await act(async () => sessionRows.delete({ id }))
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

it("reads its sessions again when one of its own moves, not a coworker's", async () => {
    await mount()
    await act(async () => sessionRows.update({ id: 's1', agent_id: 'scout' } as Tables<'sessions'>))
    expect(fetchLiveSessions).toHaveBeenCalledTimes(1)
    await act(async () => sessionRows.update({ id: 's2', agent_id: 'foreman-row' } as Tables<'sessions'>))
    expect(fetchLiveSessions).toHaveBeenCalledTimes(2)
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
