// @vitest-environment happy-dom
import { RERUN_LEVELS, type AiProfile, type OpenRouterModel, type OrganizationModelKey } from '@rerun/contracts'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { AiModelsPage } from '@/ee/services/organization-ai-profiles.service'
import { button, buttons, click, container, lastButton, render, submit, type } from '@/ee/test/console-dom'
import { actions, toast } from '@/ee/test/console-mocks'
import { type Console, inConsole, overview, pick, REFUSED, workspace } from '@/ee/test/console-screens'

import { WriteGuardProvider } from '../frame/WriteGuard'
import { AiProfileList } from './AiProfileList'
import { ModelsScreen } from './ModelsScreen'

const ai = vi.hoisted(() => ({
    loadAiModelsAction: vi.fn(),
    createAiProfileAction: vi.fn(),
    updateAiProfileAction: vi.fn(),
    deleteAiProfileAction: vi.fn(),
    assignAiProfileAction: vi.fn(),
    createModelKeyAction: vi.fn(),
    updateModelKeyAction: vi.fn(),
    deleteModelKeyAction: vi.fn(),
}))
vi.mock('@/ee/actions/organization-ai-profiles.actions', () => ai)
vi.mock('@/ee/actions/organization.actions', async () => (await import('@/ee/test/console-mocks')).actions)
vi.mock('@/ee/actions/organization-replays.actions', async () => (await import('@/ee/test/console-mocks')).replayActions)
vi.mock('@/ee/actions/organization-ai-data.actions', async () => (await import('@/ee/test/console-mocks')).aiDataActions)
vi.mock('next/navigation', async () => (await import('@/ee/test/console-mocks')).navigation)
vi.mock('@rerun/cloud/billing', async importOriginal => ({ ...(await importOriginal<object>()), BILLING_ENABLED: true }))
vi.mock('sonner', async () => ({ toast: (await import('@/ee/test/console-mocks')).toast }))
// The app's logo reads the services catalog, which the console's screens do not need here.
vi.mock('@/components/apps/PaidAppViews', () => ({ AppIcon: () => null }))
vi.mock('@/lib/workspace/workspace-switch', async () => (await import('@/ee/test/console-mocks')).workspaceSwitch)
// Privacy reads and saves on its own.
vi.mock('../ConsoleAiData', () => ({ OrganizationAiDataSection: () => null }))

const KEY: OrganizationModelKey = { id: 'k1', name: 'Agency', hint: 'aaaa', error: null, profileIds: ['premium'] }
const STANDARD: AiProfile = { id: 'standard', name: 'Standard', isDefault: true, levels: RERUN_LEVELS, workspaceIds: [7] }
const PREMIUM: AiProfile = { id: 'premium', name: 'Premium', isDefault: false, levels: [{ ...RERUN_LEVELS[2], model: 'openai/gpt-x', keyId: 'k1' }], workspaceIds: [] }
const PAGE: AiModelsPage = { profiles: [STANDARD, PREMIUM], keys: [KEY], monthlyCapUsd: null, customClients: [{ id: 8, name: 'Globex', allowed: 2, ownKey: true, keyError: 'refused' }] }
const NO_KEY: AiModelsPage = { profiles: [STANDARD], keys: [], monthlyCapUsd: null, customClients: [] }
const MODELS: OpenRouterModel[] = [{ id: 'moonshotai/kimi-k2', name: 'MoonshotAI: Kimi K2', contextLength: 262_144, inputUsdPerMillion: 0.5, outputUsdPerMillion: 2 }]

const has = (name: string) => buttons().some(candidate => candidate.textContent?.trim() === name || candidate.getAttribute('aria-label') === name)

beforeEach(() => {
    for (const action of Object.values(ai)) action.mockReset().mockResolvedValue({ ok: true })
})

function show(page = PAGE, options: Console = {}) {
    ai.loadAiModelsAction.mockResolvedValue({ ok: true, ...page })
    return inConsole(
        <WriteGuardProvider>
            <ModelsScreen initial={page} openRouterModels={MODELS} />
        </WriteGuardProvider>,
        { shown: overview([workspace(), workspace({ id: 8, name: 'Globex' })]), ...options },
    )
}

