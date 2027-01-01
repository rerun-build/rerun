// @vitest-environment happy-dom
import type { ThreadActivities, ThreadActivity, ThreadRow } from '@rerun/contracts'
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const page = vi.hoisted(() => ({ attention: 'focused' as 'focused' | 'hidden' }))
vi.mock('@/hooks/usePageAttention', () => ({ usePageAttention: () => page.attention }))
const readBootPartFor = vi.hoisted(() => vi.fn())
vi.mock('@/lib/boot/read-boot-part', () => ({ readBootPartFor }))
vi.mock('next-intl', async () => {
    const { createTranslator } = await import('use-intl')
    const { loadMessages } = await import('@rerun/i18n/messages')
    const messages = await loadMessages('en')
    const translators = new Map<string, unknown>()
    return {
        useTranslations: (namespace: string) => {
            if (!translators.has(namespace)) translators.set(namespace, createTranslator({ locale: 'en', messages, namespace: namespace as never }))
            return translators.get(namespace)
        },
    }
})

const { useThreadActivities } = await import('./useThreadActivities')

const thread = (status: ThreadRow['status']) => ({ id: 't1', status }) as ThreadRow
const answer = (doing: ThreadActivities['activities'][number]['doing']): ThreadActivities => ({ activities: [{ threadId: 't1', doing }] })

let root: Root
let shown: ReadonlyMap<string, ThreadActivity>

const onShown = (activities: ReadonlyMap<string, ThreadActivity>) => void (shown = activities)

function Probe({ status, onScreen, onShown }: { status: ThreadRow['status']; onScreen: boolean; onShown: (activities: ReadonlyMap<string, ThreadActivity>) => void }) {
    onShown(useThreadActivities('agent-1', [thread(status)], onScreen))
    return null
}

const show = (status: ThreadRow['status'], onScreen = true) => act(async () => root.render(createElement(Probe, { status, onScreen, onShown })))
const tick = () => act(async () => void (await vi.advanceTimersByTimeAsync(4_000)))

beforeEach(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    vi.useFakeTimers()
    page.attention = 'focused'
    readBootPartFor.mockReset().mockResolvedValue(answer({ phase: 'writing' }))
    root = createRoot(document.createElement('div'))
})

afterEach(async () => {
    await act(async () => root.unmount())
    vi.useRealTimers()
})

describe('useThreadActivities', () => {
    it('asks nothing while no thread runs, off screen or on a hidden page', async () => {
        await show('idle')
        await show('working', false)
        page.attention = 'hidden'
        await show('working')
        await tick()
        expect(readBootPartFor).not.toHaveBeenCalled()
    })

    it('follows a running thread, and keeps the same answer as it was', async () => {
        await show('working')
        const first = shown
        expect(first.get('t1')).toEqual({ act: 'writing', label: 'Writing' })
        await tick()
        expect(readBootPartFor).toHaveBeenCalledTimes(2)
        expect(shown).toBe(first)

        readBootPartFor.mockResolvedValue(answer({ phase: 'tool', tool: 'web_search' }))
        await tick()
        expect(shown.get('t1')).toEqual({ act: 'searching', label: 'Searching the web' })

        await show('idle')
        expect(shown.size).toBe(0)
    })

    it('holds what it knew through one failed read, then says nothing more', async () => {
        await show('working')
        readBootPartFor.mockRejectedValue(new Error('no answer'))
        await tick()
        expect(shown.get('t1')).toEqual({ act: 'writing', label: 'Writing' })
        await tick()
        expect(shown.size).toBe(0)
    })
})
