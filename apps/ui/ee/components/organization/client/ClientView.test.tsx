// @vitest-environment happy-dom
import { MICROS_PER_CREDIT } from '@rerun/contracts'
import { act } from 'react'
import { describe, expect, it, vi } from 'vitest'

import { client, invited } from '@/ee/test/console-client'
import { button, buttons, click, container, isOff, item, lastButton, menu, noop, ok, reasonOf, render, submit, type } from '@/ee/test/console-dom'

import type { BuyCredit } from '../BuyCreditDialog'
import type { ConsolePerson, ConsoleResult, CreditTransfer } from '../types'
import { ClientView, type ClientPageActions } from './ClientView'

vi.mock('@/ee/actions/organization.actions', async () => (await import('@/ee/test/console-mocks')).actions)
vi.mock('next/navigation', async () => (await import('@/ee/test/console-mocks')).navigation)

type View = Parameters<typeof ClientView>[0]

const NOTHING: ClientPageActions = { onOpen: noop, onResend: noop, onCopyLink: noop, onRestart: noop, onArchive: noop, onRestore: noop, onDelete: noop, onInvite: ok, onRoleChange: noop, onRemove: noop, onRevoke: noop, onAllocate: ok, onTakeBack: ok }

const show = ({ actions = {}, ...props }: Partial<Omit<View, 'actions'>> & { actions?: Partial<ClientPageActions> } = {}) =>
    render(<ClientView workspace={client('a')} members={[]} invitations={[]} reserveMicros={0} machine={{ state: 'running', disk: null }} usage={<p>Its usage</p>} block={null} pending={null} {...props} actions={{ ...NOTHING, ...actions }} />)

const MENU = 'More actions for Client a'
const pick = async (name: string) => {
    await menu(MENU)
    await click(item(name))
}
const member = (userId: string, role: 'admin' | 'member'): ConsolePerson<string> => ({ userId, name: userId, email: `${userId}@acme.test`, photo: null, role, isSelf: false })
const reserve = (credits: number) => credits * MICROS_PER_CREDIT

describe('giving credits', () => {
    const onAllocate = vi.fn<(transfer: CreditTransfer) => Promise<ConsoleResult>>()
    const open = (left: number) => {
        onAllocate.mockReset().mockResolvedValue({ ok: true })
        return show({ workspace: client('a', { credits: 40 }), reserveMicros: reserve(left), actions: { onAllocate } })
    }
    const amount = '#client-credits-amount'

    it('shows the balance and the reserve after the transfer, then sends whole credits', async () => {
        await open(500)
        await type(amount, '120')
        expect(container.textContent).toContain('40 → 160')
        expect(container.textContent).toContain('380 in reserve')
        await submit()
        expect(onAllocate).toHaveBeenCalledWith({ workspaceId: 7, credits: 120, requestId: expect.any(String) })
        expect(document.querySelector<HTMLInputElement>(amount)!.value).toBe('')
    })

    it('refuses more than the reserve holds, and nothing at all', async () => {
        await open(500)
        await type(amount, '501')
        expect(button('Add credits').disabled).toBe(true)
        expect(container.textContent).toContain('Your reserve holds 500 credits')
        await submit()
        await type(amount, '0')
        await submit()
        expect(onAllocate).not.toHaveBeenCalled()
    })

    it('keeps the request of a failed send, and starts a new one once the amount changes', async () => {
        await open(500)
        onAllocate.mockResolvedValue({ ok: false, error: 'Try again' })
        await type(amount, '10')
        await submit()
        expect(container.textContent).toContain('Try again')
        await submit()
        await type(amount, '11')
        await submit()
        const [first, second, third] = onAllocate.mock.calls.map(([transfer]) => transfer.requestId)
        expect(second).toBe(first)
        expect(third).not.toBe(first)
    })

    it('sends once on a double submit', async () => {
        await open(500)
        let finish: (result: ConsoleResult) => void = noop
        onAllocate.mockImplementationOnce(() => new Promise(resolve => (finish = resolve)))
        await type(amount, '10')
        await submit()
        await submit()
        expect(onAllocate).toHaveBeenCalledTimes(1)
        await act(async () => finish({ ok: true }))
    })

    it('sells credits while the reserve is empty', async () => {
        const onBuy = vi.fn<BuyCredit>().mockResolvedValue({ ok: true })
        const out = client('a', { credits: 0, status: 'outOfCredit' })
        await show({ workspace: out, actions: { onBuy } })
        expect(container.textContent).toContain('Your reserve is empty. Buy credits to give some to Client a.')
        expect(document.querySelector(amount)).toBeNull()
        await click(button('Buy credits'))
        await click(lastButton('Pay $100 on Stripe'))
        expect(onBuy).toHaveBeenCalledWith(100, 'usd')
        await show({ workspace: out, reserveMicros: reserve(500), actions: { onBuy } })
        expect(document.querySelector(amount)).not.toBeNull()
    })
})

