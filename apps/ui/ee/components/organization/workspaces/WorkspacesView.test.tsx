// @vitest-environment happy-dom
import { MICROS_PER_CREDIT } from '@rerun/contracts'
import { act } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { client, invited } from '@/ee/test/console-client'
import { button, buttons, click, container, item, lastButton, menu, render, type } from '@/ee/test/console-dom'

import type { ConsoleWorkspace } from '../types'
import { WorkspacesView } from './WorkspacesView'

vi.mock('@/ee/actions/organization.actions', async () => (await import('@/ee/test/console-mocks')).actions)
vi.mock('next/navigation', async () => (await import('@/ee/test/console-mocks')).navigation)

type View = Parameters<typeof WorkspacesView>[0]

const actions = { onOpen: vi.fn(), onResend: vi.fn(), onCopyLink: vi.fn(), onAddCredits: vi.fn(), onArchive: vi.fn(), onRestore: vi.fn() }
beforeEach(() => {
    for (const action of Object.values(actions)) action.mockReset()
})

const show = (workspaces: ConsoleWorkspace[], maxWorkspaces: number, props: Partial<View> = {}) =>
    render(<WorkspacesView workspaces={workspaces} maxWorkspaces={maxWorkspaces} block={null} pending={null} actions={actions} limit={shown => shown && <p>All in use</p>} {...props} />)

const some = (count: number) => Array.from({ length: count }, (_, index) => client(String(index), { id: index }))
const titles = () => [...container.querySelectorAll('article h2')].map(title => title.textContent)
// A card that leaves the list fades out first.
const listed = (names: string[]) => vi.waitFor(() => expect(titles()).toEqual(names))
const newWorkspace = () => container.querySelector<HTMLAnchorElement>('a[href="/organization/workspaces/new"]')!
const filters = () => [...document.querySelectorAll<HTMLElement>('[role="radiogroup"][aria-label="Filter by status"] [role="radio"]')]
const filter = (name: string) => filters().find(option => option.textContent?.startsWith(name))!

const MIXED = [
    client('quiet', { id: 1, status: 'archived' }),
    client('fine', { id: 2, credits: 500, spentPerDayMicros: 10 * MICROS_PER_CREDIT }),
    client('invited', { id: 3, ...invited, status: 'provisioning' }),
    client('low', { id: 4, credits: 70, spentPerDayMicros: 10 * MICROS_PER_CREDIT }),
    client('full', { id: 5, diskPercent: 94 }),
    client('out', { id: 6, credits: 0, status: 'outOfCredit' }),
]

describe('finding a client', () => {
    it('counts each status, and shows only the one picked', async () => {
        await show(MIXED, 12)
        expect(filters().map(option => option.textContent)).toEqual(['All5', 'Needs you3', 'Setting up1', 'Live1', 'Archived1'])
        await click(filter('Setting up'))
        await listed(['Client invited'])
        await click(filter('Archived'))
        await listed(['Client quiet'])
    })

    it('says what a status with nobody in it is for', async () => {
        await show([client('fine')], 12)
        await click(filter('Needs you'))
        expect(container.textContent).toContain('Nothing needs you')
    })

    it('finds one by its name, the counts following the search', async () => {
        await show(some(9), 20)
        await type('input[type="search"]', 'client 4')
        await listed(['Client 4'])
        expect(filter('All').textContent).toBe('All1')
        await type('input[type="search"]', 'zzz')
        expect(container.textContent).toContain('No client matches “zzz”.')
    })

    it('shows twelve at a time', async () => {
        await show(some(30), 40)
        expect(titles()).toHaveLength(12)
        await click(button('Show more'))
        expect(titles()).toHaveLength(24)
        await click(button('Show more'))
        expect(titles()).toHaveLength(30)
        expect(buttons().some(candidate => candidate.textContent === 'Show more')).toBe(false)
    })
})

