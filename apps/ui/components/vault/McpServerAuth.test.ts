import { describe, expect, it } from 'vitest'

import { callbackUrl } from '@/lib/mcp-oauth'

import { MCP_OAUTH_CALLBACK_PATH } from './McpOAuthClientFields'
import { keyedTarget, NO_AUTH, oauthClientOf } from './McpServerAuth'

const withKey = (key: string, patch: Partial<typeof NO_AUTH> = {}) => ({ ...NO_AUTH, mode: 'key' as const, key, ...patch })

describe('keyedTarget', () => {
    it('sends a key as a Bearer header, a pasted "Bearer" kept once', () => {
        expect(keyedTarget(withKey('abc'))).toEqual({ headers: [{ name: 'Authorization', value: 'Bearer abc' }], query: [] })
        expect(keyedTarget(withKey('  bearer abc '))).toEqual({ headers: [{ name: 'Authorization', value: 'Bearer abc' }], query: [] })
    })

    it('sends a key of the address as a parameter, never written into the address', () => {
        expect(keyedTarget(withKey('abc', { place: 'query', param: 'token' }))).toEqual({ headers: [], query: [{ name: 'token', value: 'abc' }] })
        expect(keyedTarget(withKey('abc', { place: 'query', param: '  ' }))).toEqual({ headers: [], query: [{ name: 'api_key', value: 'abc' }] })
    })

    it('sends nothing without a key, or once custom headers are chosen', () => {
        expect(keyedTarget(NO_AUTH)).toBeNull()
        expect(keyedTarget(withKey('   '))).toBeNull()
        expect(keyedTarget(withKey('abc', { mode: 'headers' }))).toBeNull()
    })
})

describe('oauthClientOf', () => {
    const withClient = (client: Partial<typeof NO_AUTH.client>, mode: typeof NO_AUTH.mode = 'client') => ({ ...NO_AUTH, mode, client: { ...NO_AUTH.client, ...client } })

    it("sends the person's own OAuth app with the way its secret reaches the token endpoint", () => {
        expect(oauthClientOf(withClient({ clientId: ' cid ', clientSecret: 's' }))).toEqual({ clientId: 'cid', clientSecret: 's', tokenAuthMethod: 'client_secret_post' })
        expect(oauthClientOf(withClient({ clientId: 'cid', clientSecret: 's', method: 'client_secret_basic' }))).toEqual({ clientId: 'cid', clientSecret: 's', tokenAuthMethod: 'client_secret_basic' })
    })

    it('sends a public app without a secret', () => {
        expect(oauthClientOf(withClient({ clientId: 'cid' }))).toEqual({ clientId: 'cid', tokenAuthMethod: 'client_secret_post' })
    })

    it('sends nothing without a Client ID, or on another tab', () => {
        expect(oauthClientOf(withClient({ clientId: '  ', clientSecret: 's' }))).toBeNull()
        expect(oauthClientOf(withClient({ clientId: 'cid' }, 'key'))).toBeNull()
        expect(oauthClientOf(NO_AUTH)).toBeNull()
    })
})

it('shows the redirect URI the server signs in with', () => {
    expect(callbackUrl(new Request('https://app.acme.test/x', { headers: { host: 'app.acme.test', 'x-forwarded-proto': 'https' } }))).toBe(`https://app.acme.test${MCP_OAUTH_CALLBACK_PATH}`)
})
