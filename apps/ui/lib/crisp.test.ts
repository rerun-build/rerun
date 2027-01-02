import { afterEach, describe, expect, it, vi } from 'vitest'

import { deletedAccountEmailFor } from './auth/placeholder-email'
import { openCrisp, resetCrisp, sendToCrisp, SUPPORT_REOPEN_KEY } from './crisp'

function stubCrisp(extra: Record<string, unknown> = {}, title = 'Dashboard') {
    const pushed: unknown[][] = []
    vi.stubGlobal('document', { title })
    vi.stubGlobal('window', { $crisp: { push: (command: unknown[]) => pushed.push(command) }, ...extra })
    return pushed
}

afterEach(() => vi.unstubAllGlobals())

describe('crisp identity', () => {
    it('tells Crisp the address of an email account', () => {
        const pushed = stubCrisp()
        openCrisp('ada@rerun.build')
        expect(pushed).toEqual([
            ['set', 'user:email', ['ada@rerun.build']],
            ['do', 'chat:show'],
            ['do', 'chat:open'],
        ])
    })

    it('tells Crisp the number of a phone account, never its placeholder address', () => {
        const pushed = stubCrisp()
        openCrisp('33612345678@phone.rerun.build')
        expect(pushed).toEqual([
            ['set', 'user:phone', ['+33612345678']],
            ['do', 'chat:show'],
            ['do', 'chat:open'],
        ])
    })

    it('tells Crisp nothing about a deleted or unknown account', () => {
        const pushed = stubCrisp()
        openCrisp(deletedAccountEmailFor('3f4e7b94-0000-4000-8000-000000000001'))
        openCrisp(null)
        expect(pushed.filter(([verb]) => verb === 'set')).toEqual([])
    })

    it('sends the message under the number of a phone account', () => {
        const pushed = stubCrisp()
        sendToCrisp({ email: '33612345678@phone.rerun.build', workspaceId: 7, text: 'Stuck on the card' })
        expect(pushed.slice(0, 3)).toEqual([
            ['set', 'user:phone', ['+33612345678']],
            [
                'set',
                'session:data',
                [
                    [
                        ['workspace_id', '7'],
                        ['source', 'foreman'],
                    ],
                ],
            ],
            ['do', 'message:send', ['text', 'Stuck on the card']],
        ])
        expect(pushed.some(([, key]) => key === 'user:email')).toBe(false)
    })
})

describe('crisp reset', () => {
    it('forgets the account key, then opens a fresh conversation', () => {
        const pushed = stubCrisp({ CRISP_TOKEN_ID: '0b6c1f3e-5a2d-4c8e-9f17-3d2a6b8e4c51' })
        resetCrisp()
        expect((window as { CRISP_TOKEN_ID?: string | null }).CRISP_TOKEN_ID).toBeNull()
        expect(pushed).toEqual([['do', 'session:reset']])
    })

    it('takes the unread count of the account that leaves off the title, and nothing else (RER-2163)', () => {
        for (const [title, left] of [
            ['💬2 - Dashboard', 'Dashboard'],
            ['💬2 - (3) Dashboard', '(3) Dashboard'],
            ['(3) Dashboard', '(3) Dashboard'],
        ]) {
            const pushed = stubCrisp({}, title)
            resetCrisp()
            expect(document.title).toBe(left)
            expect(pushed).toEqual([['do', 'session:reset']])
        }
    })

    it('does nothing where the widget never loaded', () => {
        vi.stubGlobal('window', {})
        expect(() => resetCrisp()).not.toThrow()
        expect((window as { CRISP_TOKEN_ID?: string | null }).CRISP_TOKEN_ID).toBeUndefined()
    })
})

describe('a chat Crisp took off the page (RER-1200)', () => {
    afterEach(() => vi.useRealTimers())

    function stubLoadedCrisp({ chatbox }: { chatbox: boolean }) {
        const pushed: unknown[][] = []
        const reload = vi.fn()
        const stored = new Map<string, string>()
        const page = { chatbox }
        vi.stubGlobal('window', { $crisp: { is: () => false, push: (command: unknown[]) => pushed.push(command) }, location: { reload } })
        vi.stubGlobal('document', { querySelector: (selector: string) => (page.chatbox && selector === '#crisp-chatbox' ? {} : null) })
        vi.stubGlobal('sessionStorage', { setItem: (key: string, value: string) => stored.set(key, value) })
        return { pushed, reload, stored, showChatbox: () => (page.chatbox = true) }
    }

    it('reloads the page to bring the chat back, and leaves who writes for the page to tell Crisp', () => {
        vi.useFakeTimers()
        const crisp = stubLoadedCrisp({ chatbox: false })
        openCrisp('ada@rerun.build')
        vi.advanceTimersByTime(1999)
        expect(crisp.reload).not.toHaveBeenCalled()
        vi.advanceTimersByTime(1)
        expect(crisp.reload).toHaveBeenCalledOnce()
        expect(JSON.parse(crisp.stored.get(SUPPORT_REOPEN_KEY)!)).toEqual([['set', 'user:email', ['ada@rerun.build']]])
        expect(crisp.pushed).toEqual([])
    })

    it('leaves the number of a phone account for the reloaded page', () => {
        vi.useFakeTimers()
        const crisp = stubLoadedCrisp({ chatbox: false })
        openCrisp('33612345678@phone.rerun.build')
        vi.advanceTimersByTime(2000)
        expect(JSON.parse(crisp.stored.get(SUPPORT_REOPEN_KEY)!)).toEqual([['set', 'user:phone', ['+33612345678']]])
    })

    it('opens the chat in place when Crisp puts it back on the page meanwhile', () => {
        vi.useFakeTimers()
        const crisp = stubLoadedCrisp({ chatbox: false })
        openCrisp('ada@rerun.build')
        vi.advanceTimersByTime(500)
        crisp.showChatbox()
        vi.advanceTimersByTime(1500)
        expect(crisp.reload).not.toHaveBeenCalled()
        expect(crisp.stored.size).toBe(0)
        expect(crisp.pushed).toEqual([
            ['set', 'user:email', ['ada@rerun.build']],
            ['do', 'chat:show'],
            ['do', 'chat:open'],
        ])
    })

    it('opens the chat in place while Crisp keeps it on the page', () => {
        const crisp = stubLoadedCrisp({ chatbox: true })
        openCrisp('ada@rerun.build')
        expect(crisp.reload).not.toHaveBeenCalled()
        expect(crisp.pushed).toEqual([
            ['set', 'user:email', ['ada@rerun.build']],
            ['do', 'chat:show'],
            ['do', 'chat:open'],
        ])
    })

    it('queues the chat while Crisp is still loading', () => {
        const pushed = stubCrisp({ location: { reload: () => expect.fail('reloaded a page whose Crisp is still loading') } })
        vi.stubGlobal('document', { querySelector: () => null })
        openCrisp(null)
        expect(pushed).toEqual([
            ['do', 'chat:show'],
            ['do', 'chat:open'],
        ])
    })
})
