// @vitest-environment happy-dom
// Must stay the first import: it registers the mocks the modules imported below are bound to.
import { archiveConversationsAction, chip, container, deleteConversationsAction, entry, listAgentSessionsAction, listArchivedAgentSessionsAction, listFinishedThreadsAction, minutesAgo, mountChatsList, onSelect, onThreadGone, render, restoreConversationsAction, titles, toastError, UNFILED, unmountChatsList } from './agent-chats-list.harness'
import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

describe('AgentChatsList', () => {
    beforeEach(mountChatsList)
    afterEach(unmountChatsList)

    // RER-1520: several threads archived or deleted in one go.
    describe('with threads ticked', () => {
        const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString()
        const box = (title: string) => container.querySelector<HTMLButtonElement>(`button[role="checkbox"][aria-label="Select ${title}"]`)!
        const shiftClick = (element: Element) => element.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, shiftKey: true }))
        const bar = () => container.querySelector('[role="toolbar"]')
        const four = () => ({ entries: ['t1', 't2', 't3', 't4'].map((id, index) => entry(id, minutesAgo(index + 1))), before: null })

        it('rises a bar once one is ticked: a click then ticks a row, Shift ticks the range, and Archive sends them at once', async () => {
            listAgentSessionsAction.mockResolvedValueOnce(four())
            await render()
            expect(bar()).toBeNull()

            await act(async () => box('t1 title').click())
            expect(bar()?.getAttribute('aria-label')).toBe('1 selected')

            const t2 = [...container.querySelectorAll('button')].find(button => button.textContent?.includes('t2 title'))!
            await act(async () => t2.click())
            expect(onSelect).not.toHaveBeenCalled()
            await act(async () => shiftClick(box('t4 title')))
            expect(bar()?.getAttribute('aria-label')).toBe('4 selected')

            await act(async () => chip('Archive').click())

            expect(archiveConversationsAction).toHaveBeenCalledWith(['t1', 't2', 't3', 't4'].map(conversationId => ({ conversationId })))
            expect(titles()).toEqual([])
            expect(onThreadGone.mock.calls.map(([id]) => id)).toEqual(['t1', 't2', 't3', 't4'])
            expect(bar()).toBeNull()
            expect(container.textContent).toContain('4 conversations archived')

            await act(async () => chip('Undo').click())
            expect(restoreConversationsAction).toHaveBeenCalledTimes(1)
            expect(titles()).toEqual(['t1 title', 't2 title', 't3 title', 't4 title'])
        })

        it('keeps the threads it archived out of the list once Archived is read again, and reads again after Undo', async () => {
            listAgentSessionsAction.mockResolvedValueOnce(four())
            await render()
            const reads = listArchivedAgentSessionsAction.mock.calls.length
            const archivedPage = (ids: string[]) => ({ entries: ids.map(id => ({ ...entry(id, minutesAgo(0)), archivedAt: minutesAgo(0) })), total: ids.length })

            // Read again after the archive, Archived now holds them while the page of the list still does.
            listArchivedAgentSessionsAction.mockResolvedValueOnce(archivedPage(['t1', 't2']))
            await act(async () => box('t1 title').click())
            await act(async () => box('t2 title').click())
            await act(async () => chip('Archive').click())

            expect(listArchivedAgentSessionsAction).toHaveBeenCalledTimes(reads + 1)
            expect(titles()).toEqual(['t3 title', 't4 title'])
            expect(chip('Archived').textContent).toBe('Archived2')

            listArchivedAgentSessionsAction.mockResolvedValueOnce({ entries: [], total: 0 })
            await act(async () => chip('Undo').click())

            expect(listArchivedAgentSessionsAction).toHaveBeenCalledTimes(reads + 2)
            expect(titles()).toEqual(['t1 title', 't2 title', 't3 title', 't4 title'])
            expect(container.textContent).not.toContain('Archived2')
        })

        it('ticks every thread shown from the box on top, and clears them from the bar', async () => {
            listAgentSessionsAction.mockResolvedValueOnce(four())
            await render()
            await act(async () => box('t3 title').click())
            await act(async () => container.querySelector<HTMLButtonElement>('button[role="checkbox"][aria-label="Select all"]')!.click())
            expect(bar()?.getAttribute('aria-label')).toBe('4 selected')

            await act(async () => container.querySelector<HTMLButtonElement>('button[aria-label="Clear selection"]')!.click())
            expect(bar()).toBeNull()
        })

        it('ticks the finished threads older than the period, the ones the list has not loaded included', async () => {
            const running = { ...entry('busy', daysAgo(50)), status: 'working' as const }
            listAgentSessionsAction.mockResolvedValueOnce({ entries: [entry('t1', daysAgo(1))], before: daysAgo(1) })
            listFinishedThreadsAction.mockResolvedValue([entry('week', daysAgo(10)), entry('month', daysAgo(40)), entry('quarter', daysAgo(100)), running])
            await render()
            await act(async () => box('t1 title').click())
            expect(listFinishedThreadsAction).toHaveBeenCalledWith('a', 'chats', UNFILED, 7)

            const trigger = [...container.querySelectorAll('button')].find(button => button.textContent === 'Select older than')!
            await act(async () => trigger.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })))
            const item = (label: string) => [...document.querySelectorAll('[role="menuitem"]')].find(node => node.textContent?.startsWith(label))!
            expect(['1 week', '1 month', '3 months'].map(label => item(label).textContent)).toEqual(['1 week3', '1 month2', '3 months1'])

            await act(async () => (item('1 month') as HTMLElement).click())
            expect(bar()?.getAttribute('aria-label')).toBe('2 selected')

            await act(async () => chip('Archive').click())
            expect(archiveConversationsAction).toHaveBeenCalledWith([{ conversationId: 'month' }, { conversationId: 'quarter' }])
        })

        it('puts back only the thread the hub refused, and says why', async () => {
            listAgentSessionsAction.mockResolvedValueOnce(four())
            archiveConversationsAction.mockResolvedValueOnce([
                { ok: true, conversationId: 't1' },
                { ok: false, error: 'The machine did not answer.', conversationId: 't2' },
            ])
            await render()
            await act(async () => box('t1 title').click())
            await act(async () => box('t2 title').click())
            await act(async () => chip('Archive').click())

            expect(titles()).toEqual(['t2 title', 't3 title', 't4 title'])
            expect(onThreadGone.mock.calls.map(([id]) => id)).toEqual(['t1'])
            expect(toastError).toHaveBeenCalledWith('The machine did not answer.')
            expect(container.textContent).toContain('1 conversation archived')
        })

        it('deletes them once confirmed, an unopened thread from another coworker by its session', async () => {
            const unopened = { ...entry('x', minutesAgo(5)), id: null }
            listAgentSessionsAction.mockResolvedValueOnce({ entries: [entry('t1', minutesAgo(1)), unopened], before: null })
            await render()
            await act(async () => box('t1 title').click())
            await act(async () => box('x title').click())
            await act(async () => container.querySelector<HTMLButtonElement>('button[aria-label="Delete"]')!.click())

            expect(deleteConversationsAction).toHaveBeenCalledWith([{ conversationId: 't1' }, { agentId: 'a', sessionId: 'engine-x', title: 'x title' }])
            expect(onThreadGone.mock.calls.map(([id]) => id)).toEqual(['t1', 'adopted-engine-x'])
            expect(container.textContent).toContain('2 conversations deleted')
        })

        it('clears the selection on another place', async () => {
            listAgentSessionsAction.mockResolvedValueOnce(four())
            listAgentSessionsAction.mockResolvedValueOnce({ entries: [], before: null })
            await render()
            await act(async () => box('t1 title').click())
            await act(async () => chip('Daily digest').click())
            expect(bar()).toBeNull()
        })
    })
})
