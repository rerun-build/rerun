import { z } from 'zod'

// How a confidential client proves itself at the token endpoint (RFC 6749 §2.3.1): its secret in the
// form body, or in an HTTP Basic header. Some authorization servers accept only one of the two.
export const tokenAuthMethodSchema = z.enum(['client_secret_post', 'client_secret_basic'])
export type TokenAuthMethod = z.infer<typeof tokenAuthMethodSchema>

const formEncoded = (value: string) => encodeURIComponent(value).replace(/%20/g, '+')

// The Authorization header of `client_secret_basic`: id and secret are form-encoded before base64.
function basicClientAuth(clientId: string, clientSecret: string): string {
    return `Basic ${btoa(`${formEncoded(clientId)}:${formEncoded(clientSecret)}`)}`
}

// Signs a token request with the client: its id in the body for a public client and for
// `client_secret_post`, a Basic header alone for `client_secret_basic`.
export function signTokenRequest(body: URLSearchParams, headers: Record<string, string>, client: { clientId?: string; clientSecret?: string; tokenAuthMethod?: TokenAuthMethod }): void {
    if (client.clientSecret && client.clientId && client.tokenAuthMethod === 'client_secret_basic') {
        headers.Authorization = basicClientAuth(client.clientId, client.clientSecret)
        return
    }
    if (client.clientId) body.set('client_id', client.clientId)
    if (client.clientSecret) body.set('client_secret', client.clientSecret)
}
