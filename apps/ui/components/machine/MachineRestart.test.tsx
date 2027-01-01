// @vitest-environment happy-dom
import { MotionGlobalConfig } from 'motion/react'
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { cancelMachineRestartAction, restartMachineAction } from '@/app/api/_actions/machine-restart.actions'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { useBoardStore } from '@/stores/board.store'
import { useMachineHealthStore } from '@/stores/machine-health.store'

const viewer = vi.hoisted(() => ({ manages: true, away: null as string | null }))
const toast = vi.hoisted(() => Object.assign(vi.fn(), { error: vi.fn() }))
vi.mock('next-intl', () => ({ useTranslations: () => (key: string, values?: { count?: number }) => (values?.count === undefined ? key : `${key}:${values.count}`) }))
vi.mock('sonner', () => ({ toast }))
vi.mock('@/hooks/useErrorText', () => ({ useErrorText: () => () => 'refused' }))
vi.mock('@/hooks/useCan', () => ({ useCan: () => viewer.manages }))
vi.mock('@/components/machine/useMachineTransition', () => ({ useMachineAway: () => viewer.away }))
vi.mock('@/app/api/_actions/machine-restart.actions', () => ({ cancelMachineRestartAction: vi.fn(), restartMachineAction: vi.fn() }))
vi.mock('@/components/machine/MachineUpdate', () => ({ MachineNote: ({ title, description, action }: Record<string, never>) => createElement('div', null, title, description, action) }))
vi.mock('@rerun/ui/inbox', () => ({ CoworkerFace: ({ agentId }: { agentId: string }) => createElement('i', { 'data-face': agentId }) }))

MotionGlobalConfig.skipAnimations = true

const { RestartItem, RestartNote, useMachineRestart } = await import('./MachineRestart')
const { MachineRestartConfirm } = await import('./MachineRestartConfirm')

function Detail() {
    const { canRestart, waiting } = useMachineRestart()
    return createElement(
        DropdownMenu,
        { open: true },
        createElement(DropdownMenuTrigger, null, 'menu'),
        createElement(DropdownMenuContent, null, canRestart && !waiting && createElement(RestartItem), waiting && createElement(RestartNote)),
    )
}

let container: HTMLDivElement
let root: Root
const render = () => act(async () => root.render(createElement('div', null, createElement(Detail), createElement(MachineRestartConfirm))))
const button = (text: string) => [...document.querySelectorAll<HTMLElement>('button, [role=menuitem]')].find(each => each.textContent === text || each.getAttribute('aria-label') === text)
const click = (text: string) => act(async () => button(text)!.click())
const faces = () => [...document.querySelectorAll('[data-face]')].map(face => face.getAttribute('data-face'))
const machine = () => useMachineHealthStore.getState()
const working = (...ids: string[]) => useBoardStore.setState({ agents: ids.map(id => ({ id })) as never, sessions: [], agentEngineBusyMap: Object.fromEntries(ids.map(id => [id, true])) })

beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    vi.clearAllMocks()
    Object.assign(viewer, { manages: true, away: null })
    working()
    useMachineHealthStore.setState({ confirmingRestart: false, restartWaiting: false, foremanWorking: false, transition: null })
    container = document.body.appendChild(document.createElement('div'))
    root = createRoot(container)
})

afterEach(() => {
    act(() => root.unmount())
    container.remove()
})

