import { router } from 'expo-router'
import * as WebBrowser from 'expo-web-browser'
import { TurboModuleRegistry } from 'react-native'
import * as Crisp from 'react-native-crisp-chat-sdk'

import { contactSupport, forgetSupportChat, initialsOf, SHEET_CLOSE_MS, signOutClosingSheet } from '@/components/home/account-actions'

jest.mock('expo-web-browser', () => ({ openBrowserAsync: jest.fn() }))
jest.mock('react-native-crisp-chat-sdk', () => ({ configure: jest.fn(), setTokenId: jest.fn(), setUserEmail: jest.fn(), resetSession: jest.fn(), show: jest.fn() }))

declare const __dirname: string
const { readFileSync } = jest.requireActual<{ readFileSync: (path: string, encoding: 'utf8') => string }>('fs')

const crisp = jest.mocked(Crisp)
const openedUrl = () => new URL((WebBrowser.openBrowserAsync as jest.Mock).mock.calls.at(-1)[0])
const withNativeCrisp = (present: boolean) => jest.spyOn(TurboModuleRegistry, 'get').mockImplementation(name => (name === 'NativeCrispModule' && present ? ({} as never) : null))

const TOKEN = '0b6c1f3e-5a2d-4c8e-9f17-3d2a6b8e4c51'

beforeEach(() => jest.clearAllMocks())
afterEach(() => jest.restoreAllMocks())

describe('initialsOf', () => {
    it('takes the first letters of the first two words of the name', () => {
        expect(initialsOf({ id: 'u', email: null, name: 'ada lovelace byron', avatarUrl: null })).toBe('AL')
    })

    it('falls back on the email, and on nothing for an account born from a phone number', () => {
        expect(initialsOf({ id: 'u', email: 'grace@example.com', name: null, avatarUrl: null })).toBe('G')
        expect(initialsOf({ id: 'u', email: null, name: null, avatarUrl: null })).toBeNull()
    })
})

describe('contactSupport, in a build with the Crisp SDK', () => {
    beforeEach(() => withNativeCrisp(true))

    it('opens the native chat on the conversation the account has on the web', async () => {
        await contactSupport({ id: 'u', email: 'ada@example.com', name: null, avatarUrl: null, supportChatToken: TOKEN })

        expect(crisp.configure).toHaveBeenCalledWith('fa9be3a1-b3f1-4813-840f-d6e235a05179')
        expect(crisp.setTokenId).toHaveBeenCalledWith(TOKEN)
        expect(crisp.setUserEmail).toHaveBeenCalledWith('ada@example.com', null)
        expect(crisp.show).toHaveBeenCalledTimes(1)
        expect(crisp.setTokenId.mock.invocationCallOrder[0]).toBeLessThan(crisp.show.mock.invocationCallOrder[0])
        expect(WebBrowser.openBrowserAsync).not.toHaveBeenCalled()
    })

    it('gives Crisp no placeholder address for an account born from a phone number', async () => {
        await contactSupport({ id: 'u', email: '33600000422@phone.rerun.build', name: null, avatarUrl: null, supportChatToken: TOKEN })

        expect(crisp.setUserEmail).not.toHaveBeenCalled()
        expect(crisp.show).toHaveBeenCalledTimes(1)
    })

    it('unbinds the session and its key when asked to forget it', () => {
        forgetSupportChat()

        expect(crisp.setTokenId).toHaveBeenCalledWith(null)
        expect(crisp.resetSession).toHaveBeenCalledTimes(1)
        expect(crisp.setTokenId.mock.invocationCallOrder[0]).toBeLessThan(crisp.resetSession.mock.invocationCallOrder[0])
    })
})

// Crisp iOS before 2.13.0 fails to open a conversation that holds a message written on the web
// (RER-2119). The package pins an older one: our patch raises it, and an upgrade would drop the patch.
it('builds the iPhone app with a Crisp SDK that opens a conversation started on the web', () => {
    const podspec = readFileSync(`${__dirname}/../../../node_modules/react-native-crisp-chat-sdk/react-native-crisp-chat-sdk.podspec`, 'utf8')
    const [major, minor] = podspec.match(/s\.dependency "Crisp", "(\d+)\.(\d+)/)!.slice(1).map(Number)

    expect(major * 100 + minor).toBeGreaterThanOrEqual(213)
})

describe('contactSupport, in a development build made before the Crisp SDK', () => {
    beforeEach(() => withNativeCrisp(false))

    it('opens the conversation of the account in the in-app browser', async () => {
        await contactSupport({ id: 'u', email: 'ada@example.com', name: null, avatarUrl: null, supportChatToken: TOKEN })
        expect(openedUrl().searchParams.get('token_id')).toBe(TOKEN)
        expect(openedUrl().searchParams.get('user_email')).toBe('ada@example.com')
        expect(openedUrl().searchParams.has('session_merge')).toBe(false)
        expect(crisp.show).not.toHaveBeenCalled()
    })

    it('opens the chat as before on a hub that sends no key', async () => {
        await contactSupport({ id: 'u', email: 'ada@example.com', name: null, avatarUrl: null })
        expect(openedUrl().searchParams.has('token_id')).toBe(false)
        expect(openedUrl().searchParams.get('website_id')).toBe('fa9be3a1-b3f1-4813-840f-d6e235a05179')
    })

    it('has nothing to forget', () => {
        forgetSupportChat()
        expect(crisp.resetSession).not.toHaveBeenCalled()
    })
})

describe('signing out from a sheet', () => {
    afterEach(() => jest.useRealTimers())

    it('closes the sheet, and signs out only once it is gone', async () => {
        jest.useFakeTimers()
        const signOut = jest.fn(async () => {})
        const leaving = signOutClosingSheet(signOut)()
        expect(router.back).toHaveBeenCalledTimes(1)
        expect(signOut).not.toHaveBeenCalled()
        await jest.advanceTimersByTimeAsync(SHEET_CLOSE_MS)
        await leaving
        expect(signOut).toHaveBeenCalledTimes(1)
    })
})
