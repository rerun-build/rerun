// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/desktop-shell/client', () => ({ desktopShell: () => null }))
vi.mock('@/lib/desktop-shell/attention', () => ({ pageAttention: () => 'focused' }))

const { answerPushesOf, showBrowserNotification } = await import('./browser')

const showNotification = vi.fn()
const PageNotification = vi.fn()
let workerListener: ((event: { data: unknown; ports: { postMessage: (value: unknown) => void }[] }) => void) | null = null

function install({ worker }: { worker: boolean }) {
    Object.defineProperty(navigator, 'serviceWorker', {
        configurable: true,
        value: {
            getRegistration: async () => (worker ? { active: {}, showNotification } : undefined),
            addEventListener: (_type: string, listener: typeof workerListener) => (workerListener = listener),
        },
    })
    vi.stubGlobal('Notification', Object.assign(PageNotification, { permission: 'granted' }))
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' })
}

describe('showBrowserNotification', () => {
    beforeEach(() => {
        showNotification.mockReset().mockResolvedValue(undefined)
        PageNotification.mockReset()
    })

    afterEach(() => {
        vi.unstubAllGlobals()
    })

    it('goes through the service worker, under the tag a push of the same notification takes, and hands its click back', async () => {
        install({ worker: true })
        const onClick = vi.fn()
        showBrowserNotification({ title: 'Scout', body: 'Which list first?', tag: 'notif-1', onClick, url: 'https://app.rerun.build/?notification=notif-1' })
        await vi.waitFor(() => expect(showNotification).toHaveBeenCalled())
        expect(showNotification).toHaveBeenCalledWith('Scout', { body: 'Which list first?', tag: 'notif-1', icon: '/icon-192.png', data: { clickId: 'notif-1', url: 'https://app.rerun.build/?notification=notif-1' } })
        expect(PageNotification).not.toHaveBeenCalled()

        const reply = vi.fn()
        workerListener?.({ data: { type: 'rerun:notification-click', id: 'notif-1' }, ports: [{ postMessage: reply }] })
        expect(reply).toHaveBeenCalledWith(true)
        expect(onClick).not.toHaveBeenCalled()

        workerListener?.({ data: { type: 'rerun:notification-open', id: 'notif-1' }, ports: [] })
        expect(onClick).toHaveBeenCalledTimes(1)

        workerListener?.({ data: { type: 'rerun:notification-click', id: 'notif-1' }, ports: [{ postMessage: reply }] })
        expect(reply).toHaveBeenLastCalledWith(false)
        workerListener?.({ data: { type: 'rerun:notification-open', id: 'notif-1' }, ports: [] })
        expect(onClick).toHaveBeenCalledTimes(1)
    })

    it('falls back on a page notification without a service worker', async () => {
        install({ worker: false })
        showBrowserNotification({ title: 'Scout', tag: 'notif-2' })
        await vi.waitFor(() => expect(PageNotification).toHaveBeenCalledWith('Scout', { body: undefined, tag: 'notif-2', icon: '/icon-192.png' }))
    })

    it('stays quiet while the tab is on screen', async () => {
        install({ worker: true })
        Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' })
        showBrowserNotification({ title: 'Scout', tag: 'notif-3' })
        await new Promise(resolve => setTimeout(resolve, 0))
        expect(showNotification).not.toHaveBeenCalled()
        expect(PageNotification).not.toHaveBeenCalled()
    })

    it('leaves a push to its toast only while this tab shows the board of its workspace on screen', () => {
        install({ worker: true })
        const stop = answerPushesOf(7)
        const ask = (workspaceId: number) => {
            const reply = vi.fn()
            workerListener?.({ data: { type: 'rerun:push-shown-here', workspaceId }, ports: [{ postMessage: reply }] })
            return reply.mock.calls[0]?.[0]
        }
        expect(ask(7)).toBe(false)
        Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' })
        expect(ask(7)).toBe(true)
        expect(ask(8)).toBe(false)
        stop()
        expect(ask(7)).toBe(false)
    })
})