describe('the restart of the machine', () => {
    it('asks first, then shows the machine restarting without waiting for the next read', async () => {
        vi.mocked(restartMachineAction).mockResolvedValue({ ok: true, state: 'starting' })
        await render()
        await click('actionLong')
        expect(document.body.textContent).toContain('idle')
        expect(restartMachineAction).not.toHaveBeenCalled()
        await click('action')
        expect(restartMachineAction).toHaveBeenCalledWith('idle')
        expect(machine()).toMatchObject({ confirmingRestart: false, restartWaiting: false, transition: { kind: 'restarting' } })
        expect(toast).not.toHaveBeenCalled()
    })

    it('says who is at work, the Chief of Staff included, and waits for them', async () => {
        vi.mocked(restartMachineAction).mockResolvedValue({ ok: true, state: 'waiting' })
        working('a1', 'a2')
        useMachineHealthStore.setState({ foremanWorking: true, confirmingRestart: true })
        await render()
        expect(faces()).toEqual(['foreman', 'a1', 'a2'])
        expect(document.body.textContent).toContain('stops:3')
        await click('whenIdle')
        expect(restartMachineAction).toHaveBeenCalledWith('idle')
        expect(machine()).toMatchObject({ confirmingRestart: false, restartWaiting: true, transition: null })
        expect(document.body.textContent).toContain('waiting.title')
        expect(button('actionLong')).toBeUndefined()
        expect(toast).not.toHaveBeenCalled()
    })

    it('cuts the work in progress when asked to', async () => {
        vi.mocked(restartMachineAction).mockResolvedValue({ ok: true, state: 'starting' })
        working('a1')
        useMachineHealthStore.setState({ confirmingRestart: true })
        await render()
        await click('now')
        expect(restartMachineAction).toHaveBeenCalledWith('now')
    })

    it('offers only to cut the work short once the restart waits for it', async () => {
        vi.mocked(restartMachineAction).mockResolvedValue({ ok: true, state: 'starting' })
        working('a1')
        useMachineHealthStore.setState({ restartWaiting: true, confirmingRestart: true })
        await render()
        const dialog = document.querySelector('[role=alertdialog]')!
        expect([...dialog.querySelectorAll('button')].map(each => each.textContent)).toEqual(['cancel', 'now'])
        await act(async () => [...dialog.querySelectorAll('button')].at(-1)!.click())
        expect(restartMachineAction).toHaveBeenCalledWith('now')
    })

    it('says a restart waits for work the board did not show, and starts it on the next ask', async () => {
        vi.mocked(restartMachineAction).mockResolvedValueOnce({ ok: true, state: 'waiting' }).mockResolvedValueOnce({ ok: true, state: 'starting' })
        useMachineHealthStore.setState({ confirmingRestart: true })
        await render()
        await click('action')
        expect(toast).toHaveBeenCalledWith('waiting.title', { description: 'waiting.description:0' })
        await click('now')
        await click('action')
        expect(restartMachineAction).toHaveBeenLastCalledWith('now')
    })

    it('cancels the wait, and keeps it when the hub refuses', async () => {
        vi.mocked(cancelMachineRestartAction).mockResolvedValueOnce({ ok: false, error: 'x', code: 'restartMachineFailed' }).mockResolvedValueOnce({ ok: true })
        useMachineHealthStore.setState({ restartWaiting: true })
        await render()
        await click('cancel')
        expect(toast.error).toHaveBeenCalledWith('refused')
        expect(machine().restartWaiting).toBe(true)
        await click('cancel')
        expect(machine().restartWaiting).toBe(false)
        expect(button('actionLong')).toBeDefined()
    })

    it('says why it could not restart, and leaves the machine as it is', async () => {
        vi.mocked(restartMachineAction).mockRejectedValue(new Error('network'))
        useMachineHealthStore.setState({ confirmingRestart: true })
        await render()
        await click('action')
        expect(toast.error).toHaveBeenCalledWith('refused')
        expect(machine()).toMatchObject({ confirmingRestart: false, transition: null, restartWaiting: false })
    })

    it('offers nothing to who does not manage the machine, nor while it is away', async () => {
        viewer.manages = false
        useMachineHealthStore.setState({ restartWaiting: true })
        await render()
        expect(button('actionLong')).toBeUndefined()
        expect(document.body.textContent).not.toContain('waiting.title')
        Object.assign(viewer, { manages: true, away: 'updating' })
        await render()
        expect(button('actionLong')).toBeUndefined()
    })
})
