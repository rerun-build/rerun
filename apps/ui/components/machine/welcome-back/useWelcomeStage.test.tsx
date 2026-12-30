// @vitest-environment happy-dom
import type { WelcomeStage } from '@rerun/contracts'
import { act, createElement, useEffect } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { useBoardStore } from '@/stores/board.store'
import { useMachineHealthStore } from '@/stores/machine-health.store'
import { useWelcomeStage } from './useWelcomeStage'

const state = vi.hoisted(() => ({ access: { asleep: true, access: 'restoring' } }))

vi.mock('@/supabase/client', () => ({ createClient: () => ({}) }))
vi.mock('@/hooks/useWorkspaceAccess', () => ({ useWorkspaceAccess: () => state.access }))
vi.mock('@/components/machine/useRestoreStage', () => ({ useRestoreStage: () => 'agents' }))
vi.mock('@/supabase/session/SessionProvider', () => ({ useSession: () => ({ refreshWorkspace: async () => {} }) }))

let root: Root
let stage: WelcomeStage | null

function Reader() {
    const read = useWelcomeStage()
    useEffect(() => {
        stage = read
    })
    return null
}
const show = (access: typeof state.access) => {
    state.access = access
    act(() => root.render(createElement(Reader)))
}

describe('useWelcomeStage', () => {
    beforeEach(() => {
        vi.useFakeTimers()
        root = createRoot(document.createElement('div'))
    })
    afterEach(() => {
        act(() => root.unmount())
        vi.useRealTimers()
    })

    it('follows the wake, greets a moment, then leaves the app', () => {
        show({ asleep: true, access: 'restoring' })
        expect(stage).toBe('agents')
        show({ asleep: false, access: 'live' })
        expect(stage).toBe('ready')
        act(() => vi.advanceTimersByTime(3_000))
        expect(stage).toBeNull()
    })

    it('forgets what the health poll read while the machine was away', () => {
        show({ asleep: true, access: 'restoring' })
        useBoardStore.setState({ agents: [{ id: 'maya', status: 'offline' }] as never, agentOnlineMap: { maya: false } })
        useMachineHealthStore.setState({ transition: { kind: 'restoring', minutesLeft: null, progress: null } })
        show({ asleep: false, access: 'live' })
        expect(useBoardStore.getState().agentOnlineMap.maya).toBe(true)
        expect(useBoardStore.getState().agents[0].status).not.toBe('offline')
        expect(useMachineHealthStore.getState().transition).toBeNull()
    })

    it('says nothing on a workspace that did not sleep, nor on one whose plan ended in its sleep', () => {
        show({ asleep: false, access: 'live' })
        expect(stage).toBeNull()
        show({ asleep: true, access: 'restoring' })
        show({ asleep: false, access: 'paused' })
        expect(stage).toBeNull()
    })
})
