import type { AuthenticationResponseJSON } from '@simplewebauthn/server'
import type { passkeyAssertionSchema } from '@rerun/contracts'
import type { z } from 'zod'

// The app's native passkey sheet answers in the WebAuthn JSON form, with nulls where the hub's checks
// expect a field left out.
export function authenticationResponseOf(assertion: z.infer<typeof passkeyAssertionSchema>): AuthenticationResponseJSON {
    return {
        ...assertion,
        response: { ...assertion.response, userHandle: assertion.response.userHandle ?? undefined },
        clientExtensionResults: {},
        authenticatorAttachment: assertion.authenticatorAttachment ?? undefined,
    }
}
