// @vitest-environment happy-dom
import type { ReactNode } from 'react'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import type { AgentViewTab } from '@/lib/board/agent-sheet-views'
import type { IsoAgent } from '@/lib/board/types'

import { SimpleDetailsPane } from './SimpleDetailsPane'

vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }))
vi.mock('@/hooks/useConnectorServices', () => ({ useConnectorServices: () => ({ needsConfig: false }) }))
vi.mock('@/hooks/useWorkspaceAccess', () => ({ useWorkspaceAccess: () => ({ access: 'live', needsMachineReason: undefined }) }))
vi.mock('@/components/agent/AgentLockedOverlay', () => ({ AgentLockedOverlay: () => null }))
vi.mock('@/components/agent/sheet/AgentCard', () => ({ AgentCard: () => <p>card</p> }))
vi.mock('@/components/agent/sheet/AgentView', () => ({ AgentView: ({ tab }: { tab: AgentViewTab }) => <button type="button">{tab}</button> }))
vi.mock('@/components/workspace-view/DetailsColumn', () => ({ DetailsColumn: ({ children }: { children: ReactNode }) => children }))

const agent = { id: 'scout', name: 'Scout' } as IsoAgent
const ignore = () => {}

let container: HTMLDivElement
let root: Root

beforeEach(() => {
    container = document.body.appendChild(document.createElement('div'))
    root = createRoot(container)
})
afterEach(() => {
    act(() => root.unmount())
    container.remove()
})

const show = (screen: AgentViewTab | null) =>
    act(async () => root.render(<SimpleDetailsPane agent={agent} open slideIn={false} screen={screen} onScreenChange={ignore} onClose={ignore} onOpenSession={ignore} onShare={ignore} onDelete={ignore} />))

it('keeps the screen, and the focus in its tabs, from one tab to the other', async () => {
    await show('services')
    const tabs = container.querySelector('button')!
    tabs.focus()
    await show('mcp')
    expect(container.querySelector('button')).toBe(tabs)
    expect(tabs.textContent).toBe('mcp')
    expect(document.activeElement).toBe(tabs)
})
