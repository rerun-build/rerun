// @vitest-environment happy-dom
import { act, createElement as h } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { toast } from 'sonner'

import { READ_LIMIT_MS } from '@/lib/reads/time-limit'
import { answerHub, BLOCKED } from '@/test/hub-fetch'

import type { AddonView } from './addon'

vi.unmock('@/lib/boot/read-boot-part')
vi.mock('motion/react', async original => (await import('@/test/motion-mock')).motionMock({ original: await original<object>() }))
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }))
const addCoworkerToTeamsAction = vi.hoisted(() => vi.fn())
const disconnectTeamsAction = vi.hoisted(() => vi.fn())
vi.mock('@/app/api/_actions/apps.actions', () => ({ addCoworkerToTeamsAction, disconnectTeamsAction }))
vi.mock('@/components/dialogs/ConfirmDialog', () => ({
    ConfirmDialog: ({ title, description, onConfirm }: { title: string; description?: string; onConfirm: (event: { preventDefault: () => void }) => void }) => h('div', null, `${title} ${description ?? 'nobody leaves'}`, h('button', { onClick: onConfirm }, 'confirm')),
}))
vi.mock('@/app/api/_actions/addons.actions', () => ({}))
const disconnect = vi.hoisted(() => vi.fn())
vi.mock('./addon-actions', () => ({ useAddonActions: () => ({ disconnect }) }))
vi.mock('@/supabase/session/SessionProvider', () => ({ useSession: () => ({ workspace: { id: 1, timezone: 'UTC' } }) }))
vi.mock('./TeamsInline', () => ({
    TeamsInline: ({ microsoft, joining, onSignIn, onAdminLinkCopied, onDisconnect, onJoin, onLeave }: { microsoft: { status: string; organization: string | null } | null; joining: string[]; onSignIn: () => void; onAdminLinkCopied: () => void; onDisconnect: () => void; onJoin: (id: string) => void; onLeave: (id: string) => void }) =>
        h(
            'div',
            null,
            `status:${microsoft?.status ?? 'none'} joining:${joining.join()}`,
            h('button', { onClick: onSignIn }, 'sign in'),
            h('button', { onClick: onAdminLinkCopied }, 'copied'),
            h('button', { onClick: onDisconnect }, 'disconnect'),
            h('button', { onClick: () => onJoin('nora') }, 'join'),
            h('button', { onClick: () => onLeave('leo') }, 'leave')
        ),
}))

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const { useAddonsStore } = await import('@/stores/addons.store')
const { useTeamsSetupStore } = await import('@/stores/teams-setup.store')
const { TeamsAddon } = await import('./TeamsAddon')

const addon: AddonView = {
    slug: 'teams',
    connected: true,
    accounts: [{ id: 'bot', name: 'Leo', status: 'connected' }],
    coworkers: [{ id: 'leo', name: 'Leo', accountId: 'bot', events: ['dm'] }],
    team: [{ id: 'leo', name: 'Leo' }, { id: 'nora', name: 'Nora' }],
    rules: {},
    cost: { kind: 'free' },
}
const setup = { status: 'new', organization: null, adminLink: 'https://app.test/teams-connect?invite=i', signInUrl: 'https://app.test/start?invite=i' }

let container: HTMLDivElement
let root: Root
const load = vi.fn(async () => {})
const shown = () => container.textContent ?? ''
const press = (name: string) => act(async () => [...container.querySelectorAll('button')].find(button => button.textContent === name)!.click())
const pass = async (ms: number) => {
    for (let step = 0; step < 4; step++) {
        await act(async () => {
            await vi.advanceTimersByTimeAsync(ms / 4)
            for (let tick = 0; tick < 10; tick++) await new Promise(resolve => setImmediate(resolve))
        })
    }
}
const open = async (view: AddonView = addon, layout = 'wide') => {
    await act(async () => root.render(h(TeamsAddon, { key: layout, addon: view, onChange: () => {} })))
    await pass(1_000)
}

beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] })
    vi.clearAllMocks()
    useAddonsStore.setState({ load } as never)
    useTeamsSetupStore.setState({ asked: {}, joining: [] })
    container = document.body.appendChild(document.createElement('div'))
    root = createRoot(container)
})

