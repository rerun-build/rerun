// @vitest-environment happy-dom
// Must stay the first import: it registers the mocks the modules imported below are bound to.
import { adoptEngineSessionAction, archiveConversationAction, attention, chip, container, entry, listAgentSessionsAction, listAgentThreadPlacesAction, markUnread, minutesAgo, mountChatsList, onSelect, onThreadGone, places, render, restoreConversationAction, scrollToTheEnd, serveActionsOneByOne, titles, toastError, UNFILED, unmountChatsList, unseen } from './agent-chats-list.harness'
import { act, createElement } from 'react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { SessionHistoryPage } from '@rerun/contracts'

describe('AgentChatsList', () => {
    beforeEach(mountChatsList)
    afterEach(unmountChatsList)

    const notOpened = () => [...container.querySelectorAll('[role="img"][aria-label="Not opened yet"]')].map(dot => dot.closest('button')?.querySelector('span.truncate')?.textContent)

    // RER-927: the threads its coworker's number counts are the ones marked, and none under « Only when I am needed ».
    it('marks the threads its coworker\'s number counts', async () => {
        unseen.runs = [{ session_id: 't1', agent_id: 'a' }]
        listAgentSessionsAction.mockResolvedValue({ entries: [entry('t1', minutesAgo(1)), entry('t2', minutesAgo(2))], before: null })
        await render()

        expect(notOpened()).toEqual(['t1 title'])
        const weightOf = (title: string) => [...container.querySelectorAll('button span.truncate.text-sm')].find(node => node.textContent === title)?.className
        expect(weightOf('t1 title')).toContain('font-semibold')
        expect(weightOf('t2 title')).toContain('font-medium')
    })

    it('marks none under « Only when I am needed »', async () => {
        unseen.runs = [{ session_id: 't1', agent_id: 'a' }]
        unseen.prefs = { version: 2, scope: 'needed' }
        listAgentSessionsAction.mockResolvedValue({ entries: [entry('t1', minutesAgo(1)), entry('t2', minutesAgo(2))], before: null })
        await render()

        expect(notOpened()).toEqual([])
    })

    // RER-2150: each read of the list waited for the one before it, 13 s for a place opened on a slow hub.
    it('shows the place opened without waiting for the other reads of the list', async () => {
        serveActionsOneByOne()
        listAgentThreadPlacesAction.mockReturnValue(new Promise(() => {}))
        listAgentSessionsAction.mockImplementation(async (_agentId, filter) => ({ entries: filter === 'coworkers' ? [{ ...entry('asked', minutesAgo(1)), source: 'agent' as const }] : [entry('t1', minutesAgo(1))], before: null }))
        await render()
        expect(titles()).toEqual(['t1 title'])

        await act(async () => chip('From coworkers').click())
        expect(titles()).toEqual(['asked title'])
    })

    describe('« Mark as unread » in the menu of a row', () => {
        const entryOf = async (title: string) => {
            await act(async () => void container.querySelector<HTMLButtonElement>(`button[aria-label="More for ${title}"]`)!.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 })))
            return [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find(item => item.textContent === 'Mark as unread')!
        }

        it('marks the thread, and says so only when it failed', async () => {
            listAgentSessionsAction.mockResolvedValue({ entries: [entry('t1', minutesAgo(1))], before: null })
            await render()
            const marking = await entryOf('t1 title')
            await act(async () => marking.click())
            expect(markUnread).toHaveBeenCalledWith('t1')
            expect(toastError).not.toHaveBeenCalled()

            markUnread.mockResolvedValue(false)
            const failing = await entryOf('t1 title')
            await act(async () => failing.click())
            expect(toastError).toHaveBeenCalledWith("Couldn't mark it as unread. Try again.")
        })

        it('is greyed on a thread already unread, and on one with no conversation yet', async () => {
            unseen.runs = [{ session_id: 't1', agent_id: 'a' }]
            listAgentSessionsAction.mockResolvedValue({ entries: [entry('t1', minutesAgo(1)), { ...entry('t2', minutesAgo(2)), id: null }], before: null })
            await render()
            expect((await entryOf('t1 title')).hasAttribute('data-disabled')).toBe(true)
            await act(async () => void document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })))
            expect((await entryOf('t2 title')).hasAttribute('data-disabled')).toBe(true)
        })
    })

    it('archives a thread in one click: it folds into Archived, its tab closes, and Undo brings it back', async () => {
        listAgentSessionsAction.mockResolvedValueOnce({ entries: [entry('t1', minutesAgo(1)), entry('t2', minutesAgo(2))], before: null })
        await render()

        await act(async () => container.querySelector<HTMLButtonElement>('button[aria-label="Archive t1 title"]')!.click())

        expect(archiveConversationAction).toHaveBeenCalledWith('t1')
        expect(onThreadGone).toHaveBeenCalledWith('t1')
        expect(titles()).toEqual(['t2 title'])
        expect(chip('Archived').textContent).toBe('Archived1')
        expect(container.textContent).toContain('Conversation archived')

        await act(async () => chip('Undo').click())

        expect(restoreConversationAction).toHaveBeenCalledWith('t1')
        expect(titles()).toEqual(['t1 title', 't2 title'])
        expect(container.textContent).not.toContain('Archived1')
    })

    it('loads the older threads from the cursor as the end of the list comes into view, once each', async () => {
        listAgentSessionsAction.mockResolvedValueOnce({ entries: [entry('t1', minutesAgo(1)), entry('t2', minutesAgo(2))], before: minutesAgo(2) })
        listAgentSessionsAction.mockResolvedValueOnce({ entries: [entry('t2', minutesAgo(2)), entry('t3', minutesAgo(3))], before: null })
        await render()

        await scrollToTheEnd()

        expect(listAgentSessionsAction).toHaveBeenLastCalledWith('a', 'chats', minutesAgo(2), UNFILED)
        expect(titles()).toEqual(['t1 title', 't2 title', 't3 title'])

        await scrollToTheEnd()
        expect(listAgentSessionsAction).toHaveBeenCalledTimes(2)
    })

    it('stops when a page brings nothing new', async () => {
        listAgentSessionsAction.mockResolvedValueOnce({ entries: [entry('t1', minutesAgo(1))], before: minutesAgo(1) })
        listAgentSessionsAction.mockResolvedValueOnce({ entries: [entry('t1', minutesAgo(1))], before: minutesAgo(1) })
        await render()

        await scrollToTheEnd()
        await scrollToTheEnd()

        expect(listAgentSessionsAction).toHaveBeenCalledTimes(2)
    })

    it('drops an older page that arrives after the place changed', async () => {
        let resolveOlder: (page: SessionHistoryPage) => void = () => {}
        listAgentSessionsAction.mockResolvedValueOnce({ entries: [entry('t1', minutesAgo(1))], before: minutesAgo(1) })
        listAgentSessionsAction.mockReturnValueOnce(new Promise(resolve => (resolveOlder = resolve)))
        listAgentSessionsAction.mockResolvedValueOnce({ entries: [{ ...entry('peer', minutesAgo(5)), source: 'agent' }], before: null })
        await render()
        await scrollToTheEnd()

        await act(async () => chip('From coworkers').click())
        await act(async () => resolveOlder({ entries: [{ ...entry('stale', minutesAgo(9)), source: 'agent' }], before: null }))

        expect(listAgentSessionsAction).toHaveBeenLastCalledWith('a', 'coworkers', undefined, UNFILED)
        expect(titles()).toEqual(['peer title'])
    })

    it('keeps From coworkers when none is counted: a conversation left on the engine alone still shows there', async () => {
        places.current = { ...places.current!, fromCoworkers: 0 }
        listAgentSessionsAction.mockResolvedValueOnce({ entries: [entry('t1', minutesAgo(1))], before: null })
        listAgentSessionsAction.mockResolvedValueOnce({ entries: [{ ...entry('peer', minutesAgo(5)), id: null, source: 'agent' }], before: null })
        await render()

        expect(chip('From coworkers').textContent?.trim()).toBe('From coworkers')
        await act(async () => chip('From coworkers').click())

        expect(titles()).toEqual(['peer title'])
    })

    it('offers to try again when an older page fails', async () => {
        listAgentSessionsAction.mockResolvedValueOnce({ entries: [entry('t1', minutesAgo(1))], before: minutesAgo(1) })
        listAgentSessionsAction.mockRejectedValueOnce(new Error('down'))
        listAgentSessionsAction.mockResolvedValueOnce({ entries: [entry('t2', minutesAgo(2))], before: null })
        await render()

        await scrollToTheEnd()
        const retry = [...container.querySelectorAll('button')].find(button => button.textContent === "Couldn't load older conversations. Try again")
        expect(retry).toBeDefined()

        await act(async () => retry!.click())
        await scrollToTheEnd()

        expect(titles()).toEqual(['t1 title', 't2 title'])
    })

    it('opens on Chats, and lists the runs of one routine under its own line, counted', async () => {
        listAgentSessionsAction.mockResolvedValueOnce({ entries: [entry('t1', minutesAgo(1))], before: null })
        const run = { ...entry('r1', minutesAgo(3)), source: 'schedule' as const, automationName: 'Daily digest' }
        listAgentSessionsAction.mockResolvedValueOnce({ entries: [run], before: null })
        await render()

        expect(listAgentSessionsAction).toHaveBeenCalledWith('a', 'chats', undefined, UNFILED)
        expect(chip('Chats').getAttribute('aria-current')).toBe('page')
        expect(chip('Daily digest').textContent).toBe('Daily digest3')

        await act(async () => chip('Daily digest').click())

        expect(listAgentSessionsAction).toHaveBeenLastCalledWith('a', 'automations', undefined, { routine: { name: 'Daily digest', byTitle: false }, folder: 'none' })
        expect(titles()).toEqual(['r1 title'])
        expect(container.textContent).not.toContain('Archived')
    })

    it('opens on Needs you when a request waits, without reading the history', async () => {
        attention.current = [{ id: 'w1', title: 'Which discount?', status: 'awaiting_question' }]
        await render()

        expect(chip('Needs you').getAttribute('aria-current')).toBe('page')
        expect(listAgentSessionsAction).not.toHaveBeenCalled()
    })

    it('searches every thread of the coworker once the typing pauses, and the field closes when left empty', async () => {
        listAgentSessionsAction.mockResolvedValueOnce({ entries: [entry('t1', minutesAgo(1))], before: null })
        listAgentSessionsAction.mockResolvedValueOnce({ entries: [entry('old', minutesAgo(900))], before: null })
        listAgentSessionsAction.mockResolvedValueOnce({ entries: [entry('t1', minutesAgo(1))], before: null })
        await render()

        await act(async () => container.querySelector<HTMLButtonElement>('button[aria-label="Search conversations"]')!.click())
        const field = container.querySelector<HTMLInputElement>('input[aria-label="Search conversations"]')!
        await act(async () => {
            const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
            setValue.call(field, 'old')
            field.dispatchEvent(new Event('input', { bubbles: true }))
        })
        await act(async () => new Promise(resolve => setTimeout(resolve, 300)))

        expect(listAgentSessionsAction).toHaveBeenLastCalledWith('a', 'all', undefined, { query: 'old' })
        expect(titles()).toEqual(['old title'])
        expect(container.querySelector('[aria-current="page"]')).toBeNull()

        await act(async () => field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })))

        expect(container.querySelector('input[aria-label="Search conversations"]')).toBeNull()
        expect(titles()).toEqual(['t1 title'])
    })

    it('says so when a conversation another coworker opened cannot be adopted, and lets it be clicked again', async () => {
        listAgentSessionsAction.mockResolvedValueOnce({ entries: [entry('t1', minutesAgo(1))], before: null })
        listAgentSessionsAction.mockResolvedValueOnce({ entries: [{ ...entry('peer', minutesAgo(5)), id: null, source: 'agent', originAgentId: 'scout', originAgentName: 'Scout' }], before: null })
        adoptEngineSessionAction.mockRejectedValueOnce(new Error('engine unreachable'))
        await render()
        await act(async () => chip('From coworkers').click())
        const row = () => [...container.querySelectorAll('button')].find(button => button.textContent?.includes('peer title'))!

        await act(async () => row().click())

        expect(adoptEngineSessionAction).toHaveBeenCalledWith('a', 'engine-peer', 'peer title')
        expect(onSelect).not.toHaveBeenCalled()
        expect(toastError).toHaveBeenCalledWith('Something went wrong. Please try again.')
        expect(row().disabled).toBe(false)
    })

    // RER-1025: the Chief of Staff's General has no tab of its own, so it sits on top of its chats.
    describe('with a pinned row, as the Chief of Staff', () => {
        const general = createElement('p', { 'data-testid': 'general' }, 'General')
        const pinnedShown = () => container.querySelector('[data-testid="general"]') !== null

        it('shows it on top of Chats, and in place of the line that says there is none', async () => {
            listAgentSessionsAction.mockResolvedValueOnce({ entries: [], before: null })
            await render('all', { pinned: general, labels: { title: 'Conversations', create: 'New conversation' } })

            expect(pinnedShown()).toBe(true)
            expect(container.textContent).not.toContain('No chat yet.')
            expect(container.textContent).toContain('Conversations')
            expect(container.querySelector('button[aria-label="New conversation"]')).not.toBeNull()
        })

        it('leaves it out of a routine and of Needs you', async () => {
            listAgentSessionsAction.mockResolvedValueOnce({ entries: [entry('t1', minutesAgo(1))], before: null })
            listAgentSessionsAction.mockResolvedValueOnce({ entries: [{ ...entry('r1', minutesAgo(3)), source: 'schedule' as const, automationName: 'Daily digest' }], before: null })
            await render('all', { pinned: general })

            expect(titles()).toEqual(['t1 title'])
            expect(pinnedShown()).toBe(true)
            await act(async () => chip('Daily digest').click())
            expect(pinnedShown()).toBe(false)
            await act(async () => chip('Needs you').click())
            expect(pinnedShown()).toBe(false)
        })
    })
})
