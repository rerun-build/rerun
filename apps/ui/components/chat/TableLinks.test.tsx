// @vitest-environment happy-dom
import type { TableRef } from '@rerun/contracts'
import { act, createElement, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'

const board = vi.hoisted(() => ({ agents: [] as { id: string; spaceId?: string }[], openAgentData: vi.fn() }))
const settings = vi.hoisted(() => ({ openKnowledgeBase: vi.fn() }))
vi.mock('@/stores/board.store', () => ({ useBoardStore: (select: (state: typeof board) => unknown) => select(board) }))
vi.mock('@/stores/workspace-settings.store', () => ({ useWorkspaceSettingsStore: (select: (state: typeof settings) => unknown) => select(settings) }))

const { OpenTableContext, ProseTableLink, StepTableLink, TouchedTablesContext, CHAT_TABLE_TAG, remarkTableLinks } = await import('./TableLinks')

const LEADS: TableRef = { table: 'leads', scope: 'agent', action: 'created' }
const DEALS: TableRef = { table: 'deals', scope: 'shared', action: 'updated' }

let container: HTMLDivElement | null = null
let root: Root | null = null

afterEach(() => {
    act(() => root?.unmount())
    container?.remove()
    root = container = null
    board.agents = []
    vi.clearAllMocks()
})

function show(node: ReactNode, { tables = [LEADS, DEALS], onOpenTable }: { tables?: TableRef[]; onOpenTable?: (target: unknown) => void } = {}) {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
    act(() => root!.render(createElement(OpenTableContext.Provider, { value: onOpenTable }, createElement(TouchedTablesContext.Provider, { value: tables }, node))))
    return (title: string) => container!.querySelector<HTMLButtonElement>(`button[title="${title}"]`)
}

describe('remarkTableLinks', () => {
    type Node = { type: string; value?: string; data?: { hName?: string; hProperties?: Record<string, unknown> }; children?: Node[] }
    const tree = (): Node => ({
        type: 'root',
        children: [
            { type: 'paragraph', children: [{ type: 'inlineCode', value: 'Leads' }, { type: 'inlineCode', value: 'unknown' }] },
            { type: 'link', children: [{ type: 'inlineCode', value: 'leads' }] },
        ],
    })

    it('turns a table the turn touched, written in code style, into a link, and leaves the rest as code', () => {
        const markdown = tree()
        remarkTableLinks({ tables: [LEADS] })(markdown)
        const [named, unknown] = markdown.children![0].children!
        expect(named.data?.hName).toBe(CHAT_TABLE_TAG)
        expect(named.data?.hProperties).toEqual({ table: 'leads' })
        expect(unknown.data).toBeUndefined()
    })

    it('leaves a name that already sits in a link', () => {
        const markdown = tree()
        remarkTableLinks({ tables: [LEADS] })(markdown)
        expect(markdown.children![1].children![0].data).toBeUndefined()
    })
})

describe('StepTableLink', () => {
    it('opens a coworker table on its Data screen, and a shared one in the Box database', () => {
        board.agents = [{ id: 'agent-1', spaceId: 'space-1' }]
        const button = show(createElement(StepTableLink, { refs: [LEADS, DEALS], agentId: 'agent-1' }))
        act(() => button('Open the Leads table')!.click())
        expect(board.openAgentData).toHaveBeenCalledWith('agent-1', 'leads', undefined)
        act(() => button('Open the Deals table')!.click())
        expect(settings.openKnowledgeBase).toHaveBeenCalledWith('database', 'deals', undefined)
    })

    it('is disabled where no board listens, a read-only transcript', () => {
        const button = show(createElement(StepTableLink, { refs: [LEADS], agentId: 'agent-1' }))
        expect(button('Open the Leads table')!.disabled).toBe(true)
    })

    it('opens through the conversation when it has its own way, the Chief of Staff', () => {
        const onOpenTable = vi.fn()
        const button = show(createElement(StepTableLink, { refs: [LEADS], agentId: 'foreman' }), { onOpenTable })
        act(() => button('Open the Leads table')!.click())
        expect(onOpenTable).toHaveBeenCalledWith(LEADS)
        expect(board.openAgentData).not.toHaveBeenCalled()
    })
})

describe('ProseTableLink', () => {
    it('links a table named in the reply', () => {
        board.agents = [{ id: 'agent-1', spaceId: 'space-1' }]
        const button = show(createElement(ProseTableLink, { table: 'leads', agentId: 'agent-1' }, 'leads'))
        expect(button('Open the Leads table')?.textContent).toBe('Leads')
    })

    it('stays code where it cannot open', () => {
        show(createElement(ProseTableLink, { table: 'leads', agentId: 'agent-1' }, 'leads'))
        expect(container!.querySelector('button')).toBeNull()
        expect(container!.querySelector('code')?.textContent).toBe('leads')
    })
})
