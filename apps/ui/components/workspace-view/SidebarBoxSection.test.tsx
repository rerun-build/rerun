// @vitest-environment happy-dom
import { MotionGlobalConfig } from 'motion/react'
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { IsoAgent, SpacePublic } from '@/lib/board/types'

vi.mock('@/stores/board.store', () => ({ useBoardStore: (select: (state: { spaces: never[] }) => unknown) => select({ spaces: [] }) }))
vi.mock('@/hooks/useBoxAccess', () => ({ useCan: () => true, useCanInSpace: () => true }))
vi.mock('@/hooks/useBoxManageReason', () => ({ useSpacePermissionReason: () => null }))
vi.mock('@/components/workspace/workspace-features', () => ({ useWorkspaceFeature: () => true }))

const { SidebarBoxSection } = await import('@/components/workspace-view/SidebarBoxSection')

MotionGlobalConfig.skipAnimations = true

const box = { id: 'b1', name: 'Sales' } as SpacePublic
const agent = (id: string, patch: Partial<IsoAgent> = {}) => ({ id, name: id, status: 'idle', disabledAt: null, spaceId: 'b1', ...patch }) as IsoAgent
const MEMBERS = [agent('a1', { status: 'waiting_human' }), agent('a2', { status: 'waiting_human' }), agent('a3', { status: 'waiting_human', disabledAt: '2026-11-01T00:00:00Z' }), agent('a4')]

let container: HTMLDivElement
let root: Root
const onToggle = vi.fn()

async function render(collapsed: boolean, members = MEMBERS) {
    await act(async () => root.render(createElement(SidebarBoxSection, { box, members, collapsed, onToggle, onDialog: vi.fn(), renderTile: (member: IsoAgent) => member.name })))
}

const header = () => container.querySelector<HTMLButtonElement>('button[aria-expanded]')!

beforeEach(() => {
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
    onToggle.mockReset()
})

afterEach(async () => {
    await act(async () => root.unmount())
    container.remove()
})

describe('SidebarBoxSection', () => {
    it('names the Box with its count, its coworkers under it', async () => {
        await render(false)
        expect(header().textContent).toBe('Sales4')
        expect(header().getAttribute('aria-expanded')).toBe('true')
        expect(container.querySelectorAll('li')).toHaveLength(4)
    })

    it('folded, hides its coworkers and says how many wait, a paused one left out', async () => {
        await render(true)
        expect(container.querySelectorAll('li')).toHaveLength(0)
        expect(header().textContent).toContain('2 coworkers wait for you')
        expect(container.querySelector('.text-attention')?.textContent).toContain('2')
    })

    it('says nothing about waiting while open, nor folded when nobody waits', async () => {
        await render(false)
        expect(container.querySelector('.text-attention')).toBeNull()
        await render(true, [agent('a4')])
        expect(container.querySelector('.text-attention')).toBeNull()
    })

    it('folds on a click of its name', async () => {
        await render(false)
        await act(async () => header().click())
        expect(onToggle).toHaveBeenCalledOnce()
    })
})
