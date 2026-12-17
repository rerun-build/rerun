import { jwtClaims } from '../lib/jwt.js'
import { readKimiToken } from './kimi-auth.js'

export type KimiAccount = { refreshToken: string; accountId: string }

// Kimi's access token is a JWT naming the account in its `user_id` claim (the CLI's own
// `userIdFromAccessToken`, 2.10.1). Neither the token nor the CLI's folder gives an email.
export function kimiAccountIdOf(accessToken: string): string {
    const userId = jwtClaims(accessToken)?.user_id
    return typeof userId === 'string' ? userId : ''
}

// The account a `kimi login` just signed in, read off what it wrote in its folder.
export async function readKimiAccount(home: string): Promise<KimiAccount | null> {
    const token = await readKimiToken(home)
    if (!token) return null
    return { refreshToken: token.refreshToken, accountId: kimiAccountIdOf(token.accessToken) }
}