describe('what each card says and does', () => {
    it('puts what needs the agency first, with what to do about it', async () => {
        await show(MIXED, 12)
        await listed(['Client full', 'Client out', 'Client low', 'Client invited', 'Client fine'])
        for (const text of ['Disk 94% full', 'Out of credits, coworkers are paused', 'Credits for 7 more days', 'Waiting for nadia@delta.test to join', '500 credits, about 50 days left']) expect(container.textContent).toContain(text)
        expect([...container.querySelectorAll('a')].find(link => link.textContent === 'See machine')?.getAttribute('href')).toBe('/organization/workspaces/5#machine')
        await click(button('Add credits'))
        expect(actions.onAddCredits).toHaveBeenCalledWith(expect.objectContaining({ id: 6 }))
        await click(button('Resend invite'))
        expect(actions.onResend).toHaveBeenCalledWith(expect.objectContaining({ id: 3 }))
    })

    it('leaves a client never given credits on its own AI, with nothing to do about it', async () => {
        await show([client('own', { credits: 0, creditGiven: false })], 12)
        expect(container.textContent).toContain('Runs on their own AI')
        expect(buttons().some(candidate => candidate.textContent === 'Add credits')).toBe(false)
    })

    it('opens a client from its menu', async () => {
        await show([client('fine')], 12)
        await menu('More for Client fine')
        await click(item('Open workspace'))
        expect(actions.onOpen).toHaveBeenCalledTimes(1)
    })

    it('archives a client from its menu, once confirmed', async () => {
        await show([client('fine')], 12)
        await menu('More for Client fine')
        await click(item('Archive'))
        expect(actions.onArchive).not.toHaveBeenCalled()
        await click(lastButton('Archive'))
        expect(actions.onArchive).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ id: 7 }))
    })
})

describe('the workspaces of the plan', () => {
    it('leads to a new one while there is room, archived ones left out', async () => {
        await show([...some(2), client('quiet', { id: 9, status: 'archived' })], 3)
        expect(newWorkspace().textContent).toBe('New workspace')
        expect(container.textContent).toContain('2 of 3 workspaces used')
        expect(container.textContent).not.toContain('All in use')
    })

    it('says why a new one is refused once they are all in use', async () => {
        await show(some(3), 3)
        await click(newWorkspace())
        expect(container.textContent).toContain('All in use')
    })

    it('says why once the server refuses to restore one', async () => {
        await show([...some(3), client('quiet', { id: 9, status: 'archived' })], 3)
        await click(filter('Archived'))
        await menu('More for Client quiet')
        await click(item('Restore'))
        const [asked, onFull] = actions.onRestore.mock.calls[0]!
        expect(asked).toMatchObject({ id: 9 })
        expect(container.textContent).not.toContain('All in use')
        await act(async () => onFull())
        expect(container.textContent).toContain('All in use')
    })

    it('restores an archived one when there is room', async () => {
        await show([client('quiet', { status: 'archived' })], 3)
        await click(filter('Archived'))
        await menu('More for Client quiet')
        await click(item('Restore'))
        expect(actions.onRestore).toHaveBeenCalledTimes(1)
    })
})

describe('before the first client is live', () => {
    it('leads to the first client', async () => {
        await show([], 3)
        expect(container.textContent).toContain('Set up your first client')
        expect(newWorkspace().textContent).toBe('Create client')
        expect(filters()).toEqual([])
    })

    it('says a card is asked for when the plan has not started', async () => {
        await show([], 3, { first: { planNotStarted: true, waiting: null } })
        expect(newWorkspace().textContent).toBe('Create test client')
        expect(container.textContent).toContain('We ask for a card then')
    })

    it.each([
        ['its card', { planNotStarted: true, trialRefused: false }, 'Delta waits for your card', 'Add your card'],
        ['its payment', { planNotStarted: true, trialRefused: true }, 'Delta waits for your payment', 'Pay the first month'],
    ])('keeps the client that waits for %s', async (_, { planNotStarted, trialRefused }, title, action) => {
        await show([], 3, { first: { planNotStarted, waiting: { name: 'Delta', iconUrl: null, trialRefused } } })
        expect(container.textContent).toContain(title)
        expect(newWorkspace().textContent).toBe(action)
    })

    it('makes the test client of the trial the task of the page until it is live', async () => {
        const test = client('test', { ...invited, status: 'provisioning' })
        await show([test], 1, { trialEndsAt: '2026-12-20T00:00:00Z' })
        expect(container.textContent).toContain('Get Client test live')
        await listed([])
        await click(button('Copy invite link'))
        expect(actions.onCopyLink).toHaveBeenCalledExactlyOnceWith(test)

        await show([client('test')], 1, { trialEndsAt: '2026-12-20T00:00:00Z' })
        await listed(['Client test'])
    })
})
