// @vitest-environment happy-dom
import { MotionGlobalConfig } from 'motion/react'
import { NextIntlClientProvider } from 'next-intl'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import addons from '@rerun/i18n/messages/en/addons.json'
import agent from '@rerun/i18n/messages/en/agent.json'
import errors from '@rerun/i18n/messages/en/errors.json'

import { mailLevelOf, withMailLevel, type AddonCoworker, type AddonView } from './addon'

vi.mock('@/app/api/_actions/addons.actions', () => ({}))
vi.mock('@/app/api/_actions/coworker-email.actions', () => ({}))
vi.mock('@/app/api/_actions/apps.actions', () => ({}))
vi.mock('./addon-actions', () => ({ useAddonActions: () => ({ openCoworker: vi.fn() }) }))
const toast = vi.hoisted(() => vi.fn())
vi.mock('sonner', () => ({ toast }))

const { MailLevelList } = await import('./MailLevels')
const { useAddonsStore } = await import('@/stores/addons.store')

MotionGlobalConfig.skipAnimations = true

const CHIEF: AddonCoworker = { id: 'foreman', name: 'Chief of Staff', events: [], mail: 'open' }
const NORA: AddonCoworker = { id: 'nora', name: 'Nora', detail: 'nora@acme.rerun.email', events: ['mail'], mail: 'open' }
const LEA: AddonCoworker = { id: 'lea', name: 'Lea', events: ['mail'], mail: 'strict' }

const email = (change: Partial<AddonView> = {}): AddonView => ({ slug: 'email', connected: true, accounts: [], everyCoworker: true, coworkers: [CHIEF, NORA, LEA], team: [], rules: { receivesMail: true }, cost: { kind: 'included' }, ...change })

let container: HTMLDivElement
let root: Root

beforeEach(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    toast.mockClear()
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
})

afterEach(async () => {
    await act(async () => root.unmount())
    container.remove()
})

async function show(addon: AddonView, kept = true) {
    const onChange = vi.fn(async (next: AddonView) => {
        if (kept) useAddonsStore.setState({ addons: [next] })
        return kept
    })
    useAddonsStore.setState({ addons: [addon] })
    await act(async () =>
        root.render(
            <NextIntlClientProvider locale="en" messages={{ addons, agent, errors }} timeZone="UTC">
                <MailLevelList addon={addon} onChange={onChange} />
            </NextIntlClientProvider>
        )
    )
    return onChange
}

const control = (name: string) => container.querySelector(`[role="radiogroup"][aria-label="${name}"]`)!
const option = (name: string, level: string) => [...control(name).querySelectorAll<HTMLButtonElement>('[role="radio"]')].find(radio => radio.textContent === level)!
const picked = (name: string) => control(name).querySelector('[aria-checked="true"]')?.textContent ?? null
const pick = (name: string, level: string) => act(async () => option(name, level).click())
const levels = (addon: AddonView | undefined) => addon?.coworkers.map(mailLevelOf)
const undo = () => act(async () => toast.mock.calls.at(-1)![1].action.onClick())

describe('the mail level of every coworker', () => {
    it('shows each one on its level, and none picked for all while they differ', async () => {
        await show(email())
        expect(picked('All coworkers')).toBeNull()
        expect(container.textContent).toContain('Mixed')
        expect(['Chief of Staff', 'Nora', 'Lea'].map(picked)).toEqual(['Off', 'Open', 'Strict'])
    })

    it('sets them all at once, the Chief of Staff included, then says so', async () => {
        const onChange = await show(email())
        await pick('All coworkers', 'Strict')
        expect(levels(onChange.mock.calls[0][0])).toEqual(['strict', 'strict', 'strict'])
        expect(toast.mock.calls[0][0]).toBe('All coworkers on Strict')
    })

    it('changes one coworker and leaves the others alone', async () => {
        const onChange = await show(email())
        await pick('Nora', 'Off')
        expect(levels(onChange.mock.calls[0][0])).toEqual(['off', 'off', 'strict'])
        expect(toast).not.toHaveBeenCalled()
    })

    it('gives the levels back on Undo, and keeps what was changed since', async () => {
        const onChange = await show(email())
        await pick('All coworkers', 'Strict')
        const now = useAddonsStore.getState().addons![0]
        useAddonsStore.setState({ addons: [{ ...withMailLevel(now, NORA, 'off'), rules: { receivesMail: false } }] })
        await undo()
        const back = onChange.mock.calls[1][0]
        expect(levels(back)).toEqual(['off', 'off', 'strict'])
        expect(back.rules.receivesMail).toBe(false)
    })

    it('says nothing of a change the hub refused', async () => {
        await show(email(), false)
        await pick('All coworkers', 'Strict')
        expect(toast).not.toHaveBeenCalled()
    })

    it('skips the coworkers the caller may not change, and counts the others', async () => {
        const onChange = await show(email({ coworkers: [{ ...CHIEF, locked: true }, NORA, { ...LEA, mail: 'open' }] }))
        expect(option('Chief of Staff', 'Strict').disabled).toBe(true)
        await pick('All coworkers', 'Strict')
        expect(levels(onChange.mock.calls[0][0])).toEqual(['off', 'strict', 'strict'])
        expect(toast.mock.calls[0][0]).toBe('2 coworkers on Strict')
    })

    it('is greyed with its levels still shown while the workspace receives no mail', async () => {
        await show(email({ rules: { receivesMail: false } }))
        expect(['All coworkers', 'Nora'].map(name => option(name, 'Strict').disabled)).toEqual([true, true])
        expect(picked('Nora')).toBe('Open')
        expect(container.querySelectorAll('[data-slot="disabled-reason"]')).toHaveLength(4)
    })
})
