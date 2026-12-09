// @vitest-environment happy-dom
import type { PinnedModel } from '@rerun/contracts'
import { act, createElement } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { CLAUDE_DEFAULT, openPicker, renderInto, settle, unmount, view } from '@/components/agent/ModelSelector.harness'

// What the New coworker dialog pins on the coworker it creates: nothing for the workspace default,
// which the coworker then follows, and a level only on a model that takes one.

const mocks = await vi.hoisted(async () => (await import('@/components/agent/ModelSelector.harness')).createModelSelectorMocks())

vi.mock('@/app/api/_actions/workspace-connection.actions', async () => (await import('@/components/agent/ModelSelector.harness')).connectionActionsMock(mocks))
vi.mock('@/supabase/session/SessionProvider', async () => (await import('@/components/agent/ModelSelector.harness')).sessionMock(mocks))
vi.mock('@rerun/analytics/client', () => ({ track: vi.fn() }))
// The list lives beside the chat's picker, whose module reads the board and the Box rights.
vi.mock('@/hooks/useBoxAccess', async () => (await import('@/components/agent/ModelSelector.harness')).boxAccessMock(mocks))
vi.mock('@/stores/board.store', async () => (await import('@/components/agent/ModelSelector.harness')).boardStoreMock(mocks))
vi.mock('@rerun/cloud/billing', async () => (await import('@/components/agent/ModelSelector.harness')).billingMock())

let picked: (PinnedModel | null)[] = []

async function mount(value: PinnedModel | null = null) {
    const { NewAgentModelPicker } = await import('./NewAgentModelPicker')
    await renderInto(createElement(NewAgentModelPicker, { value, onChange: next => void picked.push(next) }))
    await settle()
}

// By the start of the row: the Workspace default row names its model under its title.
const option = (label: string) => [...document.querySelectorAll<HTMLElement>('[role="option"]')].find(item => item.textContent?.startsWith(label))

async function pickModel(label: string) {
    const row = option(label)
    expect(row).toBeDefined()
    await act(async () => row!.click())
    await settle()
}

async function pickEffort(model: string, level: string) {
    const gear = document.querySelector<HTMLButtonElement>(`button[aria-label="Reasoning of ${model}"]`)
    expect(gear).not.toBeNull()
    await act(async () => gear!.click())
    await settle()
    const choice = [...document.querySelectorAll<HTMLButtonElement>('button')].find(button => !view().contains(button) && button.textContent?.startsWith(level) && button.querySelector('svg'))
    expect(choice).toBeDefined()
    await act(async () => choice!.click())
    await settle()
}

// The module-level connections store is re-imported with the picker, so every test reads its own list.
describe('NewAgentModelPicker', { timeout: 20_000 }, () => {
    beforeEach(() => {
        vi.resetModules()
        picked = []
        mocks.listAiConnectionsAction.mockResolvedValue(CLAUDE_DEFAULT)
    })
    afterEach(unmount)

    it('stands for the workspace default until a model is picked', async () => {
        await mount()
        expect(view().querySelector('button')!.getAttribute('aria-label')).toBe('Model: Sonnet 5.5')
        await openPicker()
        expect(option('Workspace default')?.getAttribute('data-checked')).toBe('true')
    })

    it('pins nothing when the workspace default is picked again', async () => {
        await mount({ connectionId: 'claude-1', model: 'claude-opus-5-5' })
        await openPicker()
        await pickModel('Workspace default')
        expect(picked).toEqual([null])
    })

    it('pins the connection and the model of a row, without a level nobody chose', async () => {
        await mount()
        await openPicker()
        await pickModel('Opus 5.5')
        expect(picked).toEqual([{ connectionId: 'claude-1', model: 'claude-opus-5-5' }])
    })

    it('pins the level picked in the Reasoning menu with its model', async () => {
        await mount()
        await openPicker()
        await pickEffort('Opus 5.5', 'High')
        expect(picked.at(-1)).toEqual({ connectionId: 'claude-1', model: 'claude-opus-5-5', effort: 'high' })
    })

    it('offers no level on the Rerun model', async () => {
        await mount()
        await openPicker()
        const gears = [...document.querySelectorAll('button[aria-label^="Reasoning of"]')].map(button => button.getAttribute('aria-label'))
        expect(gears).toEqual(['Reasoning of Sonnet 5.5', 'Reasoning of Opus 5.5'])
    })

    it('keeps the level on the picked row only', async () => {
        await mount({ connectionId: 'claude-1', model: 'claude-opus-5-5', effort: 'high' })
        expect(view().querySelector('button')!.getAttribute('aria-label')).toContain('High')
        await openPicker()
        expect(option('Opus 5.5')?.textContent).toContain('High')
        expect(option('Sonnet 5.5')?.textContent).not.toContain('High')
        await pickModel('Sonnet 5.5')
        expect(picked).toEqual([{ connectionId: 'claude-1', model: 'claude-sonnet-5-5' }])
    })
})
