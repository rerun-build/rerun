// @vitest-environment happy-dom
import { act, createElement, useEffect } from 'react'
import { createRoot, hydrateRoot, type Root } from 'react-dom/client'
import { renderToString } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { useSessionTabs, type SessionTabs } from './useSessionTabs'

const thread = (n: number) => ({ uid: `uid-${n}`, id: `session-${n}`, title: `Thread ${n}` })
const kept = (...threads: ReturnType<typeof thread>[]) => ({ tabs: threads, activeIndex: threads.length, pinned: 'general' })

function Tabs({ storageKey, stored }: { storageKey: string; stored?: boolean }) {
    const { tabs } = useSessionTabs(storageKey, { stored })
    return createElement(
        'ul',
        null,
        tabs.map(tab => createElement('li', { key: tab.uid }, tab.title))
    )
}

let container: HTMLDivElement
let root: Root | undefined
let recovered: unknown[]

const keep = (key: string, value: object) => localStorage.setItem(`session-tabs-${key}`, JSON.stringify(value))
function storedTitles(key: string) {
    const raw = localStorage.getItem(`session-tabs-${key}`)
    return raw ? (JSON.parse(raw).tabs as { title: string }[]).map(tab => tab.title) : null
}
const shown = () => Array.from(container.querySelectorAll('li')).map(li => li.textContent)

async function show(storageKey: string, stored?: boolean) {
    await act(async () => {
        root ??= createRoot(container)
        root.render(createElement(Tabs, { storageKey, stored }))
    })
}

beforeEach(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    localStorage.clear()
    container = document.createElement('div')
    document.body.appendChild(container)
    recovered = []
})

afterEach(() => {
    act(() => root?.unmount())
    root = undefined
    container.remove()
})

describe('useSessionTabs while the page hydrates', () => {
    // The server renders without the browser's storage; the browser then hydrates that HTML with its own.
    async function serverThenHydrate(stored: object | null) {
        container.innerHTML = renderToString(createElement(Tabs, { storageKey: 'foreman:none' }))
        if (stored) keep('foreman:none', stored)
        await act(async () => {
            root = hydrateRoot(container, createElement(Tabs, { storageKey: 'foreman:none' }), { onRecoverableError: error => recovered.push(error) })
        })
    }

    it('renders what the server rendered, then the threads kept in this browser', async () => {
        await serverThenHydrate(kept(thread(1)))
        expect(recovered).toEqual([])
        expect(shown()).toEqual(['General', 'Thread 1'])
    })

    it('hydrates General alone when this browser kept nothing', async () => {
        await serverThenHydrate(null)
        expect(recovered).toEqual([])
        expect(shown()).toEqual(['General'])
    })
})

describe('useSessionTabs when its key changes', () => {
    it('never writes the tabs of one key under another', async () => {
        keep('foreman:w1', kept(thread(1)))
        keep('foreman:w2', kept(thread(2), thread(3)))
        await show('foreman:w1')
        await show('foreman:w2')
        expect(shown()).toEqual(['General', 'Thread 2', 'Thread 3'])
        expect(storedTitles('foreman:w1')).toEqual(['Thread 1'])
        expect(storedTitles('foreman:w2')).toEqual(['Thread 2', 'Thread 3'])
    })

    it('neither reads nor writes the storage while the key is not the real one', async () => {
        keep('foreman:none', kept(thread(9)))
        keep('foreman:w1', kept(thread(1)))
        await show('foreman:w1')
        await show('foreman:none', false)
        expect(shown()).toEqual(['General'])
        expect(storedTitles('foreman:none')).toEqual(['Thread 9'])
        await show('foreman:w1')
        expect(shown()).toEqual(['General', 'Thread 1'])
        expect(storedTitles('foreman:w1')).toEqual(['Thread 1'])
    })
})

describe('useSessionTabs when the hub names a conversation', () => {
    let tabs: SessionTabs

    function Host({ onTabs }: { onTabs: (current: SessionTabs) => void }) {
        const current = useSessionTabs('agent-1')
        useEffect(() => {
            onTabs(current)
        })
        return null
    }

    beforeEach(async () => {
        await act(async () => {
            root = createRoot(container)
            root.render(createElement(Host, { onTabs: current => (tabs = current) }))
        })
        act(() => tabs.createNew())
    })

    const titles = () => tabs.tabs.map(tab => tab.title)
    const learnId = (index: number, sessionId: string) => act(() => tabs.updateTabByUid(tabs.tabs[index].uid, sessionId))
    const hearTitle = (sessionId: string, title: string) => act(() => tabs.updateTabTitle(sessionId, title))

    it('gives the tab a title written before it knew its conversation (RER-1930)', () => {
        hearTitle('session-1', 'Quick question, is there')
        hearTitle('session-1', 'Slow requests')
        hearTitle('session-2', 'Another conversation')
        learnId(1, 'session-1')
        expect(titles()).toEqual(['General', 'Slow requests'])
    })

    it('gives the tab a title written after it knew its conversation', () => {
        learnId(1, 'session-1')
        expect(titles()).toEqual(['General', 'New conversation'])
        hearTitle('session-1', 'Slow requests')
        expect(titles()).toEqual(['General', 'Slow requests'])
    })

    it('shows the first words of the message until its title is written', () => {
        hearTitle('session-1', 'Quick question, is there')
        learnId(1, 'session-1')
        expect(titles()).toEqual(['General', 'Quick question, is there'])
        hearTitle('session-1', 'Slow requests')
        expect(titles()).toEqual(['General', 'Slow requests'])
    })

    it('keeps the name of General whatever title its row carries', () => {
        hearTitle('general-row', 'Slow requests')
        learnId(0, 'general-row')
        expect(titles()).toEqual(['General', 'New conversation'])
    })
})
