// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ModelRoute } from '@rerun/contracts'
import { TooltipProvider } from '@/components/ui/tooltip'
import type { RoutesGroupProps } from './RoutesGroup'

// RoutesGroup sits in the AI providers panel's module, which reads the session and the workspace's connections.
vi.mock('@/supabase/session/SessionProvider', () => ({ useIsWorkspaceAdmin: () => true, useSession: () => ({ workspace: null }) }))
vi.mock('@/supabase/client', () => ({ createClient: () => ({}) }))
vi.mock('@/hooks/useWorkspaceConnections', () => ({ useWorkspaceConnections: vi.fn() }))
vi.mock('@/app/api/_actions/workspace-connection.actions', () => ({ enableSmartRoutingForAllAction: vi.fn() }))

const { RoutesGroup } = await import('./RoutesGroup')

const ROUTE: ModelRoute = { id: 'r1', name: 'Code', description: 'asks for code', examples: [], pick: null, effort: null, template: null }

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

const render = (props: Partial<RoutesGroupProps>) =>
    act(() =>
        root.render(
            <TooltipProvider>
                <RoutesGroup
                    enabled
                    onEnabledChange={() => {}}
                    routes={[]}
                    connections={[]}
                    current={{ connectionId: 'rerun', model: 'rerun-max' }}
                    credit={{ usedMicros: 0, budgetMicros: 10, resetAt: null, percent: 0 }}
                    onChange={() => {}}
                    {...props}
                />
            </TooltipProvider>
        )
    )

const button = (label: string) => [...document.body.querySelectorAll<HTMLButtonElement>('button')].find(found => found.textContent === label)

describe('RoutesGroup, Smart routing for every coworker', () => {
    it('offers it only while Smart routing is switched on', () => {
        render({ enabled: false, routes: [ROUTE], onUseForAll: async () => {} })
        expect(button('Use for all coworkers')).toBeUndefined()
    })

    it('greys it until the workspace has a route to pick', () => {
        render({ routes: [], onUseForAll: async () => {} })
        expect(button('Use for all coworkers')?.disabled).toBe(true)
    })

    it('asks before putting every coworker on it', async () => {
        const onUseForAll = vi.fn(async () => {})
        render({ routes: [ROUTE], onUseForAll })
        act(() => button('Use for all coworkers')!.click())
        expect(onUseForAll).not.toHaveBeenCalled()
        expect(document.body.textContent).toContain('Smart routing for every coworker?')
        await act(async () => button('Use for all')!.click())
        expect(onUseForAll).toHaveBeenCalledTimes(1)
    })
})