describe('the model behind a level', () => {
    it('reads by its name even when OpenRouter’s list lacks it', async () => {
        await show()
        const text = document.body.textContent ?? ''
        expect(text).toContain('Haiku 5.5')
        expect(text).not.toContain('claude-haiku-5.5')
        expect(text).toContain('gpt-x')
        expect(text).not.toContain('openai/gpt-x')
    })
})

describe('a new AI profile', () => {
    it('starts on Rerun’s three levels, paid with credits, each in the words of its reader', async () => {
        await show(NO_KEY)
        await click(button('New AI profile'))
        await type('#ai-profile-name', ' Light ')
        await click(button('Remove Smart'))
        await submit()

        expect(ai.createAiProfileAction).toHaveBeenCalledExactlyOnceWith({ name: 'Light', levels: RERUN_LEVELS.slice(0, 2) })
        expect(toast.success).toHaveBeenCalledWith('Light is ready. Edit it any time in Models.')
    })

    it('asks for a key where the credits have no level left, then pays the new level with it', async () => {
        ai.createModelKeyAction.mockImplementation(async () => {
            ai.loadAiModelsAction.mockResolvedValue({ ok: true, ...NO_KEY, keys: [{ ...KEY, profileIds: [] }] })
            return { ok: true, key: { ...KEY, profileIds: [] } }
        })
        await show(NO_KEY)
        await click(button('New AI profile'))
        await type('#ai-profile-name', 'Mixed')
        await click(button('Add a level'))
        await type('#model-key-name', 'Agency')
        await type('#model-key-secret', 'sk-or-v1-agency-key-aaaa')
        await submit()
        expect(ai.createModelKeyAction).toHaveBeenCalledWith({ name: 'Agency', key: 'sk-or-v1-agency-key-aaaa' })
        expect(document.querySelector('#model-key-secret')).toBeNull()
        expect(ai.createAiProfileAction).not.toHaveBeenCalled()
        expect(lastButton('Create profile').disabled).toBe(true)

        await click(buttons().find(candidate => candidate.textContent?.trim() === 'Pick a model')!)
        await click([...document.querySelectorAll<HTMLElement>('[role="option"]')].find(option => option.textContent?.includes('Kimi K2'))!)
        await submit()
        expect(ai.createAiProfileAction).toHaveBeenCalledWith({ name: 'Mixed', levels: [...RERUN_LEVELS, expect.objectContaining({ id: 'kimi-k2', name: 'Kimi K2', model: 'moonshotai/kimi-k2', keyId: 'k1' })] })
    })

    it('stays open with what was typed when it is refused', async () => {
        ai.createAiProfileAction.mockResolvedValue({ ok: false, error: 'Taken', code: 'aiProfileNameTaken' })
        await show(NO_KEY)
        await click(button('New AI profile'))
        await type('#ai-profile-name', 'Standard')
        await submit()
        expect(document.querySelector('[role="alert"]')).not.toBeNull()
        expect(document.querySelector<HTMLInputElement>('#ai-profile-name')!.value).toBe('Standard')
    })
})

describe('an AI profile', () => {
    it('is changed in place, with what it leaves alone sent as it was', async () => {
        await show()
        await click(button('Edit Premium'))
        await type('#ai-profile-name', 'Premium plus')
        await submit()
        expect(ai.updateAiProfileAction).toHaveBeenCalledExactlyOnceWith('premium', { name: 'Premium plus', levels: PREMIUM.levels })
    })

    it('becomes the default, or goes, from its menu', async () => {
        await show()
        expect(has('More for Standard')).toBe(false)
        await pick('Make default', 'More for Premium')
        expect(ai.updateAiProfileAction).toHaveBeenCalledWith('premium', { isDefault: true })

        await pick('Delete', 'More for Premium')
        expect(ai.deleteAiProfileAction).not.toHaveBeenCalled()
        await click(lastButton('Delete'))
        expect(ai.deleteAiProfileAction).toHaveBeenCalledExactlyOnceWith('premium')
    })

    it('says who is on it instead of going', async () => {
        await show({ ...PAGE, profiles: [STANDARD, { ...PREMIUM, workspaceIds: [7, 9] }] })
        await pick('Delete', 'More for Premium')
        expect(container.textContent).toContain('2 clients are on this profile')
        expect(ai.deleteAiProfileAction).not.toHaveBeenCalled()
    })
})

