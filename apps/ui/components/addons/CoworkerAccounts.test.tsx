// @vitest-environment happy-dom
import { MotionGlobalConfig } from 'motion/react'
import { NextIntlClientProvider } from 'next-intl'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import addons from '@rerun/i18n/messages/en/addons.json'
import errors from '@rerun/i18n/messages/en/errors.json'

import type { AddonCoworker, AddonView } from './addon'

vi.mock('@/app/api/_actions/apps.actions', () => ({}))
const reconnect = vi.hoisted(() => vi.fn())
vi.mock('./addon-actions', () => ({ useAddonActions: () => ({ connect: vi.fn(), reconnect, disconnect: vi.fn() }) }))

const { CoworkerAddonDetail } = await import('./AddonDetail')

MotionGlobalConfig.skipAnimations = true

const LEA = { id: 'lea', name: 'Lea' }
const WALT: AddonCoworker = { id: 'walt', name: 'Walt', accountId: 'nora', events: ['message'] }

const linkedin = (change: Partial<AddonView> = {}): AddonView => ({
    slug: 'linkedin',
    connected: true,
    accounts: [
        { id: 'nora', name: 'Nora Lindqvist', status: 'connected' },
        { id: 'marcus', name: 'Marcus Bell', status: 'connected' },
    ],
    coworkers: [WALT, { ...LEA, accountId: 'nora', events: ['message'] }, { ...LEA, accountId: 'marcus', events: [] }],
    team: [LEA, { id: 'walt', name: 'Walt' }],
    rules: {},
    cost: null,
    ...change,
})

let container: HTMLDivElement
let root: Root

beforeEach(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    reconnect.mockClear()
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
})

afterEach(async () => {
    await act(async () => root.unmount())
    container.remove()
})

async function show(addon: AddonView) {
    const onChange = vi.fn<(next: AddonView) => void>()
    await act(async () =>
        root.render(
            <NextIntlClientProvider locale="en" messages={{ addons, errors }} timeZone="UTC">
                <CoworkerAddonDetail addon={addon} coworker={LEA} onChange={onChange} />
            </NextIntlClientProvider>
        )
    )
    return onChange
}

const nameOf = (control: Element) => document.getElementById(control.getAttribute('aria-labelledby') ?? '')?.textContent
const switches = (from: ParentNode = container) => [...from.querySelectorAll<HTMLButtonElement>('[role="switch"]')]
const eventsOf = (account: string) => container.querySelector(`[role="group"][aria-label="${account}, Wakes up on"]`)
const click = (name: string, from: ParentNode | null = container) => act(async () => switches(from!).find(control => nameOf(control) === name)?.click())
const headings = () => [...container.querySelectorAll('h3')].map(heading => heading.textContent)

describe('the accounts a coworker acts with', () => {
    it('keeps the events of each account inside its own block', async () => {
        await show(linkedin())

        expect(headings()).toEqual(['Connection'])
        for (const account of ['Nora Lindqvist', 'Marcus Bell']) expect(switches(eventsOf(account)!).map(nameOf)).toEqual(['New message', 'Invitation received', 'Invitation accepted'])
        expect(switches(eventsOf('Nora Lindqvist')!).map(control => control.getAttribute('aria-checked'))).toEqual(['true', 'false', 'false'])
        expect(switches(eventsOf('Marcus Bell')!).map(control => control.getAttribute('aria-checked'))).toEqual(['false', 'false', 'false'])
    })

    it('changes the events of one account and leaves the other rows alone', async () => {
        const addon = linkedin()
        const onChange = await show(addon)

        await click('Invitation received', eventsOf('Marcus Bell'))

        const [walt, nora] = addon.coworkers
        expect(onChange).toHaveBeenCalledExactlyOnceWith({ ...addon, coworkers: [walt, nora, { ...LEA, accountId: 'marcus', events: ['invitationReceived'] }] })
    })

    it('shows no event under an account that is off, and switches it on', async () => {
        const addon = linkedin({ coworkers: [WALT, { ...LEA, accountId: 'nora', events: ['message'] }] })
        const onChange = await show(addon)

        expect(eventsOf('Marcus Bell')).toBeNull()
        await click('Marcus Bell')

        expect(onChange).toHaveBeenCalledExactlyOnceWith({ ...addon, coworkers: [...addon.coworkers, { ...LEA, accountId: 'marcus', events: [] }] })
    })

    it('switches the last account off', async () => {
        const addon = linkedin({ coworkers: [WALT, { ...LEA, accountId: 'nora', events: ['message'] }] })
        const onChange = await show(addon)

        await click('Nora Lindqvist')

        expect(onChange).toHaveBeenCalledExactlyOnceWith({ ...addon, coworkers: [WALT] })
    })

    it('gives a WhatsApp number its single event', async () => {
        await show(linkedin({ slug: 'whatsapp', accounts: [{ id: 'nora', name: '+33 6 12 34 56 78', status: 'connected' }] }))

        expect(switches(eventsOf('+33 6 12 34 56 78')!).map(nameOf)).toEqual(['New message'])
    })

    it('locks every switch for a role that may not change the coworker', async () => {
        const locked = { ...LEA, locked: true }
        await show(linkedin({ team: [locked], coworkers: [{ ...locked, accountId: 'nora', events: ['message'] }] }))

        expect(switches()).toHaveLength(5)
        expect(switches().every(control => control.disabled)).toBe(true)
    })

    it('offers to sign a signed-out account in again', async () => {
        const addon = linkedin({ accounts: [{ id: 'nora', name: 'Nora Lindqvist', status: 'signedOut' }] })
        await show(addon)

        expect(container.textContent).toContain('Signed out')
        await act(async () => [...container.querySelectorAll('button')].find(button => button.textContent === 'Reconnect')?.click())
        expect(reconnect).toHaveBeenCalledExactlyOnceWith(addon, addon.accounts[0])
    })
})

describe('the other add-ons of a coworker', () => {
    it('keeps X to its list of accounts', async () => {
        await show(linkedin({ slug: 'x' }))

        expect(headings()).toEqual(['Connection'])
        expect(switches().map(nameOf)).toEqual(['Nora Lindqvist', 'Marcus Bell'])
    })

    it('keeps the events of Slack in a section of their own', async () => {
        await show(linkedin({ slug: 'slack', accounts: [{ id: 'app', name: 'Lea', status: 'connected', coworkerId: 'lea' }], coworkers: [{ ...LEA, accountId: 'app', events: ['dm'] }] }))

        expect(headings()).toEqual(expect.arrayContaining(['Connection', 'Wakes up on']))
        expect(container.querySelector('[role="group"]')).toBeNull()
    })
})
