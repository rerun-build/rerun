// @vitest-environment happy-dom
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { DEFAULT_ROLE_PERMISSIONS, type PermissionKey } from '@rerun/contracts'

const session = vi.hoisted(() => ({ role: 'member' as 'admin' | 'member' | null, permissions: null as ReadonlySet<string> | null }))

vi.mock('@/supabase/session/SessionProvider', () => ({ useSession: () => ({ user: { id: 'u1' }, role: session.role, boxScope: 'assigned', permissions: session.permissions }) }))

// u1 is named `manage` on the Box b1, which holds the coworker c1.
const board = { agents: [{ id: 'c1', spaceId: 'b1' }], spaces: [{ id: 'b1', visibility: 'restricted' }], spaceGrants: [{ space_id: 'b1', user_id: 'u1', access: 'manage' }] }
vi.mock('@/stores/board.store', () => ({ useBoardStore: (select: (state: typeof board) => unknown) => select(board) }))

const { useAgentAccess, useCanInSpace, useCanOnAgent } = await import('./useBoxAccess')

let root: Root
let seen: ReturnType<typeof useAgentAccess>

function Probe({ agentId, onRender }: { agentId: string; onRender: (access: ReturnType<typeof useAgentAccess>) => void }) {
    onRender(useAgentAccess(agentId))
    return null
}

async function accessOn(agentId: string, role: typeof session.role) {
    session.role = role
    session.permissions = null
    await act(async () => root.render(createElement(Probe, { agentId, key: `${agentId}:${role}`, onRender: access => (seen = access) })))
    return seen
}

beforeEach(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    root = createRoot(document.createElement('div'))
})

afterEach(() => {
    act(() => root.unmount())
})

describe('useAgentAccess', () => {
    // The Chief of Staff sits in no Box, so no Box's rule can answer for it.
    it('lets every member reach the Chief of Staff and a workspace admin change what it keeps', async () => {
        expect(await accessOn('foreman', 'member')).toBe('use')
        expect(await accessOn('foreman', 'admin')).toBe('manage')
    })

    it('gives nothing while the session is still loading', async () => {
        expect(await accessOn('foreman', null)).toBe('none')
    })

    it('still answers none for a coworker the board does not hold', async () => {
        expect(await accessOn('unknown', 'admin')).toBe('none')
    })
})

describe('useCanOnAgent and useCanInSpace', () => {
    type GestureMap = Record<string, boolean>
    let gestures: GestureMap

    function Gestures({ onRender }: { onRender: (gestures: GestureMap) => void }) {
        onRender({ edit: useCanOnAgent('coworkers.edit', 'c1'), remove: useCanOnAgent('coworkers.delete', 'c1'), create: useCanInSpace('coworkers.create', 'b1'), arrange: useCanInSpace('boxes.delete', 'b1') })
        return null
    }

    async function gesturesOf(permissions: readonly PermissionKey[]) {
        session.role = 'member'
        session.permissions = new Set(permissions)
        await act(async () => root.render(createElement(Gestures, { key: permissions.join(), onRender: rendered => (gestures = rendered) })))
        return gestures
    }

    it('closes every gesture to a Viewer named manage on the Box', async () => {
        expect(await gesturesOf(DEFAULT_ROLE_PERMISSIONS.viewer)).toEqual({ edit: false, remove: false, create: false, arrange: false })
    })

    it('leaves a Member every gesture of a Box it manages', async () => {
        expect(await gesturesOf(DEFAULT_ROLE_PERMISSIONS.member)).toEqual({ edit: true, remove: true, create: true, arrange: true })
    })
})
