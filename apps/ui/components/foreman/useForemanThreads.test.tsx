// @vitest-environment happy-dom
import type { Conversation } from '@rerun/contracts'
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { listForemanConversationsAction } from '@/app/api/_actions/foreman-conversation.actions'
import { useRealtimeSubscription } from '@/supabase/useRealtimeSubscription'

import { useForemanThreads } from './useForemanThreads'

vi.mock('@/supabase/useRealtimeSubscription', () => ({ useRealtimeSubscription: vi.fn() }))
vi.mock('@/supabase/session/SessionProvider', () => ({ useSession: () => ({ user: { id: 'ada' } }) }))
vi.mock('@/app/api/_actions/foreman-conversation.actions', () => ({ listForemanConversationsAction: vi.fn() }))

function conversation(id: string, extra: Partial<Conversation> = {}): Conversation {
    return { id, agentId: 'foreman', engineSessionId: `engine-${id}`, title: id, status: 'idle', source: 'web', updatedAt: '2026-12-06T09:00:00Z', originAgentName: null, kind: 'thread', ...extra } as Conversation
}

const SHOWN = [conversation('general', { kind: 'general' }), conversation('thread-open'), conversation('thread-archived', { archivedAt: '2026-12-05T09:00:00Z' })]

let root: Root | null = null

async function mount() {
    function Probe() {
        useForemanThreads(true)
        return null
    }
    root = createRoot(document.createElement('div'))
    await act(async () => root!.render(createElement(Probe)))
}

function deleted(id: string) {
    const options = vi.mocked(useRealtimeSubscription).mock.calls.at(-1)?.[1] as { onDelete?: (row: { id: string }) => void }
    act(() => options.onDelete?.({ id }))
    act(() => vi.advanceTimersByTime(600))
}

beforeEach(() => {
    vi.useFakeTimers()
    vi.mocked(listForemanConversationsAction).mockReset().mockResolvedValue(SHOWN)
})
afterEach(() => {
    act(() => root?.unmount())
    root = null
    vi.useRealTimers()
})

// RER-796: Realtime sends every DELETE of `sessions`, in every workspace, to every tab, with only the
// row's id. A tab reads its list again only for a conversation it shows.
describe("a deleted session and the Chief of Staff's list", () => {
    it('does not read the list again for a conversation it does not show', async () => {
        await mount()
        expect(listForemanConversationsAction).toHaveBeenCalledTimes(1)
        deleted('a-session-of-another-workspace')
        expect(listForemanConversationsAction).toHaveBeenCalledTimes(1)
    })

    it('reads the list again when one of its threads goes', async () => {
        await mount()
        deleted('thread-open')
        expect(listForemanConversationsAction).toHaveBeenCalledTimes(2)
    })

    it('reads the list again when one of its archived threads goes', async () => {
        await mount()
        deleted('thread-archived')
        expect(listForemanConversationsAction).toHaveBeenCalledTimes(2)
    })
})