describe('an OpenRouter key', () => {
    it('is shown by its last 4 characters, and stays while a profile spends it', async () => {
        await show()
        expect(container.textContent).toContain('••••aaaa')
        await click(button('Remove Agency'))
        expect(container.textContent).toContain('An AI profile still uses this key')
        expect(ai.deleteModelKeyAction).not.toHaveBeenCalled()
    })

    it('is renamed without being typed again', async () => {
        await show()
        await click(button('Edit Agency'))
        await type('#model-key-name', 'Main')
        await submit()
        expect(ai.updateModelKeyAction).toHaveBeenCalledExactlyOnceWith('k1', { name: 'Main' })
    })

    it('says what its refusal stops', async () => {
        await show({ ...PAGE, keys: [{ ...KEY, error: 'out_of_funds' }] })
        expect(container.textContent).toContain('This key is out of funds')
    })
})

describe('the monthly cap', () => {
    it('shows once there is a key to hold, and saves what is typed', async () => {
        await show(NO_KEY)
        expect(document.querySelector('#organization-model-cap')).toBeNull()

        await show()
        await type('#organization-model-cap', '-1')
        expect(container.textContent).toContain('Enter an amount above 0')
        await type('#organization-model-cap', '25')
        await click(button('Save'))
        expect(actions.saveOrganizationModelsAction).toHaveBeenCalledExactlyOnceWith({ monthlyCapUsd: 25 })
    })
})

describe('a client set on its own', () => {
    it('goes back to the default profile once confirmed', async () => {
        await show()
        expect(container.textContent).toContain('2 levels allowed · their own key')
        await click(button('Back to your defaults'))
        expect(document.body.textContent).toContain('Put Globex on Standard?')
        expect(ai.assignAiProfileAction).not.toHaveBeenCalled()
        await click(lastButton('Back to your defaults'))
        expect(ai.assignAiProfileAction).toHaveBeenCalledExactlyOnceWith('standard', [8])
    })

    it('stays in the list when the change is refused', async () => {
        ai.assignAiProfileAction.mockResolvedValue(REFUSED)
        await show()
        await click(button('Back to your defaults'))
        await click(lastButton('Back to your defaults'))
        expect(toast.error).toHaveBeenCalled()
        expect(container.textContent).toContain('Globex')
    })
})

describe('a member', () => {
    it('reads the page, and is told why every change is held', async () => {
        await show(PAGE, { role: 'admin' })
        for (const name of ['New AI profile', 'Add a key', 'Edit Premium', 'Remove Agency', 'Back to your defaults']) {
            expect(button(name).disabled, name).toBe(false)
            await click(button(name))
            expect(has('Got it'), name).toBe(true)
            expect(document.querySelector('[role="dialog"] form'), name).toBeNull()
            await click(button('Got it'))
        }
    })
})

describe('AiProfileList', () => {
    it('picks one, and warns about the levels on credits an organization cannot buy yet', async () => {
        const onChange = vi.fn()
        const list = (value: string) => <AiProfileList profiles={[STANDARD, PREMIUM]} keys={[KEY]} openRouterModels={MODELS} value={value} creditsLocked onChange={onChange} />
        const radio = (name: string) => document.querySelector<HTMLElement>(`[role="radio"][aria-label="${name}"]`)!
        const notice = 'Rerun credits open when your plan starts.'

        await render(list('standard'))
        expect(radio('Standard').getAttribute('aria-checked')).toBe('true')
        expect(container.textContent).toContain(notice)
        expect(has('Edit Premium')).toBe(false)
        await click(radio('Premium'))
        expect(onChange).toHaveBeenCalledWith(PREMIUM)

        await render(list('premium'))
        expect(container.textContent).not.toContain(notice)
    })
})
