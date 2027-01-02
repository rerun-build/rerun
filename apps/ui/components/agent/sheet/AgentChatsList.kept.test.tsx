// @vitest-environment happy-dom
// Must stay the first import: it registers the mocks the modules imported below are bound to.
import { chip, container, entry, fileThreadAction, folderBook, listAgentSessionsAction, listArchivedAgentSessionsAction, minutesAgo, mountChatsList, places, render, reopen, scrollToTheEnd, titles, unmountChatsList } from './agent-chats-list.harness'
import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import type { SessionHistoryEntry, SessionHistoryPage } from '@rerun/contracts'
import { announceConversationGone } from '@/lib/chat/conversation-gone'
import { AppError } from '@/lib/i18n/action-error'
import { forgetLastKnown } from '@/lib/reads/last-known'

// RER-2150: every opening of the list started over from a skeleton.
describe('AgentChatsList opened again', () => {
    beforeEach(mountChatsList)
    afterEach(unmountChatsList)

    const page = (...entries: SessionHistoryEntry[]): SessionHistoryPage => ({ entries, before: null })
    const two = () => page(entry('t1', minutesAgo(1)), entry('t2', minutesAgo(2)))
    const openedOn = async (first: SessionHistoryPage) => {
        listAgentSessionsAction.mockResolvedValueOnce(first)
        await render()
    }
    // The next newest page, answered when the test says so.
    const held = () => {
        let answer: (read: SessionHistoryPage) => void = () => {}
        listAgentSessionsAction.mockReturnValueOnce(new Promise(resolve => (answer = resolve)))
        return (read: SessionHistoryPage) => act(async () => answer(read))
    }
    const skeletons = () => container.querySelectorAll('[data-slot="skeleton"]').length

    it('shows what it last held at once, then what it reads', async () => {
        await openedOn(two())
        const answer = held()
        await reopen()
        expect(titles()).toEqual(['t1 title', 't2 title'])
        expect(chip('Chats').textContent).toBe('Chats2')

        await answer(page(entry('t3', minutesAgo(0)), entry('t1', minutesAgo(1))))
        expect(titles()).toEqual(['t3 title', 't1 title'])
    })

    it('leaves the older pages alone until the newest one is read again', async () => {
        await openedOn({ ...two(), before: minutesAgo(2) })
        const answer = held()
        await reopen()
        await scrollToTheEnd()
        expect(listAgentSessionsAction).toHaveBeenCalledTimes(2)

        await answer({ ...two(), before: minutesAgo(2) })
        listAgentSessionsAction.mockResolvedValueOnce(page(entry('t9', minutesAgo(9))))
        await scrollToTheEnd()
        expect(listAgentSessionsAction).toHaveBeenLastCalledWith('a', 'chats', minutesAgo(2), { folder: 'none' })
        expect(titles()).toEqual(['t1 title', 't2 title', 't9 title'])
    })

    it('does not bring back a conversation archived meanwhile', async () => {
        await openedOn(two())
        await act(async () => container.querySelector<HTMLButtonElement>('button[aria-label="Archive t1 title"]')!.click())
        held()
        await reopen()
        expect(titles()).toEqual(['t2 title'])
    })

    it('does not bring back a conversation deleted from its tab', async () => {
        await openedOn(two())
        announceConversationGone('t1')
        held()
        await reopen()
        expect(titles()).toEqual(['t2 title'])
    })

    it('takes a conversation deleted from its tab out of the open list, and out of the page read before', async () => {
        await openedOn(two())
        const answer = held()
        await reopen()
        await act(async () => announceConversationGone('t1'))
        expect(titles()).toEqual(['t2 title'])

        await answer(two())
        expect(titles()).toEqual(['t2 title'])
        held()
        await reopen()
        expect(titles()).toEqual(['t2 title'])
    })

    it('keeps a conversation filed while the list is read again out of its place', async () => {
        folderBook.current = { folders: [{ id: 'f1', name: 'Clients', parentId: null, count: 0, conversationIds: [] }], available: true }
        await openedOn(two())
        const answer = held()
        await reopen()
        const press = (target: Element, event: Event) => act(async () => void target.dispatchEvent(event))
        const item = (label: string) => [...document.querySelectorAll<HTMLElement>('[role="menuitem"], [role="menuitemcheckbox"]')].find(node => node.textContent?.includes(label))!
        await press(container.querySelector('button[aria-label="More for t1 title"]')!, new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerType: 'mouse' }))
        await press(item('Move to folder'), new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))
        await act(async () => item('Clients').click())
        expect(fileThreadAction).toHaveBeenCalledWith('a', 't1', 'f1')

        await answer(two())
        expect(titles()).toEqual(['t2 title'])
    })

    it('stays on what it held when the read fails, and lets go of it when the hub refuses', async () => {
        await openedOn(two())
        listAgentSessionsAction.mockRejectedValueOnce(new Error('engine down'))
        await reopen()
        expect(titles()).toEqual(['t1 title', 't2 title'])

        listAgentSessionsAction.mockRejectedValueOnce(new AppError('coworkerNotFound'))
        await reopen()
        expect(titles()).toEqual([])
    })

    const tryAgain = () => [...container.querySelectorAll('button')].find(button => button.textContent === 'Try again')

    it('says under what it held that the read failed, and reads it again on demand', async () => {
        await openedOn(two())
        listAgentSessionsAction.mockRejectedValueOnce(new Error('engine down'))
        await reopen()
        expect(titles()).toEqual(['t1 title', 't2 title'])
        expect(container.textContent).toContain('Could not load this')

        listAgentSessionsAction.mockResolvedValueOnce(page(entry('t3', minutesAgo(0))))
        await act(async () => tryAgain()!.click())
        expect(titles()).toEqual(['t3 title'])
        expect(container.textContent).not.toContain('Could not load this')
    })

    it('does not call a place empty when it could not be read again', async () => {
        await openedOn(page())
        const empty = 'No chat yet.'
        expect(container.textContent).toContain(empty)
        listAgentSessionsAction.mockRejectedValueOnce(new Error('engine down'))
        await reopen()
        expect(container.textContent).not.toContain(empty)
        expect(tryAgain()).toBeTruthy()
    })

    it('keeps the counts and the archived ones when only they fail', async () => {
        listArchivedAgentSessionsAction.mockResolvedValueOnce(page({ ...entry('old', minutesAgo(50)), archivedAt: minutesAgo(40) }) as never)
        places.current = { chats: 7, fromCoworkers: 1, routines: [] }
        await openedOn({ ...two(), before: minutesAgo(2) })
        expect(chip('Chats').textContent).toBe('Chats7')
        listArchivedAgentSessionsAction.mockRejectedValueOnce(new Error('database down'))
        held()
        await reopen()
        expect(chip('Chats').textContent).toBe('Chats7')
        expect(chip('Archived')).toBeTruthy()
    })

    it('starts over once the account is left', async () => {
        await openedOn(two())
        forgetLastKnown()
        held()
        await reopen()
        expect(titles()).toEqual([])
        expect(skeletons()).toBeGreaterThan(0)
    })
})
