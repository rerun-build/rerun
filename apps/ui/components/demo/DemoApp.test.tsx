// @vitest-environment happy-dom
import { MotionGlobalConfig } from 'motion/react'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import messages from '@rerun/i18n/messages/en/workspaceView.json'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import { TooltipProvider } from '@/components/ui/tooltip'

// The app the hero of rerun.build frames is the real workspace on a backend the page answers itself.
// A hook added to the workspace that asks something the demo does not answer, or that reaches the
// network, fails here rather than as a broken hero.

;(window as unknown as { happyDOM: { setURL: (url: string) => void } }).happyDOM.setURL('http://localhost:3050/demo/app')
vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://supabase.test')
vi.stubEnv('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY', 'demo-key')

// The demo answers `/api/bootstrap` itself: the reads go through the real batching, not the actions.
vi.unmock('@/lib/boot/read-boot-part')

// Under test a server action is the plain function its module exports, called in place: these run as the
// board loads and the Chief of Staff opens. In the browser they are requests the demo answers
// (northwind-backend.ts).
vi.mock('@/app/api/_actions/session.actions', async importOriginal => ({ ...(await importOriginal<object>()), findIdleSessionsAction: async () => [] }))
vi.mock('@/app/api/_actions/message-feedback.actions', async importOriginal => ({ ...(await importOriginal<object>()), fetchSessionFeedbackAction: async () => [] }))
vi.mock('@/app/api/_actions/members.actions', async importOriginal => ({ ...(await importOriginal<object>()), listMemberProfilesAction: async () => [], listMentionMembersAction: async () => [] }))

vi.mock('next/navigation', () => ({
    useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }),
    usePathname: () => '/demo/app',
    useSearchParams: () => new URLSearchParams(),
}))

// What the page tells the site that frames it, and whether the coworkers were listed by then.
const told: { type: string; listed: boolean }[] = []
const heard = new Map<string, (message: { type: string; zoom?: number }) => void>()
vi.mock('@/lib/demo/site-frame', () => ({
    tellSite: ({ type }: { type: string }) => told.push({ type, listed: !!document.body.textContent?.includes('B2B Sales Rep') }),
    useSiteMessage: (type: string, onMessage: (message: { type: string }) => void) => void heard.set(type, onMessage),
}))

const network: string[] = []
window.fetch = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input instanceof Request ? input.url : input)
    // What a library inlines in the page (a WASM module as a data: URL) is not the network.
    if (/^(data|blob):/.test(url)) return new Response(null, { status: 404 })
    network.push(url)
    throw new Error('the demo reached the network')
})

// A visitor who parked a template link before signing up: the demo must neither open it nor clear it.
const PARKED_KEY = 'rerun:pending-first-agent'
const parked = JSON.stringify({ state: { pendingTemplateLink: 'seo-consultant', parkedAt: { pendingTemplateLink: Date.now() } }, version: 0 })
const visitorStorage = window.localStorage
visitorStorage.setItem(PARKED_KEY, parked)

const { loadDemoApp } = await import('./DemoAppEntry')
const DemoApp = await loadDemoApp()
const { useTemplateFlowStore } = await import('@/stores/template-flow.store')
const { useUnseenRunsStore } = await import('@/stores/unseen-runs.store')
const { SESSIONS } = await import('./northwind')
const { NORTHWIND_BACKEND } = await import('./northwind-backend')
const { listAgentSessionsAction, listArchivedAgentSessionsAction } = await import('@/app/api/_actions/session.actions')

const container = document.createElement('div')
const root = createRoot(container)

beforeAll(async () => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    document.body.appendChild(container)
    await act(async () =>
        root.render(
            <TooltipProvider>
                <DemoApp />
            </TooltipProvider>,
        ),
    )
    for (let tick = 0; tick < 20; tick++) await act(() => new Promise(resolve => setTimeout(resolve, 50)))
})

afterAll(() => act(() => root.unmount()))

