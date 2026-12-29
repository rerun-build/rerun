// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ModelRoute } from '@rerun/contracts'
import { TooltipProvider } from '@/components/ui/tooltip'
import type { BoxRoutesScopeProps } from './RoutesScopeGroup'

// The section's kit reads the session and the workspace's connections.
vi.mock('@/supabase/session/SessionProvider', () => ({ useSession: () => ({ workspace: null, role: 'admin' }) }))
vi.mock('@/supabase/client', () => ({ createClient: () => ({}) }))
vi.mock('@/hooks/useWorkspaceConnections', () => ({ useWorkspaceConnections: vi.fn() }))
vi.mock('@/app/api/_actions/workspace-connection.actions', () => ({ enableSmartRoutingForAllAction: vi.fn() }))

const { RoutesScopeGroup } = await import('./RoutesScopeGroup')
const { BoxRoutesEditor } = await import('./BoxRoutesEditor')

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

const render = (props: Partial<BoxRoutesScopeProps>) =>
    act(() =>
        root.render(
            <TooltipProvider>
                <RoutesScopeGroup
                    enabled
                    onEnabledChange={() => {}}
                    routes={[]}
                    connections={[]}
                    current={{ connectionId: 'rerun', model: 'rerun-max' }}
                    credit={{ usedMicros: 0, budgetMicros: 10, resetAt: null, percent: 0 }}
                    onChange={() => {}}
                    boxes={[]}
                    onBoxChange={() => {}}
                    {...props}
                />
            </TooltipProvider>
        )
    )

const button = (label: string) => [...document.body.querySelectorAll<HTMLButtonElement>('button')].find(found => found.textContent === label)

describe('RoutesScopeGroup, Smart routing for every coworker', () => {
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

describe('RoutesScopeGroup, the routes of a Box', () => {
    const MARKETING = { id: 'marketing', name: 'Marketing', routes: null }

    it('offers no Box while Smart routing is switched off or the workspace has none', () => {
        render({ enabled: false, boxes: [MARKETING] })
        expect(document.body.querySelector('[aria-label="Routes for"]')).toBeNull()
        render({ enabled: true, boxes: [] })
        expect(document.body.querySelector('[aria-label="Routes for"]')).toBeNull()
        render({ enabled: true, boxes: [MARKETING] })
        expect(document.body.querySelector('[aria-label="Routes for"]')).not.toBeNull()
    })
})

describe('BoxRoutesEditor, back to the workspace routes', () => {
    const renderEditor = (own: ModelRoute[] | null, workspaceRoutes: ModelRoute[], onChange: (next: ModelRoute[] | null) => void) =>
        act(() =>
            root.render(
                <TooltipProvider>
                    <BoxRoutesEditor control="customize" own={own} workspaceRoutes={workspaceRoutes} onChange={onChange} connections={[]} current={{ connectionId: 'rerun', model: 'rerun-max' }} credit={{ usedMicros: 0, budgetMicros: 10, resetAt: null, percent: 0 }} />
                </TooltipProvider>
            )
        )

    it('asks before deleting a list the Box changed', async () => {
        const onChange = vi.fn()
        renderEditor([ROUTE], [], onChange)
        act(() => button('Use the workspace routes')!.click())
        expect(onChange).not.toHaveBeenCalled()
        expect(document.body.textContent).toContain("Delete this Box's routes?")
        const confirm = [...document.body.querySelectorAll<HTMLButtonElement>('[role="alertdialog"] button')].find(found => found.textContent === 'Use the workspace routes')
        await act(async () => confirm!.click())
        expect(onChange).toHaveBeenCalledWith(null)
    })

    it('goes back at once when the Box still holds the workspace routes', () => {
        const onChange = vi.fn()
        renderEditor([ROUTE], [ROUTE], onChange)
        act(() => button('Use the workspace routes')!.click())
        expect(onChange).toHaveBeenCalledWith(null)
    })
})
