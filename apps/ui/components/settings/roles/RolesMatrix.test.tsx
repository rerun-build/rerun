// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { PERMISSION_GROUPS, type PermissionKey } from '@rerun/contracts'

import type { Role } from './permission-catalog'

const { LevelCell } = await import('./RolesMatrix')

const WORKSPACE = PERMISSION_GROUPS.find(group => group.id === 'workspace')!
const closedBilling = (key: PermissionKey) => (key === 'workspace.billing' ? 'Turned off by Nordlys' : undefined)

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
})

function clickWith(permissions: PermissionKey[]): PermissionKey[] {
    const onChange = vi.fn()
    const role: Role = { id: 'r1', kind: 'custom', name: 'Ops', permissions }
    act(() => root.render(<LevelCell group={WORKSPACE} role={role} closedReason={closedBilling} onChange={onChange} />))
    act(() => container.querySelector('button')!.click())
    return onChange.mock.calls[0][0]
}

describe('the level of a group the organization closed a permission of', () => {
    it('climbs to Manage without the closed permission, then goes back to none', () => {
        const manage = clickWith(['workspace.usage'])
        expect(manage).toEqual(expect.arrayContaining(['workspace.usage', 'workspace.audit', 'workspace.settings', 'workspace.machine', 'workspace.developers']))
        expect(manage).not.toContain('workspace.billing')
        expect(clickWith(manage)).toEqual([])
    })

    it('leaves a closed permission the role holds as it is', () => {
        expect(clickWith(['workspace.usage', 'workspace.billing'])).toContain('workspace.billing')
    })
})
