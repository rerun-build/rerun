import { generateKeyPairSync, sign, type KeyObject } from 'node:crypto'
import { beforeEach, describe, expect, it } from 'vitest'
import { fakeMicrosoft } from '@/test/fake-microsoft'
import { forgetSigningKeys, isFromMicrosoft } from './jwt'

const NOW = Date.parse('2026-12-31T10:00:00Z')
const SERVICE_URL = 'https://smba.trafficmanager.net/emea/'

const microsoft = generateKeyPairSync('rsa', { modulusLength: 2048 })
const forger = generateKeyPairSync('rsa', { modulusLength: 2048 })

const encoded = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url')

function tokenOf({ claims = {}, header = {}, key = microsoft.privateKey }: { claims?: object; header?: object; key?: KeyObject } = {}): string {
    const seconds = NOW / 1000
    const signed = `${encoded({ alg: 'RS256', kid: 'k1', ...header })}.${encoded({ iss: 'https://api.botframework.com', aud: 'bot-lea', exp: seconds + 3600, nbf: seconds - 60, serviceurl: SERVICE_URL, ...claims })}`
    return `Bearer ${signed}.${sign('RSA-SHA256', Buffer.from(signed), key).toString('base64url')}`
}

const check = (authorization: string | null, serviceUrl: string | undefined = SERVICE_URL, now = NOW) => isFromMicrosoft({ authorization, botAppId: 'bot-lea', serviceUrl, now })

function publishing(endorsements: string[] = ['msteams']) {
    return fakeMicrosoft(call => {
        if (call.url.endsWith('openidconfiguration')) return { json: { jwks_uri: 'https://login.botframework.com/keys' } }
        return { json: { keys: [{ ...microsoft.publicKey.export({ format: 'jwk' }), kid: 'k1', endorsements }] } }
    })
}

beforeEach(() => {
    forgetSigningKeys()
    publishing()
})

describe('isFromMicrosoft', () => {
    it('takes a call Microsoft signed for this bot', async () => {
        expect(await check(tokenOf())).toBe(true)
    })

    it('refuses a call without a token, or with one that is no token', async () => {
        expect(await check(null)).toBe(false)
        expect(await check('Bearer nonsense')).toBe(false)
        expect(await check('Basic abc')).toBe(false)
    })

    it('refuses a token signed by someone else, or not signed at all', async () => {
        expect(await check(tokenOf({ key: forger.privateKey }))).toBe(false)
        expect(await check(tokenOf({ header: { alg: 'none' } }))).toBe(false)
        expect(await check(tokenOf({ header: { alg: 'HS256' } }))).toBe(false)
    })

    it('refuses a token made for another bot, by another issuer, or for another address', async () => {
        expect(await check(tokenOf({ claims: { aud: 'bot-marc' } }))).toBe(false)
        expect(await check(tokenOf({ claims: { iss: 'https://sts.windows.net/x/' } }))).toBe(false)
        expect(await check(tokenOf(), 'https://attacker.test/')).toBe(false)
        expect(await check(tokenOf({ claims: { serviceurl: undefined } }))).toBe(false)
    })

    it('refuses a token out of its dates, give or take five minutes', async () => {
        const seconds = NOW / 1000
        expect(await check(tokenOf({ claims: { exp: seconds - 60 } }))).toBe(true)
        expect(await check(tokenOf({ claims: { exp: seconds - 600 } }))).toBe(false)
        expect(await check(tokenOf({ claims: { nbf: seconds + 600 } }))).toBe(false)
    })

    it('refuses a key Microsoft does not vouch for in Teams', async () => {
        publishing(['webchat'])
        expect(await check(tokenOf())).toBe(false)
    })

    it('reads the keys once, and asks again for an unknown one at most every five minutes', async () => {
        const { to } = publishing()
        await check(tokenOf())
        await check(tokenOf())
        expect(to('/keys')).toHaveLength(1)
        await check(tokenOf({ header: { kid: 'k-unknown' } }))
        expect(to('/keys')).toHaveLength(1)
        await check(tokenOf({ header: { kid: 'k-unknown' }, claims: { exp: NOW / 1000 + 7200 } }), SERVICE_URL, NOW + 6 * 60_000)
        expect(to('/keys')).toHaveLength(2)
    })
})
