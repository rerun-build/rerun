// @vitest-environment happy-dom
// Must stay the first import: it registers the mocks the modules imported below are bound to.
import { chip, container, createThreadFolderAction, entry, fileThreadAction, folderBook, listAgentSessionsAction, minutesAgo, mountChatsList, render, titles, toastError, unmountChatsList } from './agent-chats-list.harness'
import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { ThreadFolder } from '@rerun/contracts'

describe('AgentChatsList', () => {
    beforeEach(mountChatsList)
    afterEach(unmountChatsList)

    // RER-1643: the conversations of a coworker sorted into folders.
    describe('with folders', () => {
        const folder = (id: string, name: string, count: number, parentId: string | null = null): ThreadFolder => ({ id, name, parentId, count, conversationIds: [] })
        const menuItem = (label: string) => [...document.querySelectorAll('[role="menuitem"], [role="menuitemcheckbox"]')].find(item => item.textContent?.includes(label)) as HTMLElement
        const openRowMenu = async (title: string) => {
            const trigger = container.querySelector(`button[aria-label="More for ${title}"]`) as HTMLButtonElement
            await act(async () => {
                trigger.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerType: 'mouse' }))
            })
        }
        const openSubMenu = async (label: string) => {
            await act(async () => {
                menuItem(label).dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))
            })
        }

        it('lists no folder and reads no place apart when the engine keeps none', async () => {
            listAgentSessionsAction.mockResolvedValue({ entries: [entry('t1', minutesAgo(1))], before: null })
            await render()

            expect(container.textContent).not.toContain('Folders')
            expect(container.querySelector('button[aria-label="More for t1 title"]')).not.toBeNull()
        })

        it('files a conversation from its menu: it leaves Chats at once, and the folder counts it', async () => {
            folderBook.current = { folders: [folder('f1', 'Clients', 0), folder('f2', 'Acme', 1, 'f1')], available: true }
            listAgentSessionsAction.mockResolvedValue({ entries: [entry('t1', minutesAgo(1)), entry('t2', minutesAgo(2))], before: null })
            await render()
            expect(container.textContent).toContain('Folders')

            await openRowMenu('t1 title')
            await openSubMenu('Move to folder')
            await act(async () => menuItem('Acme').click())

            expect(fileThreadAction).toHaveBeenCalledWith('a', 't1', 'f2')
            expect(titles()).toEqual(['t2 title'])
        })

        it('puts the conversation back when the hub refuses to file it', async () => {
            folderBook.current = { folders: [folder('f1', 'Clients', 0)], available: true }
            listAgentSessionsAction.mockResolvedValue({ entries: [entry('t1', minutesAgo(1))], before: null })
            fileThreadAction.mockResolvedValueOnce({ ok: false, error: 'Update the machine of this workspace to sort conversations into folders.' })
            await render()

            await openRowMenu('t1 title')
            await openSubMenu('Move to folder')
            await act(async () => menuItem('Clients').click())

            expect(titles()).toEqual(['t1 title'])
            expect(toastError).toHaveBeenCalledWith('Update the machine of this workspace to sort conversations into folders.')
        })

        it('opens a folder on its own conversations, and says so when it holds none', async () => {
            folderBook.current = { folders: [folder('f1', 'Clients', 1), folder('f2', 'Personal', 0)], available: true }
            listAgentSessionsAction.mockImplementation(async (_agentId, _filter, _before, options) => ({ entries: options?.folder === 'f1' ? [{ ...entry('filed', minutesAgo(1)), folderId: 'f1' }] : [entry('t1', minutesAgo(1))], before: null }))
            await render()

            await act(async () => chip('Clients').click())
            expect(listAgentSessionsAction).toHaveBeenLastCalledWith('a', 'all', undefined, { folder: 'f1' })
            expect(titles()).toEqual(['filed title'])

            await act(async () => chip('Personal').click())
            expect(container.textContent).toContain('Empty folder')
        })

        it('files the conversation in the folder its menu asked for, once named', async () => {
            folderBook.current = { folders: [], available: true }
            listAgentSessionsAction.mockResolvedValue({ entries: [entry('t1', minutesAgo(1))], before: null })
            createThreadFolderAction.mockResolvedValueOnce({ ok: true, folder: folder('f9', 'Clients', 0) })
            await render()

            await openRowMenu('t1 title')
            await openSubMenu('Move to folder')
            await act(async () => menuItem('New folder').click())
            // The field opens once the menu has closed, which Radix reports on a later tick.
            await act(() => new Promise(resolve => setTimeout(resolve, 20)))
            const field = container.querySelector('input[aria-label="Folder name"]') as HTMLInputElement
            await act(async () => {
                const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
                setValue.call(field, 'Clients')
                field.dispatchEvent(new Event('input', { bubbles: true }))
            })
            await act(async () => field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })))

            expect(createThreadFolderAction).toHaveBeenCalledWith('a', 'Clients', null)
            expect(fileThreadAction).toHaveBeenCalledWith('a', 't1', 'f9')
        })

        it('knows which folder a conversation found by a search sits in, and takes it out from there', async () => {
            folderBook.current = { folders: [{ ...folder('f1', 'Clients', 1), conversationIds: ['filed'] }], available: true }
            // A search does not ask where its threads are filed: its entries say no folder.
            listAgentSessionsAction.mockImplementation(async (_agentId, _filter, _before, options) => ({ entries: options?.query ? [entry('filed', minutesAgo(1))] : [entry('t1', minutesAgo(1))], before: null }))
            await render()

            await act(async () => container.querySelector<HTMLButtonElement>('button[aria-label="Search conversations"]')!.click())
            const field = container.querySelector<HTMLInputElement>('input[aria-label="Search conversations"]')!
            await act(async () => {
                const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
                setValue.call(field, 'filed')
                field.dispatchEvent(new Event('input', { bubbles: true }))
            })
            await act(async () => new Promise(resolve => setTimeout(resolve, 300)))
            expect(titles()).toEqual(['filed title'])

            await openRowMenu('filed title')
            await openSubMenu('Move to folder')
            expect(menuItem('Clients').getAttribute('aria-checked')).toBe('true')
            await act(async () => menuItem('Take out of folder').click())

            expect(fileThreadAction).toHaveBeenCalledWith('a', 'filed', null)
        })
    })
})
