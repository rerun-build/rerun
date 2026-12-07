import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Database } from '@/app/api/database.types'
import { authenticationResponseOf } from '@/app/api/v1/auth/_lib/passkey-assertion'
import { passkeyAssertionSchema } from '@rerun/contracts'
import { cose, isoCBOR } from '@simplewebauthn/server/helpers'
import type { SupabaseClient } from '@supabase/supabase-js'
import { createHash, generateKeyPairSync, randomBytes, sign } from 'crypto'
import type { TwoStepRecord } from './record'

// The certificate Google Play signs the Android app with (Play API generatedApks), as the hub's
// PASSKEY_ANDROID_APPS names it in production.
const PLAY_SIGNING_KEY = 'BC:DA:98:9E:81:B5:0A:BD:DC:D9:FC:1E:F0:40:2B:A5:DC:9E:D8:48:7A:AC:42:AC:C0:0F:7A:DF:00:CE:51:C0'
const ANDROID_ORIGIN = 'android:apk-key-hash:vNqYnoG1Cr3c2fwe8EArpdye2Eh6rEKswA963wDOUcA'

const state = vi.hoisted(() => ({ record: {} as TwoStepRecord }))

vi.mock('@/lib/app-origin', () => ({ getAppOrigin: async () => 'https://app.rerun.build' }))
vi.mock('@/lib/brand/server', () => ({ getBrand: async () => ({ name: 'Rerun' }) }))
vi.mock('./backup-sign-in', () => ({ claimSecondStepTry: async () => true }))
vi.mock('./recovery', () => ({ elevateSession: async () => ({ accessToken: 'raised', refreshToken: 'raised-refresh' }) }))
vi.mock('./store', () => ({
    readTwoStep: async () => structuredClone(state.record),
    writeTwoStep: async (_userId: string, record: TwoStepRecord | null) => {
        state.record = record ?? {}
    },
}))

const { signInWithPasskey } = await import('./passkeys')

const client = {} as SupabaseClient<Database>
const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' })
const jwk = publicKey.export({ format: 'jwk' })
const coseKey = new Map<number, number | Uint8Array>([
    [cose.COSEKEYS.kty, cose.COSEKTY.EC2],
    [cose.COSEKEYS.alg, cose.COSEALG.ES256],
    [cose.COSEKEYS.crv, cose.COSECRV.P256],
    [cose.COSEKEYS.x, Buffer.from(jwk.x!, 'base64url')],
    [cose.COSEKEYS.y, Buffer.from(jwk.y!, 'base64url')],
])
const credentialId = randomBytes(16).toString('base64url')
const challenge = randomBytes(32).toString('base64url')

// What Credential Manager hands the app for a passkey of app.rerun.build: the origin is the app's
// signing key, the package name rides along, user present and verified, counter 0 (synced passkeys).
function androidAssertion(origin: string) {
    const clientData = Buffer.from(JSON.stringify({ type: 'webauthn.get', challenge, origin, androidPackageName: 'build.rerun.app' }))
    const authData = Buffer.concat([createHash('sha256').update('app.rerun.build').digest(), Buffer.from([0x05]), Buffer.alloc(4)])
    const signature = sign('sha256', Buffer.concat([authData, createHash('sha256').update(clientData).digest()]), privateKey)
    return {
        id: credentialId,
        rawId: credentialId,
        type: 'public-key',
        authenticatorAttachment: 'platform',
        response: { clientDataJSON: clientData.toString('base64url'), authenticatorData: authData.toString('base64url'), signature: signature.toString('base64url'), userHandle: null },
        clientExtensionResults: null,
    }
}

// The way the route reads the app's body before checking it.
const asTheRouteReadsIt = (body: unknown) => authenticationResponseOf(passkeyAssertionSchema.parse(body))

beforeEach(() => {
    vi.stubEnv('PASSKEY_ANDROID_APPS', `build.rerun.app:${PLAY_SIGNING_KEY}`)
    state.record = {
        recovery: { factorId: 'recovery', sealedSecret: 'sealed' },
        passkeys: [
            {
                id: 'pk-1',
                credentialId,
                publicKey: Buffer.from(isoCBOR.encode(coseKey)).toString('base64url'),
                counter: 0,
                transports: ['internal', 'hybrid'],
                name: 'Windows Hello',
                createdAt: '2026-12-03T15:25:12Z',
                lastUsedAt: null,
            },
        ],
        challenge: { value: challenge, purpose: 'sign-in', expiresAt: new Date(Date.now() + 60_000).toISOString() },
    }
})

describe('the second step from the Android app (RER-779)', () => {
    it('accepts the answer of the Play build, signed for its signing key', async () => {
        expect(await signInWithPasskey(client, 'u1', asTheRouteReadsIt(androidAssertion(ANDROID_ORIGIN)))).toEqual({ ok: true, accessToken: 'raised', refreshToken: 'raised-refresh' })
    })

    it('refuses an origin that is not the signing key, and logs the origin it received', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
        expect(await signInWithPasskey(client, 'u1', asTheRouteReadsIt(androidAssertion(`${ANDROID_ORIGIN}=`)))).toEqual({ ok: false, reason: 'refused' })
        expect(warn).toHaveBeenCalledWith('[two-step] passkey refused', { userId: 'u1', reason: expect.stringContaining(`"${ANDROID_ORIGIN}="`) })
        warn.mockRestore()
    })
})
