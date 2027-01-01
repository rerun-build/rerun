import { NextResponse, type NextRequest } from 'next/server'
import { finishTeamsSignIn, type TeamsSignInOutcome } from '@/app/api/_services/teams-apps.service'
import { appUrl } from '@/lib/app-url'
import { SIGN_IN_NONCE_COOKIE } from '@/lib/apps/teams/oauth-state'
import { TEAMS_CONNECT_PATH, TEAMS_OAUTH_PATH, type TeamsSignInResult } from '@/lib/apps/teams/setup'

export const dynamic = 'force-dynamic'

// Where Microsoft sends the Teams admin back. The browser that lands here often has no session of ours: the
// sealed state and the cookie it left with are what it is read by.
export async function GET(req: NextRequest): Promise<NextResponse> {
    const params = req.nextUrl.searchParams
    const outcome = await finishTeamsSignIn({ state: params.get('state'), nonce: req.cookies.get(SIGN_IN_NONCE_COOKIE)?.value ?? null, code: params.get('code'), error: params.get('error') }).catch((err): TeamsSignInOutcome => {
        console.error('[apps:teams] could not finish a Microsoft sign-in', err)
        return { status: 'refused', code: 'failed' }
    })
    const result: TeamsSignInResult = outcome.status === 'connected' ? 'connected' : outcome.code
    const response = NextResponse.redirect(`${appUrl()}${TEAMS_CONNECT_PATH}?result=${result}`, { status: 303 })
    response.cookies.set(SIGN_IN_NONCE_COOKIE, '', { path: TEAMS_OAUTH_PATH, maxAge: 0 })
    return response
}
