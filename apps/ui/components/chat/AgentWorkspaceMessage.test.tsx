// @vitest-environment happy-dom
import type { TableRef } from '@rerun/contracts'
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'

type Seen = { remarkPlugins: unknown[]; components: Record<string, unknown>; allowedTags: Record<string, string[]> }
const seen = vi.hoisted(() => ({ remarkPlugins: [], components: {}, allowedTags: {} }) as Seen)
vi.mock('@/components/ai-elements/message', () => ({
    MessageResponse: ({ children, ...props }: Seen & { children: string }) => {
        Object.assign(seen, props)
        return children
    },
}))
vi.mock('@/stores/board.store', () => ({ useBoardStore: (select: (state: object) => unknown) => select({ agents: [], openAgentFile: vi.fn(), openAgentData: vi.fn() }) }))
vi.mock('@/stores/workspace-settings.store', () => ({ useWorkspaceSettingsStore: (select: (state: object) => unknown) => select({ openKnowledgeBase: vi.fn() }) }))

const { AgentWorkspaceMessage } = await import('./AgentWorkspaceMessage')
const { CHAT_TABLE_TAG, TouchedTablesContext, remarkTableLinks } = await import('./TableLinks')

const COS_TASKS: TableRef = { table: 'cos_tasks', scope: 'agent', action: 'created' }

let container: HTMLDivElement | null = null
let root: Root | null = null

afterEach(() => {
    act(() => root?.unmount())
    container?.remove()
    root = container = null
})

function show(agentId: string | undefined, tables: TableRef[]) {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
    act(() => root!.render(createElement(TouchedTablesContext.Provider, { value: tables }, createElement(AgentWorkspaceMessage, { agentId }, 'Created `cos_tasks`.'))))
    const links = seen.remarkPlugins.some(plugin => Array.isArray(plugin) && plugin[0] === remarkTableLinks)
    const renders = CHAT_TABLE_TAG in seen.components && CHAT_TABLE_TAG in seen.allowedTags
    return links && renders
}

describe('AgentWorkspaceMessage', () => {
    it("links the tables of the turn in a reply without an agent id, the Chief of Staff's", () => {
        expect(show(undefined, [COS_TASKS])).toBe(true)
    })

    it('links them in a coworker reply too, and leaves a turn that touched no table alone', () => {
        expect(show('agent-1', [COS_TASKS])).toBe(true)
        expect(show('agent-1', [])).toBe(false)
    })
})