afterEach(async () => {
    await act(async () => root.unmount())
    container.remove()
    vi.useRealTimers()
    vi.restoreAllMocks()
})

describe('Teams in the add-ons', () => {
    it('says so when its state could not be read, and reads it again', async () => {
        let broken = true
        answerHub(() => {
            if (broken) throw new Error('down')
            return { ok: true, value: setup }
        })
        await open()
        expect(shown()).not.toContain('status:')
        broken = false
        await press('Try again')
        await pass(1_000)
        expect(shown()).toContain('status:new')
    })

    it('gives up on a hub that never answers', async () => {
        answerHub(() => BLOCKED)
        await open()
        expect(shown()).not.toContain('Try again')
        await pass(READ_LIMIT_MS + 1_000)
        expect(shown()).toContain('Try again')
    })

    it('waits for the admin once the link was copied, and follows on when they accept', async () => {
        let status = 'new'
        answerHub(() => ({ ok: true, value: { ...setup, status, organization: status === 'connected' ? 'Acme' : null } }))
        await open()
        await press('copied')
        expect(shown()).toContain('status:waitingAdmin')
        status = 'connected'
        await pass(6_000)
        expect(shown()).toContain('status:connected')
        status = 'expired'
        await open(addon, 'later')
        expect(shown()).toContain('status:expired')
    })

    it('still waits for the admin, and for a coworker being added, once the page is drawn at another width', async () => {
        answerHub(() => ({ ok: true, value: setup }))
        addCoworkerToTeamsAction.mockReturnValue(new Promise(() => {}))
        await open()
        await press('copied')
        await press('join')
        await open(addon, 'compact')
        expect(shown()).toContain('status:waitingAdmin joining:nora')
    })

    it('adds a coworker, then reads the add-ons again', async () => {
        answerHub(() => ({ ok: true, value: { ...setup, status: 'connected' } }))
        let added = (_: { ok: true; value: null }) => {}
        addCoworkerToTeamsAction.mockReturnValue(new Promise(resolve => (added = resolve)))
        await open()
        await press('join')
        expect(addCoworkerToTeamsAction).toHaveBeenCalledWith('nora')
        expect(shown()).toContain('joining:nora')
        await act(async () => added({ ok: true, value: null }))
        expect(load).toHaveBeenCalledWith(1)
        expect(shown()).not.toContain('joining:nora')
    })

    it('takes a coworker out through its own account', async () => {
        answerHub(() => ({ ok: true, value: { ...setup, status: 'connected' } }))
        await open()
        await press('leave')
        expect(disconnect).toHaveBeenCalledWith(addon, { id: 'bot', name: 'Leo', status: 'connected' })
    })

    it('disconnects Microsoft once confirmed, saying how many coworkers leave, then reads where it stands', async () => {
        let value: object = { ...setup, status: 'connected', organization: 'Acme' }
        answerHub(() => ({ ok: true, value }))
        disconnectTeamsAction.mockImplementation(async () => {
            value = setup
            return { ok: true, value: null }
        })
        await open()
        await press('disconnect')
        expect(shown()).toContain('Disconnect Acme? 1 coworker leaves Teams')
        expect(disconnectTeamsAction).not.toHaveBeenCalled()
        await press('confirm')
        await pass(1_000)
        expect(shown()).toContain('status:new')
        expect(shown()).not.toContain('Disconnect Acme?')
    })

    it('says so when Microsoft could not be disconnected, and stays connected', async () => {
        answerHub(() => ({ ok: true, value: { ...setup, status: 'connected', organization: 'Acme' } }))
        disconnectTeamsAction.mockResolvedValue({ ok: false, code: 'disconnectAccountFailed' })
        await open({ ...addon, coworkers: [] })
        await press('disconnect')
        expect(shown()).toContain('Disconnect Acme? nobody leaves')
        await press('confirm')
        await pass(1_000)
        expect(toast.error).toHaveBeenCalledWith('Could not disconnect this account')
        expect(shown()).toContain('status:connected')
    })

    it('asks nothing of Microsoft for someone who may not connect it', async () => {
        const hub = answerHub(() => ({ ok: true, value: setup }))
        await open({ ...addon, locked: { connection: true } })
        expect(shown()).toContain('status:none')
        expect(hub).not.toHaveBeenCalled()
    })
})
