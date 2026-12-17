import { describe, expect, it } from 'vitest'

import { signTokenRequest } from './mcp-oauth-client.js'

describe('signTokenRequest', () => {
    const sign = (client: Parameters<typeof signTokenRequest>[2]) => {
        const body = new URLSearchParams({ grant_type: 'refresh_token' })
        const headers: Record<string, string> = {}
        signTokenRequest(body, headers, client)
        return { body: Object.fromEntries(body), headers }
    }

    it('sends the secret in the body for client_secret_post and by default', () => {
        expect(sign({ clientId: 'id', clientSecret: 's', tokenAuthMethod: 'client_secret_post' })).toEqual({ body: { grant_type: 'refresh_token', client_id: 'id', client_secret: 's' }, headers: {} })
        expect(sign({ clientId: 'id', clientSecret: 's' }).body.client_secret).toBe('s')
    })

    it('sends a Basic header alone for client_secret_basic, id and secret form-encoded before base64', () => {
        expect(sign({ clientId: 'id', clientSecret: 's', tokenAuthMethod: 'client_secret_basic' })).toEqual({ body: { grant_type: 'refresh_token' }, headers: { Authorization: `Basic ${btoa('id:s')}` } })
        expect(sign({ clientId: 'my id', clientSecret: 'p@ss:w/rd', tokenAuthMethod: 'client_secret_basic' }).headers.Authorization).toBe(`Basic ${btoa('my+id:p%40ss%3Aw%2Frd')}`)
    })

    it('sends the id alone for a public client', () => {
        expect(sign({ clientId: 'id', tokenAuthMethod: 'client_secret_basic' })).toEqual({ body: { grant_type: 'refresh_token', client_id: 'id' }, headers: {} })
    })
})