describe('the demo of the app', () => {
    it('shows Northwind’s coworkers and its Chief of Staff', () => {
        const text = document.body.textContent ?? ''
        expect(text).toContain('Marketing')
        expect(text).toContain('B2B Sales Rep')
        expect(text).toContain('Chief of Staff')
    })

    it('tells the site once, when its coworkers are listed, that it can be shown', () => {
        expect(told).toEqual([{ type: 'site-app-ready', listed: true }])
    })

    it('answers every read of the workspace itself', () => {
        expect(window.__demoUnanswered ?? []).toEqual([])
    })

    it('leaves the visitor’s own storage untouched', () => {
        expect(visitorStorage.getItem(PARKED_KEY)).toBe(parked)
        expect(window.localStorage.getItem(PARKED_KEY)).not.toBe(parked)
        expect(useTemplateFlowStore.getState().linkSlug).toBeNull()
    })

    it('never reaches the network', () => {
        expect(network).toEqual([])
    })

    it('answers a message with its fixed line, streamed, and keeps the turn', async () => {
        const sent = await window.fetch('/api/chat', { method: 'POST', body: JSON.stringify({ agentId: 'any', sessionId: null, text: 'Hello' }) })
        const sessionId = sent.headers.get('x-session-id')
        const deltas = (await sent.text())
            .split('\n')
            .filter(line => line.startsWith('data: {'))
            .map(line => JSON.parse(line.slice(6)) as { type: string; delta?: string })
            .filter(event => event.type === 'text-delta')
        expect(deltas.map(event => event.delta).join('')).toContain('demo workspace')
        const snapshot = (await (await window.fetch(`/api/sessions/${sessionId}/snapshot`)).json()) as { messages: { role: string; parts: { text: string }[] }[] }
        expect(snapshot.messages.map(message => message.role)).toEqual(['user', 'assistant'])
        expect(snapshot.messages[0].parts[0].text).toBe('Hello')
    })

    it('lists the conversations of a coworker, and finds one by its title', () => {
        const answerOf = (action: unknown) => NORTHWIND_BACKEND.actions.find(([known]) => known === action)![1]
        const [{ agent_id, title }] = SESSIONS
        const titles = (query?: string) => (answerOf(listAgentSessionsAction)(agent_id, 'all', undefined, { query }) as { entries: { title: string }[] }).entries.map(entry => entry.title)
        expect(titles()).toHaveLength(SESSIONS.filter(session => session.agent_id === agent_id).length)
        expect(titles(title.toUpperCase())).toEqual([title])
        expect(answerOf(listArchivedAgentSessionsAction)(agent_id)).toEqual({ entries: [], total: 0 })
    })

    // RER-1913
    it('marks a conversation unread until it is read, one of its own or one just started', async () => {
        const sent = await window.fetch('/api/chat', { method: 'POST', body: JSON.stringify({ agentId: SESSIONS[0].agent_id, sessionId: null, text: 'Hello' }) })
        const store = () => useUnseenRunsStore.getState()
        const markedIds = () => store().marked?.map(mark => mark.session_id) ?? []
        for (const id of [SESSIONS[0].id, sent.headers.get('x-session-id')!]) {
            await act(async () => expect(await store().markUnread(id)).toBe(true))
            await act(() => store().refresh())
            expect(markedIds()).toContain(id)
            await act(() => store().markSeen([id]))
            await act(() => store().refresh())
            expect(markedIds()).not.toContain(id)
        }
    })

    describe('the guided tour', () => {
        const { steps, end } = messages.tour
        const titles = Object.values(steps).map(step => step.title)
        // The model's menu is a dialog too, open beside the tour's card.
        const cards = () => [...document.querySelectorAll('[role="dialog"]')].map(dialog => dialog.textContent).join('\n')
        const shows = (text: string) => act(() => vi.waitFor(() => expect(cards()).toContain(text), { timeout: 4000 }))
        const press = (key: string) => act(async () => void document.body.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })))
        const click = (label: string) => act(async () => [...document.querySelectorAll('button')].find(button => button.textContent === label)!.click())
        const start = () => act(async () => heard.get('site-tour-start')!({ type: 'site-tour-start', zoom: 1.2 }))

        beforeAll(() => {
            // happy-dom rejects the animation a stop leaves on.
            MotionGlobalConfig.skipAnimations = true
            // Nothing is laid out under test: without a size, the tour finds nothing to show.
            vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(100, 100, 200, 80))
        })
        beforeEach(() => void told.splice(0))
        afterAll(() => {
            MotionGlobalConfig.skipAnimations = false
            vi.restoreAllMocks()
        })

        it('walks through its five stops, then offers the trial', async () => {
            await start()
            for (const title of titles) {
                await shows(title)
                await press('ArrowRight')
            }
            await shows(end.title)
            await click(end.trial)
            expect(told.map(message => message.type)).toEqual(['site-tour-trial'])
            await click(end.explore)
            expect(told.map(message => message.type)).toEqual(['site-tour-trial', 'site-tour-left'])
            expect(document.body.textContent).not.toContain(end.title)
        }, 30_000)

        it('goes back a stop, and leaves on Escape with its menu closed', async () => {
            await start()
            for (const title of titles.slice(0, 2)) {
                await shows(title)
                await press('ArrowRight')
            }
            await shows(titles[2])
            await press('ArrowLeft')
            await shows(titles[1])
            await press('Escape')
            expect(told.map(message => message.type)).toEqual(['site-tour-left'])
            expect(document.querySelector('[data-place="model"][aria-expanded="true"]')).toBeNull()
        }, 30_000)

        it('opens the coworker\'s model menu when it comes back from the Chief of Staff', async () => {
            await start()
            for (const title of titles.slice(0, -1)) {
                await shows(title)
                await press('ArrowRight')
            }
            await shows(titles.at(-1)!)
            await press('ArrowLeft')
            await press('ArrowLeft')
            await shows(titles[2])
            const opened = () => [...document.querySelectorAll('[data-place="model"][aria-expanded="true"]')]
            await act(() => vi.waitFor(() => expect(opened()).toHaveLength(1), { timeout: 4000 }))
            expect(opened()[0].closest('section')?.getAttribute('aria-label')).toBe('B2B Sales Rep')
        }, 30_000)
    })
})
