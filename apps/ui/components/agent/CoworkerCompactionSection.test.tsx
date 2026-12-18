// @vitest-environment happy-dom
import { act, createElement, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { agentConfigSchema } from '@rerun/contracts'
import type { EngineAgentDetail } from '@/lib/engine/types'
import type { SuccessResult } from '@/lib/i18n/action-error'

const mocks = vi.hoisted(() => ({
    agentSupportsCompactionAction: vi.fn<(agentId: string) => Promise<boolean>>(),
    saveAgentCompactionAction: vi.fn<(agentId: string, compactionTriggerTokens: number | null) => Promise<SuccessResult>>(),
    toastError: vi.fn(),
}))

vi.mock('@/app/api/_actions/agent-compaction.actions', () => ({
    agentSupportsCompactionAction: mocks.agentSupportsCompactionAction,
    saveAgentCompactionAction: mocks.saveAgentCompactionAction,
}))
vi.mock('sonner', () => ({ toast: { error: mocks.toastError } }))
vi.mock('@/components/ui/tooltip', () => ({
    TooltipDisabledReason: ({ reason, children }: { reason?: string; children: ReactNode }) =>
        reason ? createElement('span', { 'data-slot': 'disabled-reason', 'data-reason': reason }, children) : children,
}))

const { CoworkerCompactionSection } = await import('./CoworkerCompactionSection')

function makeDetail(compactionTriggerTokens?: number | null): EngineAgentDetail {
    return {
        id: 'agent-1',
        soul: '',
        install: '',
        resolvedConnectionId: null,
        resolvedProvider: 'claude',
        resolvedModel: 'claude-sonnet-5-5',
        config: agentConfigSchema.parse({ name: 'Alex', provider: 'claude', compactionTriggerTokens }),
    }
}

function deferred<T>() {
    let resolve!: (value: T) => void
    let reject!: (reason?: unknown) => void
    const promise = new Promise<T>((res, rej) => {
        resolve = res
        reject = rej
    })
    return { promise, resolve, reject }
}

function setNativeInputValue(input: HTMLInputElement, value: string) {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
    setter?.call(input, value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
    input.dispatchEvent(new Event('change', { bubbles: true }))
}

let container: HTMLDivElement
let root: Root

beforeEach(() => {
    mocks.agentSupportsCompactionAction.mockReset().mockResolvedValue(true)
    mocks.saveAgentCompactionAction.mockReset().mockResolvedValue({ success: true })
    mocks.toastError.mockReset()
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
})

afterEach(async () => {
    vi.useRealTimers()
    await act(async () => root.unmount())
    container.remove()
})

describe('CoworkerCompactionSection', () => {
    it('stays hidden when the engine does not support compaction configuration', async () => {
        const support = deferred<boolean>()
        mocks.agentSupportsCompactionAction.mockReturnValue(support.promise)

        await act(async () => root.render(createElement(CoworkerCompactionSection, { agentId: 'a1', detail: makeDetail(null) })))
        expect(container.querySelector('section')).toBeNull()
        expect(container.querySelectorAll('[data-slot="skeleton"]').length).toBeGreaterThan(0)

        await act(async () => support.resolve(false))
        expect(container.innerHTML).toBe('')
        expect(mocks.saveAgentCompactionAction).not.toHaveBeenCalled()
    })

    it('hides cleanly when the capability check rejects', async () => {
        mocks.agentSupportsCompactionAction.mockRejectedValue(new Error('offline'))

        await act(async () => root.render(createElement(CoworkerCompactionSection, { agentId: 'a1', detail: makeDetail(undefined) })))
        expect(container.innerHTML).toBe('')
    })

    it('defaults to Auto when compactionTriggerTokens is missing or null and explains limits', async () => {
        await act(async () => root.render(createElement(CoworkerCompactionSection, { agentId: 'a1', detail: makeDetail(undefined) })))

        const autoRadio = container.querySelector<HTMLButtonElement>('[role="radio"][data-value="auto"]')
        const customRadio = container.querySelector<HTMLButtonElement>('[role="radio"][data-value="custom"]')
        expect(autoRadio?.getAttribute('aria-checked')).toBe('true')
        expect(customRadio?.getAttribute('aria-checked')).toBe('false')
        expect(container.querySelector('input[type="range"]')).toBeNull()
        expect(container.querySelector('input[type="number"]')).toBeNull()
        expect(container.textContent).toContain('350,000 tokens')
        expect(container.textContent).toContain('native 1M Claude Code')
        expect(container.textContent).toContain('Smaller context windows')
        expect(container.textContent).toContain('automatic limits and price safeguards')
    })

    it('switches to Custom, adjusts slider and numeric input on 10k steps, and resets to Auto', async () => {
        vi.useFakeTimers()
        await act(async () => root.render(createElement(CoworkerCompactionSection, { agentId: 'a1', detail: makeDetail(null) })))

        const customRadio = container.querySelector<HTMLButtonElement>('[role="radio"][data-value="custom"]')!
        await act(async () => customRadio.click())

        expect(mocks.saveAgentCompactionAction).toHaveBeenCalledWith('a1', 350_000)

        const slider = container.querySelector<HTMLInputElement>('input[type="range"]')!
        const numberInput = container.querySelector<HTMLInputElement>('input[type="number"]')!
        expect(slider.min).toBe('100000')
        expect(slider.max).toBe('750000')
        expect(slider.step).toBe('10000')
        expect(slider.value).toBe('350000')
        expect(slider.getAttribute('aria-valuetext')).toBe('350,000 tokens')
        expect(numberInput.min).toBe('100000')
        expect(numberInput.max).toBe('750000')
        expect(numberInput.step).toBe('10000')
        expect(numberInput.value).toBe('350000')
        expect(container.textContent).toContain('350,000 tokens')

        // Rapid slider moves collapse into one debounced save.
        await act(async () => {
            setNativeInputValue(slider, '420000')
            setNativeInputValue(slider, '500000')
        })
        expect(mocks.saveAgentCompactionAction).toHaveBeenCalledTimes(1)
        expect(numberInput.value).toBe('500000')
        expect(slider.getAttribute('aria-valuetext')).toBe('500,000 tokens')

        await act(async () => {
            vi.advanceTimersByTime(300)
        })
        expect(mocks.saveAgentCompactionAction).toHaveBeenCalledTimes(2)
        expect(mocks.saveAgentCompactionAction).toHaveBeenLastCalledWith('a1', 500_000)
        await act(async () => customRadio.click())
        expect(numberInput.value).toBe('500000')
        expect(mocks.saveAgentCompactionAction).toHaveBeenCalledTimes(2)

        // Direct numeric entry flushes immediately on Enter without duplicating after the debounce window.
        await act(async () => {
            setNativeInputValue(numberInput, '240000')
        })
        expect(slider.value).toBe('240000')
        await act(async () => {
            numberInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
        })
        expect(mocks.saveAgentCompactionAction).toHaveBeenCalledTimes(3)
        expect(mocks.saveAgentCompactionAction).toHaveBeenLastCalledWith('a1', 240_000)
        await act(async () => {
            vi.advanceTimersByTime(400)
        })
        expect(mocks.saveAgentCompactionAction).toHaveBeenCalledTimes(3)

        // Reset cancels any pending debounced edit and persists null.
        await act(async () => {
            setNativeInputValue(slider, '600000')
        })
        const resetButton = [...container.querySelectorAll('button')].find(button => button.textContent === 'Reset to auto')!
        await act(async () => resetButton.click())
        await act(async () => {
            vi.advanceTimersByTime(400)
        })

        expect(mocks.saveAgentCompactionAction).toHaveBeenCalledTimes(4)
        expect(mocks.saveAgentCompactionAction).toHaveBeenLastCalledWith('a1', null)
        expect(container.querySelector<HTMLButtonElement>('[role="radio"][data-value="auto"]')?.getAttribute('aria-checked')).toBe('true')
        expect(container.querySelector('input[type="range"]')).toBeNull()
    })

    it('rejects out-of-range and off-step numeric input without calling save', async () => {
        vi.useFakeTimers()
        await act(async () => root.render(createElement(CoworkerCompactionSection, { agentId: 'a1', detail: makeDetail(250_000) })))

        const numberInput = container.querySelector<HTMLInputElement>('input[type="number"]')!

        for (const invalidValue of ['90000', '760000', '255000', '']) {
            await act(async () => {
                setNativeInputValue(numberInput, invalidValue)
            })
            expect(numberInput.getAttribute('aria-invalid')).toBe('true')
            expect(container.querySelector('[role="alert"]')?.textContent).toContain('10,000')
            expect(container.querySelector('[role="alert"]')?.textContent).toContain('100,000')
            expect(container.querySelector('[role="alert"]')?.textContent).toContain('750,000')
        }

        await act(async () => {
            numberInput.dispatchEvent(new FocusEvent('blur', { bubbles: true }))
            vi.advanceTimersByTime(400)
        })
        expect(mocks.saveAgentCompactionAction).not.toHaveBeenCalled()
    })

    it('rolls back and surfaces an error when an older engine refuses or throws on save', async () => {
        mocks.saveAgentCompactionAction.mockResolvedValueOnce({ success: false, code: 'dataNeedsEngineUpdate', error: 'Engine update required' })

        await act(async () => root.render(createElement(CoworkerCompactionSection, { agentId: 'a1', detail: makeDetail(null) })))

        const customRadio = container.querySelector<HTMLButtonElement>('[role="radio"][data-value="custom"]')!
        await act(async () => customRadio.click())

        expect(mocks.toastError).toHaveBeenCalledTimes(1)
        expect(mocks.toastError.mock.calls[0]?.[0]).toBeTruthy()
        expect(container.querySelector<HTMLButtonElement>('[role="radio"][data-value="auto"]')?.getAttribute('aria-checked')).toBe('true')
        expect(container.querySelector('input[type="range"]')).toBeNull()

        mocks.saveAgentCompactionAction.mockRejectedValueOnce(new Error('network'))
        await act(async () => customRadio.click())
        expect(mocks.toastError).toHaveBeenCalledTimes(2)
        expect(container.querySelector<HTMLButtonElement>('[role="radio"][data-value="auto"]')?.getAttribute('aria-checked')).toBe('true')
    })

    it('flushes a pending valid edit on unmount', async () => {
        vi.useFakeTimers()
        await act(async () => root.render(createElement(CoworkerCompactionSection, { agentId: 'a1', detail: makeDetail(250_000) })))

        const slider = container.querySelector<HTMLInputElement>('input[type="range"]')!
        await act(async () => setNativeInputValue(slider, '450000'))
        expect(mocks.saveAgentCompactionAction).not.toHaveBeenCalled()

        await act(async () => root.unmount())
        expect(mocks.saveAgentCompactionAction).toHaveBeenCalledTimes(1)
        expect(mocks.saveAgentCompactionAction).toHaveBeenCalledWith('a1', 450_000)
        // Re-create root so afterEach unmount succeeds cleanly.
        root = createRoot(container)
    })

    it('serializes saves and ignores stale failures when a newer save is queued', async () => {
        const firstSave = deferred<SuccessResult>()
        const secondSave = deferred<SuccessResult>()
        mocks.saveAgentCompactionAction.mockReturnValueOnce(firstSave.promise).mockReturnValueOnce(secondSave.promise)

        await act(async () => root.render(createElement(CoworkerCompactionSection, { agentId: 'a1', detail: makeDetail(null) })))

        const customRadio = container.querySelector<HTMLButtonElement>('[role="radio"][data-value="custom"]')!
        await act(async () => customRadio.click())

        const autoRadio = container.querySelector<HTMLButtonElement>('[role="radio"][data-value="auto"]')!
        await act(async () => autoRadio.click())

        // Second save waits in the queue until the first finishes.
        expect(mocks.saveAgentCompactionAction).toHaveBeenCalledTimes(1)
        expect(mocks.saveAgentCompactionAction).toHaveBeenNthCalledWith(1, 'a1', 350_000)

        await act(async () => firstSave.resolve({ success: false, error: 'Stale failure' }))
        expect(mocks.saveAgentCompactionAction).toHaveBeenCalledTimes(2)
        expect(mocks.saveAgentCompactionAction).toHaveBeenNthCalledWith(2, 'a1', null)
        // UI remains on Auto while the newer save finishes.
        expect(container.querySelector<HTMLButtonElement>('[role="radio"][data-value="auto"]')?.getAttribute('aria-checked')).toBe('true')

        await act(async () => secondSave.resolve({ success: true }))
        expect(container.querySelector<HTMLButtonElement>('[role="radio"][data-value="auto"]')?.getAttribute('aria-checked')).toBe('true')
    })

    it('never leaks an in-flight capability check or failed save from a previous coworker', async () => {
        const firstSupport = deferred<boolean>()
        const firstSave = deferred<SuccessResult>()
        mocks.agentSupportsCompactionAction.mockImplementation(agentId => (agentId === 'first' ? firstSupport.promise : Promise.resolve(true)))

        await act(async () => root.render(createElement(CoworkerCompactionSection, { agentId: 'first', detail: makeDetail(200_000) })))
        await act(async () => root.render(createElement(CoworkerCompactionSection, { agentId: 'second', detail: makeDetail(400_000) })))
        await act(async () => firstSupport.resolve(false))

        expect(container.querySelector<HTMLInputElement>('input[type="number"]')?.value).toBe('400000')

        // Now trigger a slow save on 'second', switch to 'third', and fail 'second'.
        mocks.saveAgentCompactionAction.mockReturnValueOnce(firstSave.promise)
        const resetButton = [...container.querySelectorAll('button')].find(button => button.textContent === 'Reset to auto')!
        await act(async () => resetButton.click())
        await act(async () => root.render(createElement(CoworkerCompactionSection, { agentId: 'third', detail: makeDetail(600_000) })))
        await act(async () => firstSave.resolve({ success: false, error: 'Failed on second' }))

        expect(container.querySelector<HTMLInputElement>('input[type="number"]')?.value).toBe('600000')
    })

    it('disables all controls with manageReason and blocks saves for view-only users', async () => {
        await act(async () => root.render(createElement(CoworkerCompactionSection, { agentId: 'a1', detail: makeDetail(300_000), manageReason: 'Only Box managers can edit' })))

        expect(container.querySelector('[data-slot="disabled-reason"]')?.getAttribute('data-reason')).toBe('Only Box managers can edit')
        const radios = [...container.querySelectorAll<HTMLButtonElement>('[role="radio"]')]
        const slider = container.querySelector<HTMLInputElement>('input[type="range"]')!
        const numberInput = container.querySelector<HTMLInputElement>('input[type="number"]')!
        const resetButton = [...container.querySelectorAll('button')].find(button => button.textContent === 'Reset to auto')!

        expect(radios.every(radio => radio.disabled)).toBe(true)
        expect(slider.disabled).toBe(true)
        expect(numberInput.disabled).toBe(true)
        expect(resetButton.disabled).toBe(true)

        await act(async () => {
            resetButton.click()
            radios[0]?.click()
        })
        expect(mocks.saveAgentCompactionAction).not.toHaveBeenCalled()
    })
})
