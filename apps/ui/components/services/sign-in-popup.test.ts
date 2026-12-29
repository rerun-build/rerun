// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { desktopServiceSignInAvailable } from '@/lib/desktop-shell/service-sign-in'
import { openPendingSignInPopup, redirectPendingSignInPopup } from './sign-in-popup'

vi.mock('@/lib/desktop-shell/service-sign-in', () => ({ desktopServiceSignInAvailable: vi.fn(() => false) }))

const GMAIL = { name: 'Gmail', icon: '/services/gmail.png', category: 'productivity' }
const AUTHORIZE = 'https://provider.test/authorize'

const open = vi.fn()

function fakePopup(overrides: Record<string, unknown> = {}) {
    const kept = new Map<string, string>()
    return {
        closed: false,
        focus: vi.fn(),
        location: { replace: vi.fn() },
        document: { documentElement: { style: {} as Record<string, string> } },
        sessionStorage: { setItem: (key: string, value: string) => kept.set(key, value), removeItem: (key: string) => kept.delete(key), getItem: (key: string) => kept.get(key) ?? null },
        ...overrides,
    }
}

beforeEach(() => {
    open.mockReset()
    vi.stubGlobal('open', open)
    window.open = open
    vi.mocked(desktopServiceSignInAvailable).mockReturnValue(false)
})

afterEach(() => vi.unstubAllGlobals())

describe('openPendingSignInPopup', () => {
    it('opens the window within the click, on the page that names the app', () => {
        const popup = fakePopup()
        open.mockReturnValue(popup)

        expect(openPendingSignInPopup(GMAIL)).toBe(popup)

        expect(open).toHaveBeenCalledExactlyOnceWith('about:blank', 'rerun-sign-in', expect.stringContaining('width=500,height=640'))
        const page = new URL(popup.location.replace.mock.calls[0][0])
        expect(page.origin).toBe(window.location.origin)
        expect(page.pathname).toBe('/app-sign-in')
        expect(Object.fromEntries(page.searchParams)).toEqual(GMAIL)
        expect(JSON.parse(popup.sessionStorage.getItem('rerun-sign-in-service')!)).toEqual(GMAIL)
    })

    it("takes back a window an abandoned sign-in left on a provider's page", () => {
        const popup = fakePopup()
        Object.defineProperty(popup, 'document', {
            get: () => {
                throw new DOMException('Blocked a frame', 'SecurityError')
            },
        })
        open.mockReturnValue(popup)

        expect(openPendingSignInPopup(GMAIL)).toBe(popup)
        expect(popup.location.replace).toHaveBeenCalledOnce()
        expect(popup.focus).toHaveBeenCalledOnce()
    })

    it('gives nothing when the browser blocks the window', () => {
        open.mockReturnValue(null)
        expect(openPendingSignInPopup(GMAIL)).toBeNull()
    })

    it('opens nothing in the desktop app, which signs in through the system browser', () => {
        vi.mocked(desktopServiceSignInAvailable).mockReturnValue(true)
        expect(openPendingSignInPopup(GMAIL)).toBeNull()
        expect(open).not.toHaveBeenCalled()
    })
})

describe('redirectPendingSignInPopup', () => {
    it('sends the open window to the provider without leaving the wait behind it', () => {
        const popup = fakePopup()
        expect(redirectPendingSignInPopup(popup as unknown as Window, AUTHORIZE)).toBe(popup)
        expect(popup.location.replace).toHaveBeenCalledExactlyOnceWith(AUTHORIZE)
        expect(open).not.toHaveBeenCalled()
    })

    it.each([
        ['none was opened', null],
        ['it was closed', fakePopup({ closed: true })],
    ])('opens a window on the provider when %s', (_, pending) => {
        const fresh = fakePopup()
        open.mockReturnValue(fresh)
        expect(redirectPendingSignInPopup(pending as unknown as Window | null, AUTHORIZE)).toBe(fresh)
        expect(open).toHaveBeenCalledExactlyOnceWith(AUTHORIZE, 'rerun-sign-in', expect.any(String))
    })
})
