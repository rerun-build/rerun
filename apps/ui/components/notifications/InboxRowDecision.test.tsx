// @vitest-environment happy-dom
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { GlanceRequest } from '@/components/coworker-glance/useGlanceRequest'
import type { InboxPeek } from '@/hooks/useInboxPeek'
import type { InboxItem } from '@/hooks/useInboxItems'

const state = vi.hoisted(() => ({
    request: null as GlanceRequest | null,
    settle: (() => {}) as (answered: boolean) => void,
    peek: { state: 'loading' } as InboxPeek,
}))

vi.mock('next-intl', () => ({ useTranslations: () => (key: string, values?: Record<string, string>) => (values ? `${key}:${Object.values(values).join(',')}` : key) }))
vi.mock('@/components/coworker-glance/useGlanceRequest', () => ({
    useGlanceRequest: (_item: InboxItem, onSettled: (answered: boolean) => void) => {
        state.settle = onSettled
        return { prompt: null, reading: false, request: state.request }
    },
}))
vi.mock('@/lib/notifications/system-destination', () => ({ actOnSystemMessage: vi.fn() }))
vi.mock('@/hooks/useInboxPeek', () => ({ useInboxPeek: () => ({ peek: state.peek }) }))
vi.mock('@/app/api/_actions/services.actions', () => ({ getCatalogServicesBySlugsAction: vi.fn() }))
vi.mock('@/app/api/_actions/session.actions', () => ({ peekPendingRequestsAction: vi.fn() }))

const { ActOnSystemMessageContext, InboxRowDecision } = await import('./InboxRowDecision')
const { InboxRowPeeksContext } = await import('@/hooks/useInboxRowPeeks')

const item = (status: string): InboxItem => ({ id: 'session-1', agentId: 'scout', agentName: 'Scout', engineSessionId: 'engine-1', status, title: 'Leads', message: null, updatedAt: null, reason: 'mine' }) as InboxItem

const request = (form: GlanceRequest['form'], choices: string[] = []): GlanceRequest => ({ form, ready: true, sending: false, notice: null, choices, reply: vi.fn(async () => true), decide: vi.fn() })

let container: HTMLDivElement
let root: Root
const onDecided = vi.fn()
const onGone = vi.fn()
const onOpen = vi.fn()
const onHold = vi.fn()

const rowPeeks = { peekOf: () => state.peek, appNameOf: (slug: string) => (slug === 'pennylane' ? 'Pennylane' : null) }

async function render(status: string) {
    await act(async () => root.render(createElement(InboxRowPeeksContext, { value: rowPeeks }, createElement(InboxRowDecision, { item: item(status), onHold, onDecided, onGone, onOpen }))))
}

const button = (text: string) => [...container.querySelectorAll('button')].find(node => node.textContent === text)

beforeEach(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    container = document.createElement('div')
    root = createRoot(container)
    state.request = null
    state.peek = { state: 'loading' }
})

afterEach(() => {
    act(() => root.unmount())
    vi.clearAllMocks()
})

describe('the buttons of a Needs you row', () => {
    it('answers a question with one of its choices, and shows what was sent once it went', async () => {
        state.request = request('reply', ['Keep them', 'Remove them'])
        await render('awaiting_question')
        await act(async () => button('Keep them')!.click())
        expect(state.request.reply).toHaveBeenCalledWith('Keep them')
        expect(onHold).toHaveBeenCalledWith(true)
        expect(onDecided).not.toHaveBeenCalled()

        act(() => state.settle(true))
        expect(onDecided).toHaveBeenCalledWith('sent:Keep them')
    })

    it('lets the list drop the row again when the answer did not go', async () => {
        state.request = { ...request('reply', ['Keep them']), reply: vi.fn(async () => false) }
        await render('awaiting_question')
        await act(async () => button('Keep them')!.click())
        expect(onHold.mock.calls).toEqual([[true], [false]])
    })

    it('has no button for a question answered in words', async () => {
        state.request = request('reply')
        await render('awaiting_question')
        expect(container.querySelector('button')).toBeNull()
    })

    it('approves, and folds the row away without a receipt when the request was gone already', async () => {
        state.request = request('decide')
        await render('awaiting_approval')
        await act(async () => button('approve')!.click())
        expect(state.request.decide).toHaveBeenCalledWith('approve')
        expect(onHold).toHaveBeenCalledWith(true)

        act(() => state.settle(false))
        expect(onDecided).not.toHaveBeenCalled()
        expect(onGone).toHaveBeenCalledOnce()
    })

    it('names the app to connect and opens the conversation', async () => {
        state.peek = { state: 'ready', sessionId: 'session-1', peek: { pending: { kind: 'service', toolCallId: 'call-1', input: { services: [{ slug: 'pennylane' }] } }, ask: '', before: null, proposal: null } }
        await render('awaiting_connector')
        const connect = button('connect:Pennylane')
        expect(connect).toBeDefined()
        act(() => connect!.click())
        expect(onOpen).toHaveBeenCalledOnce()
    })

    it('has no button for an error', async () => {
        await render('error')
        expect(container.querySelector('button')).toBeNull()
    })

    it('carries the button of a message of the team, and nothing when it opens no screen', async () => {
        const onAct = vi.fn()
        const systemMessage = { id: 'sys-1', title: 'Shipped', message: 'It is there.', action: null, createdAt: '2026-12-30T10:00:00.000Z' }
        const show = (action?: string) =>
            act(async () => root.render(createElement(ActOnSystemMessageContext, { value: onAct }, createElement(InboxRowDecision, { item: { ...item('system'), systemMessage, system: { name: 'Rerun', action } }, onHold, onDecided, onGone, onOpen }))))
        await show("See what's new")
        await act(async () => button("See what's new")!.click())
        expect(onAct).toHaveBeenCalledWith(systemMessage)
        await show()
        expect(container.querySelector('button')).toBeNull()
    })
})
