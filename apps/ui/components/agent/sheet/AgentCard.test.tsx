// @vitest-environment happy-dom
import { act, createElement, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { IsoAgent } from '@/lib/board/types'

// The card scrolls, so a block of it that may shrink is crushed instead of making it scroll: the routines
// at the foot of the Chief of Staff's card were down to a strip, or to nothing on a short window (RER-2005).

vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }))
vi.mock('@/components/agent/agent-tabs', () => ({ useAgentTabAllowed: () => () => true }))
vi.mock('@/components/agent/sheet/AgentComputerThumbnail', () => ({ AgentComputerThumbnail: () => null }))
vi.mock('@/components/agent/email/CoworkerEmail', () => ({ CoworkerEmail: () => null }))
vi.mock('@/components/workspace/workspace-features', () => ({ useWorkspaceFeatures: () => ({ computer: true, createCoworkers: true, shareLinks: true }) }))
vi.mock('@/components/agent/sheet/BuddyCustomizer', () => ({ BuddyCustomizer: () => null }))
vi.mock('@/components/agent/sheet/CoworkerNotificationBell', () => ({ CoworkerNotificationBell: () => null }))
vi.mock('@/hooks/useAgentBuddyMood', () => ({ useAgentBuddyMood: () => 'idle' }))
vi.mock('@/hooks/useAgentCapabilityPreset', () => ({ useAgentCapabilityPreset: () => null }))
vi.mock('@/hooks/useBoxAccess', () => ({ useCanOnAgent: () => true }))
vi.mock('@/hooks/useBoxManageReason', () => ({ useAgentPermissionReason: () => null }))
vi.mock('@/stores/board.store', () => ({ useBoardStore: (select: (state: unknown) => unknown) => select({ renameAgent: vi.fn(), spaces: [] }) }))

const { AgentCard } = await import('./AgentCard')

const agent: IsoAgent = { id: 'a1', kind: 'coworker', name: 'Ada', handle: null, description: null, templateId: null, status: 'idle', position: { col: 0, row: 0 }, workspaceId: 1, spaceId: 's1', disabledAt: null, disabledReason: null }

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

function blocksOf(presentation: 'floating' | 'docked', foot?: ReactNode): Element[] {
    act(() =>
        root.render(
            <AgentCard agent={agent} presentation={presentation} onOpen={vi.fn()} onClose={vi.fn()} onDelete={vi.fn()} onOpenComputer={vi.fn()} working={false} servicesNeedConfig={false} needsMachineReason={null}>
                {foot}
            </AgentCard>
        )
    )
    const scroller = container.querySelector('.overflow-y-auto')
    if (!scroller) throw new Error('the card does not scroll')
    return [...scroller.children]
}

describe.each(['floating', 'docked'] as const)('AgentCard, %s', presentation => {
    it('lets no block shrink, not even a list made to fill the room left', () => {
        const blocks = blocksOf(presentation, createElement('div', { 'data-foot': true, className: 'min-h-0 flex-1' }))
        expect(blocks.at(-1)?.matches('[data-foot], :has([data-foot])')).toBe(true)
        expect(blocks.filter(block => !block.classList.contains('shrink-0')).map(block => block.className)).toEqual([])
    })

    it('ends on its buttons when nothing is put at its foot', () => {
        expect(blocksOf(presentation).at(-1)?.textContent).toContain('delete')
    })

    it('keeps its close button in place while it scrolls', () => {
        blocksOf(presentation)
        const close = container.querySelector('button[aria-label="close"]')
        expect(close).not.toBeNull()
        expect(!close?.closest('.overflow-y-auto') || close.closest('.sticky')).toBeTruthy()
    })
})

describe('AgentCard, floating', () => {
    it('puts the colour of the card behind its buttons once something scrolls under them', () => {
        const [bar] = blocksOf('floating')
        const scroller = container.querySelector('.overflow-y-auto')
        const scrollTo = (top: number) =>
            act(() => {
                if (scroller) scroller.scrollTop = top
                scroller?.dispatchEvent(new Event('scroll'))
            })
        expect(bar.querySelector('.bg-background')).toBeNull()
        scrollTo(40)
        expect(bar.querySelector('.bg-background button[aria-label="close"]')).not.toBeNull()
        scrollTo(0)
        expect(bar.querySelector('.bg-background')).toBeNull()
    })
})
