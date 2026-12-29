// @vitest-environment happy-dom
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ setSessionReplay: vi.fn(), loadSessionReplaysAction: vi.fn() }))
vi.mock('@rerun/analytics/client', () => ({ setSessionReplay: mocks.setSessionReplay, startAnalytics: vi.fn(), startSessionReplay: vi.fn(), stopAnalytics: vi.fn() }))
vi.mock('@/app/api/_actions/workspace.actions', () => ({ loadSessionReplaysAction: mocks.loadSessionReplaysAction }))

const { useSessionReplay } = await import('./useSessionReplay')

type Workspace = { id: number; organization_id: string | null; session_replays?: boolean } | null

let root: Root

function Probe({ workspace }: { workspace: Parameters<typeof useSessionReplay>[0] }) {
    useSessionReplay(workspace)
    return null
}

async function render(workspace: Workspace) {
    await act(async () => root.render(createElement(Probe, { workspace: workspace && { session_replays: true, ...workspace } })))
}

function drawn(workspaceId: number | null, on = true) {
    const html = document.documentElement
    html.removeAttribute('data-replay-workspace')
    html.removeAttribute('data-no-replay')
    if (workspaceId !== null) html.setAttribute('data-replay-workspace', String(workspaceId))
    if (!on) html.setAttribute('data-no-replay', '')
}

const lastReplay = () => mocks.setSessionReplay.mock.calls.at(-1)?.[0]

beforeEach(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    mocks.setSessionReplay.mockReset()
    mocks.loadSessionReplaysAction.mockReset()
    root = createRoot(document.createElement('div'))
})

afterEach(() => {
    act(() => root.unmount())
    drawn(null)
})

describe('the recorder of the tab', () => {
    it('records a workspace no organization runs without asking', async () => {
        drawn(3, false)
        await render({ id: 7, organization_id: null })
        expect(lastReplay()).toBe(true)
        expect(mocks.loadSessionReplaysAction).not.toHaveBeenCalled()
    })

    it('takes the answer the page was drawn with for that same workspace', async () => {
        drawn(7, false)
        await render({ id: 7, organization_id: 'org' })
        expect(lastReplay()).toBe(false)
        expect(mocks.loadSessionReplaysAction).not.toHaveBeenCalled()
    })

    it('holds the recorder and asks for a tab in another workspace', async () => {
        drawn(3)
        mocks.loadSessionReplaysAction.mockResolvedValue({ ok: true, workspaceId: 7, on: false })
        await render({ id: 7, organization_id: 'org' })
        expect(mocks.setSessionReplay.mock.calls.map(([on]) => on)).toEqual([false, false])

        mocks.loadSessionReplaysAction.mockResolvedValue({ ok: true, workspaceId: 8, on: true })
        await render({ id: 8, organization_id: 'org' })
        expect(lastReplay()).toBe(true)
    })

    it('keeps the screen unrecorded when the answer does not come', async () => {
        drawn(3)
        mocks.loadSessionReplaysAction.mockRejectedValue(new Error('offline'))
        await render({ id: 7, organization_id: 'org' })
        expect(mocks.setSessionReplay).not.toHaveBeenCalledWith(true)
    })

    it('stops at once when the admins of a workspace turn it off, and starts again when they turn it on', async () => {
        drawn(7)
        await render({ id: 7, organization_id: null })
        expect(lastReplay()).toBe(true)
        await render({ id: 7, organization_id: null, session_replays: false })
        expect(lastReplay()).toBe(false)
        await render({ id: 7, organization_id: null })
        expect(lastReplay()).toBe(true)
        expect(mocks.loadSessionReplaysAction).not.toHaveBeenCalled()
    })

    it('stops in a workspace of an organization its admins turned off, without asking', async () => {
        drawn(3)
        await render({ id: 7, organization_id: 'org', session_replays: false })
        expect(mocks.setSessionReplay.mock.calls.map(([on]) => on)).toEqual([false])
        expect(mocks.loadSessionReplaysAction).not.toHaveBeenCalled()
    })

    it('holds the recorder of a page drawn signed out until the workspace is known', async () => {
        drawn(null)
        await render(null)
        expect(lastReplay()).toBe(false)
    })

    it('leaves the recorder alone while a page drawn for a recorded workspace loads', async () => {
        drawn(7)
        await render(null)
        expect(mocks.setSessionReplay).not.toHaveBeenCalled()
    })
})
