import { logoOf } from '@/api/models'

import { signsIn } from './routes'

jest.mock('expo-router', () => ({ router: {} }))
jest.mock('@/api/client', () => ({ hub: jest.fn() }))

describe('how a connection is put back on its feet', () => {
    // OpenCode is listed with the plans, but it is a key: "Sign in again" would add a second connection.
    it('signs in again only on Claude, ChatGPT, Grok and Google AI, and pastes a new key everywhere else', () => {
        expect(signsIn('claude')).toBe(true)
        expect(signsIn('codex')).toBe(true)
        expect(signsIn('grok')).toBe(true)
        expect(signsIn('antigravity')).toBe(true)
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

    // A Google AI plan wears the Gemini mark, not the Google API's.
    it('shows a Google AI plan under the Gemini mark', () => {
        expect(logoOf('antigravity')).toBe('antigravity')
        expect(logoOf('google')).toBe('google')
    })

    // An Azure resource wears Microsoft Azure's mark, never Google's.
    it('shows Microsoft Azure under its own mark, and pastes a new key to reconnect it', () => {
        expect(logoOf('azure')).toBe('azure')
        expect(signsIn('azure')).toBe(false)
    })

    // Without its own entry a custom endpoint fell through to Google's mark.
    it('shows a custom endpoint under the server mark', () => {
        expect(logoOf('custom')).toBe('custom')
    })
})