describe('the one thing a client needs', () => {
    it('shows its board and its machine when it is live', async () => {
        await show({ machine: { state: 'running', disk: { usedMb: 620, totalMb: 1000 } } })
        expect(container.textContent).toContain('Machine running · disk 62%')
        expect(container.textContent).toContain('Its usage')
        expect(container.textContent).not.toContain('Get Client a live')
    })

    it('walks a new one to live, with its invitation at hand', async () => {
        const onResend = vi.fn()
        const onCopyLink = vi.fn()
        await show({ workspace: client('a', { credits: 500, ...invited, status: 'provisioning' }), actions: { onResend, onCopyLink } })
        for (const text of ['Get Client a live', '2 of 4 to go live', '500 credits added', 'nadia@delta.test has the invite']) expect(container.textContent).toContain(text)
        expect(container.textContent).not.toContain('Its usage')
        await click(button('Resend invite'))
        await click(button('Copy invite link'))
        expect([onResend.mock.calls.length, onCopyLink.mock.calls.length]).toEqual([1, 1])
    })

    it('keeps the usage of one that spent and has no coworker', async () => {
        await show({ workspace: client('a', { coworkerCount: 0, coworkers: [], spentPerDayMicros: MICROS_PER_CREDIT }) })
        for (const text of ['Get Client a live', 'Its usage']) expect(container.textContent).toContain(text)
    })

    it('invites an admin again when the invitation is gone', async () => {
        await show({ workspace: client('a', { ...invited, status: 'provisioning', pendingAdmin: null }) })
        await click(button('Invite its admin'))
        expect(document.querySelector('#invite-email')).not.toBeNull()
    })

    it('installs templates in one without a coworker', async () => {
        const onInstallTemplates = vi.fn()
        await show({ workspace: client('a', { coworkerCount: 0, coworkers: [] }), templates: [{ id: 't1', name: 'Front desk', description: 'Answers the phone', coworkers: [] }], actions: { onInstallTemplates } })
        await click(button('Install templates'))
        await click(document.querySelector<HTMLElement>('[role="dialog"] [role="checkbox"]')!)
        await click(button('Install 1 template'))
        expect(onInstallTemplates).toHaveBeenCalledExactlyOnceWith(['t1'], expect.anything())
    })

    it('restarts a machine that is down', async () => {
        const onRestart = vi.fn()
        await show({ workspace: client('a', { machine: 'error' }), machine: { state: 'error', disk: null }, actions: { onRestart } })
        expect(container.textContent).toContain('Client a’s machine is down')
        await click(button('Restart machine'))
        expect(onRestart).toHaveBeenCalledTimes(1)
    })

    it('restores an archived one, which takes neither credits nor people meanwhile', async () => {
        const onRestore = vi.fn()
        await show({ workspace: client('a', { status: 'archived', machine: 'archived' }), members: [member('lea', 'admin'), member('jo', 'member')], reserveMicros: reserve(100), actions: { onRestore } })
        expect(buttons().some(candidate => candidate.textContent === 'Open workspace' || candidate.textContent === 'Invite')).toBe(false)
        for (const name of ['Add credits', 'Remove jo']) expect(await reasonOf(button(name)), name).toBe('Restore this workspace first')
        await click(button('Restore'))
        await click(button('Restore Client a'))
        expect(onRestore).toHaveBeenCalledTimes(2)
    })

    it('says the plan is full only once the server refused to restore it', async () => {
        const onRestore = vi.fn<ClientPageActions['onRestore']>()
        await show({ workspace: client('a', { status: 'archived', machine: 'archived' }), full: true, limit: shown => shown && <p>All in use</p>, actions: { onRestore } })
        await click(button('Restore'))
        expect(container.textContent).not.toContain('All in use')
        await act(async () => onRestore.mock.calls[0]![0]())
        expect(container.textContent).toContain('All in use')
    })

    it.each(['archiving', 'restoring'] as const)('waits while it is %s', async status => {
        await show({ workspace: client('a', { status, machine: status }) })
        expect(buttons().filter(candidate => candidate.textContent?.startsWith('Restore') && !candidate.disabled)).toEqual([])
        await menu(MENU)
        expect(isOff(item('Delete workspace'))).toBe(true)
        expect(() => item('Archive')).toThrow()
    })
})

