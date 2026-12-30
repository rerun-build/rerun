import type { AiConnectionsView } from '@rerun/contracts'
import { router } from 'expo-router'

import { logoOf } from '@/api/models'

import { googleKeyAction, signsIn } from './routes'

jest.mock('expo-router', () => ({ router: { push: jest.fn(), replace: jest.fn() } }))
jest.mock('@/api/client', () => ({ hub: jest.fn() }))

describe('the Google API key offered in place of a Google AI plan', () => {
    const adding = (...providers: string[]) => ({ addable: providers.map(provider => ({ provider })) }) as unknown as AiConnectionsView
    const KEY_PAGE = { pathname: '/providers/connect/[provider]', params: { provider: 'google' } }

    beforeEach(() => jest.clearAllMocks())

    it('opens over the page of a connection, and takes the place of the sign-in it is chosen over', () => {
        googleKeyAction(adding('google'))!()
        expect(router.push).toHaveBeenCalledWith(KEY_PAGE)
        expect(router.replace).not.toHaveBeenCalled()
        googleKeyAction(adding('google'), 'replace')!()
        expect(router.replace).toHaveBeenCalledWith(KEY_PAGE)
        expect(router.push).toHaveBeenCalledTimes(1)
    })

    it('leads nowhere where no Google key can be added', () => {
        expect(googleKeyAction(adding('anthropic'), 'replace')).toBeUndefined()
        expect(googleKeyAction(null)).toBeUndefined()
    })
})

describe('how a connection is put back on its feet', () => {
    // OpenCode is listed with the plans, but it is a key: "Sign in again" would add a second connection.
    it('signs in again only on Claude, ChatGPT, Grok, Google AI and Kimi, and pastes a new key everywhere else', () => {
        expect(signsIn('claude')).toBe(true)
        expect(signsIn('codex')).toBe(true)
        expect(signsIn('grok')).toBe(true)
        expect(signsIn('antigravity')).toBe(true)
        expect(signsIn('kimi')).toBe(true)
        for (const provider of ['opencode', 'anthropic', 'openai', 'google', 'openrouter']) expect(signsIn(provider)).toBe(false)
    })

    it('shows OpenCode under its own mark', () => {
        expect(logoOf('opencode')).toBe('opencode')
        expect(logoOf('openrouter')).toBe('rerun')
    })

    // Without its own entry a Grok connection fell through to Google's mark.
    it('shows Grok under its own mark', () => {
        expect(logoOf('grok')).toBe('grok')
    })

    it("shows a Kimi Code plan under Moonshot's mark", () => {
        expect(logoOf('kimi')).toBe('kimi')
    })

    // A Google AI plan wears the Gemini mark, not the Google API's.
    it('shows a Google AI plan under the Gemini mark', () => {
        expect(logoOf('antigravity')).toBe('antigravity')
        expect(logoOf('google')).toBe('google')
    })

    // Without its own entry a custom endpoint fell through to Google's mark.
    it('shows a custom endpoint under the server mark', () => {
        expect(logoOf('custom')).toBe('custom')
    })
})
