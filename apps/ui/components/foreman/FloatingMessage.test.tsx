// @vitest-environment happy-dom
import { act, createElement, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import type { UIMessage } from 'ai'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key, useLocale: () => 'en' }))
vi.mock('@/supabase/session/SessionProvider', () => ({ useSession: () => ({ workspace: null }) }))
vi.mock('@/supabase/client', () => ({ createClient: () => ({}) }))
vi.mock('./useForemanMentionAgents', () => ({ useForemanMentionAgents: () => [] }))
vi.mock('@/components/chat/MessageView', () => ({ MessageView: ({ message }: { message: UIMessage }) => createElement('div', { 'data-view': message.id }) }))
vi.mock('@rerun/ui/motion', async original => ({ ...(await original<object>()), usePrefersReducedMotion: () => false }))
// The entrance's transition is written on the element, where the test reads it.
vi.mock('motion/react', async original => {
    const actual = await original<typeof import('motion/react')>()
    const recorded = (tag: string) =>
        function RecordedMotion({ transition, children }: { transition?: unknown; children?: ReactNode }) {
            return createElement(tag, { 'data-transition': JSON.stringify(transition ?? null) }, children)
        }
    // One component per tag: a new one on every read would remount the whole stack on each render.
    const byTag = new Map<string, ReturnType<typeof recorded>>()
    const componentOf = (tag: string) => byTag.get(tag) ?? byTag.set(tag, recorded(tag)).get(tag)!
    return { ...actual, motion: new Proxy({}, { get: (_, tag: string) => componentOf(tag) }) }
})

const { ForemanChatLayer } = await import('./ForemanChatLayer')

const LONG_CONVERSATION = 61
const messages: UIMessage[] = Array.from({ length: LONG_CONVERSATION }, (_, i) => ({ id: `m${i}`, role: i % 2 ? 'assistant' : 'user', parts: [{ type: 'text', text: `Message ${i}` }] }))

let container: HTMLDivElement
let root: Root

beforeEach(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
})

afterEach(() => {
    act(() => root.unmount())
    container.remove()
})

describe('a message at the end of a long Chief of Staff conversation', () => {
    it('starts its entrance at once, whatever its place in the stack', () => {
        act(() => root.render(createElement(ForemanChatLayer, { messages, restored: true, streaming: false })))

        const entrance = container.querySelector(`[data-view="m${LONG_CONVERSATION - 1}"]`)?.parentElement
        const transition = JSON.parse(entrance?.getAttribute('data-transition') ?? 'null') as { delay?: number } | null
        expect(transition).not.toBeNull()
        expect(transition?.delay ?? 0).toBe(0)
    })
})