describe('the menu of a client', () => {
    it('archives and restarts only after a confirmation', async () => {
        const onArchive = vi.fn()
        const onRestart = vi.fn()
        await show({ actions: { onArchive, onRestart } })
        await pick('Archive')
        expect(onArchive).not.toHaveBeenCalled()
        await click(lastButton('Archive'))
        expect(onArchive).toHaveBeenCalledTimes(1)
        await pick('Restart machine')
        expect(onRestart).not.toHaveBeenCalled()
        await click(lastButton('Restart'))
        expect(onRestart).toHaveBeenCalledTimes(1)
    })

    it('deletes only once the name is typed, and asks for it again when it reopens', async () => {
        const onDelete = vi.fn()
        const name = 'input[aria-label="Client a"]'
        await show({ actions: { onDelete } })
        await pick('Delete workspace')
        await type(name, 'client a')
        expect(lastButton('Delete').disabled).toBe(true)
        await type(name, 'Client a ')
        await click(lastButton('Cancel'))
        await pick('Delete workspace')
        expect(lastButton('Delete').disabled).toBe(true)
        await type(name, 'Client a ')
        expect(onDelete).not.toHaveBeenCalled()
        await click(lastButton('Delete'))
        expect(onDelete).toHaveBeenCalledTimes(1)
    })

    it('has no machine to restart before its first coworker, and nothing to take back from an empty balance', async () => {
        await show({ workspace: client('a', { credits: 0, creditGiven: false, machine: 'none', status: 'provisioning' }), machine: { state: 'none', disk: null } })
        await menu(MENU)
        for (const name of ['Restart machine', 'Take back credits']) expect(isOff(item(name)), name).toBe(true)
        for (const name of ['Archive', 'Delete workspace']) expect(isOff(item(name)), name).toBe(false)
    })
})

describe('the people of a client', () => {
    it('hands over the link of an invitation no email carries', async () => {
        await show({ actions: { onInvite: async () => ({ ok: true, inviteUrl: 'https://x.test/invite/abc' }) } })
        await click(button('Invite'))
        await type('#invite-email', 'Jo@Acme.test')
        await submit()
        expect(document.body.textContent).toContain('Send this link to jo@acme.test.')
        expect(document.body.textContent).toContain('https://x.test/invite/abc')
    })

    it('keeps its last admin', async () => {
        await show({ members: [member('lea', 'admin'), member('jo', 'member')] })
        for (const name of ['Remove lea', 'Role of lea']) expect(await reasonOf(button(name)), name).toBe('A workspace keeps at least one admin')
        expect(button('Remove jo').disabled).toBe(false)

        await show({ members: [member('lea', 'admin'), member('jo', 'admin')] })
        expect(button('Remove lea').disabled).toBe(false)
    })
})
