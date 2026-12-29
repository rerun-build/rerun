// @vitest-environment happy-dom
import type { MachineUpdate } from '@rerun/contracts'
import { act, createElement, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { updateMachineAction } from '@/app/api/_actions/machine-update.actions'
import { useMachineHealthStore } from '@/stores/machine-health.store'

const viewer = vi.hoisted(() => ({ canUpdate: true, away: null as string | null }))
const toast = vi.hoisted(() => ({ error: vi.fn() }))
vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }))
vi.mock('sonner', () => ({ toast }))
vi.mock('@/hooks/useErrorText', () => ({ useErrorText: () => () => 'refused' }))
vi.mock('@/hooks/useCan', () => ({ useCan: () => viewer.canUpdate }))
vi.mock('@/components/machine/useMachineTransition', () => ({ useMachineAway: () => viewer.away }))
vi.mock('@/supabase/session/SessionProvider', () => ({ useSession: () => ({ workspace: { id: 7 } }) }))
vi.mock('@/app/api/_actions/machine-update.actions', () => ({ updateMachineAction: vi.fn() }))
vi.mock('@/components/ui/shader-band', () => ({ BRAND_BAND_COLORS: [], ShaderBand: () => null }))
vi.mock('@rerun/ui/motion', () => ({ Appear: ({ show, children }: { show: boolean; children: ReactNode }) => (show ? children : null) }))
vi.mock('@rerun/ui/steps', () => ({ StepTransition: ({ children }: { children: ReactNode }) => children }))

const { MachineUpdateCard } = await import('./MachineUpdate')
const { MachineUpdateConfirm } = await import('./MachineUpdateConfirm')

const told = (update: MachineUpdate | null) => useMachineHealthStore.setState({ update, confirmingUpdate: false })
const AVAILABLE: MachineUpdate = { state: 'available', version: 'v2' }

let container: HTMLDivElement
let root: Root
const render = () => act(async () => root.render(createElement('div', null, createElement(MachineUpdateCard), createElement(MachineUpdateConfirm))))
const button = (text: string) => [...document.querySelectorAll('button')].find(each => each.textContent === text || each.getAttribute('aria-label') === text)
const click = (text: string) => act(async () => button(text)!.click())

beforeEach(() => {
    vi.clearAllMocks()
    localStorage.clear()
    viewer.canUpdate = true
    viewer.away = null
    container = document.body.appendChild(document.createElement('div'))
    root = createRoot(container)
})

afterEach(() => {
    act(() => root.unmount())
    container.remove()
})

describe('the update of the machine', () => {
    it('asks before it restarts the machine, then says the update is scheduled', async () => {
        vi.mocked(updateMachineAction).mockResolvedValue({ ok: true })
        told(AVAILABLE)
        await render()
        await click('action')
        expect(document.body.textContent).toContain('confirm.description')
        expect(updateMachineAction).not.toHaveBeenCalled()
        await click('confirm.action')
        expect(updateMachineAction).toHaveBeenCalledTimes(1)
        expect(container.textContent).toContain('waiting.title')
        expect(button('action')).toBeUndefined()
        expect(useMachineHealthStore.getState().confirmingUpdate).toBe(false)
    })

    it('keeps the button and says why when the update could not start', async () => {
        vi.mocked(updateMachineAction).mockResolvedValue({ ok: false, error: 'x', code: 'updateMachineFailed' })
        told({ state: 'failed', version: 'v2' })
        await render()
        await click('action')
        await click('confirm.action')
        expect(toast.error).toHaveBeenCalledWith('refused')
        expect(container.textContent).toContain('failed.title')
        expect(button('action')).toBeDefined()
    })

    it('stays closed for the version it was closed on, after a reload too, and comes back with the next one', async () => {
        told(AVAILABLE)
        await render()
        await click('dismiss')
        expect(container.textContent).toBe('')
        act(() => root.unmount())
        root = createRoot(container)
        await render()
        expect(container.textContent).toBe('')
        await act(async () => told({ state: 'available', version: 'v3' }))
        expect(container.textContent).toContain('available.title')
    })

    it('waits for the board to stop saying the machine is back', async () => {
        useMachineHealthStore.setState({ back: true })
        told({ state: 'failed', version: 'v2' })
        await render()
        expect(container.textContent).toBe('')
        await act(async () => useMachineHealthStore.setState({ back: false }))
        expect(container.textContent).toContain('failed.title')
    })

    it('says nothing to who cannot manage the machine, nor while the machine is away', async () => {
        viewer.canUpdate = false
        told(AVAILABLE)
        await render()
        expect(container.textContent).toBe('')
        viewer.canUpdate = true
        viewer.away = 'updating'
        await render()
        expect(container.textContent).toBe('')
    })
})
