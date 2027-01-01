import { randomBytes } from 'node:crypto'
import { NextResponse, type NextRequest } from 'next/server'
import { startTeamsSignIn } from '@/app/api/_services/teams-apps.service'
import { appUrl } from '@/lib/app-url'
import { SIGN_IN_NONCE_COOKIE, SIGN_IN_TTL_MS } from '@/lib/apps/teams/oauth-state'
import { TEAMS_OAUTH_PATH, teamsConnectUrl } from '@/lib/apps/teams/setup'
import { getAuthUser } from '@/supabase/session/getServerSession'

export const dynamic = 'force-dynamic'

async function toMicrosoft(invite: string | null, mayGo: (userId: string) => Promise<boolean>): Promise<NextResponse> {
    const nonce = randomBytes(16).toString('hex')
    const started = await startTeamsSignIn(invite, nonce)
    if (!started || !(await mayGo(started.invite.userId))) return NextResponse.redirect(teamsConnectUrl(appUrl(), invite ?? ''), { status: 303 })
    const response = NextResponse.redirect(started.authorizeUrl, { status: 303 })
    response.cookies.set(SIGN_IN_NONCE_COOKIE, nonce, { path: TEAMS_OAUTH_PATH, maxAge: SIGN_IN_TTL_MS / 1000, httpOnly: true, sameSite: 'lax', secure: appUrl().startsWith('https://') })
    return response
}

// A link goes straight to Microsoft only for the member who asked for it, signed in here. Anyone else, the
// admin who received it included, first reads which workspace they are about to give access to.
export async function GET(req: NextRequest): Promise<NextResponse> {
    return toMicrosoft(req.nextUrl.searchParams.get('invite'), async userId => (await getAuthUser())?.id === userId)
}

// The button of that page. Sent from another site, it would skip what the page says.
export async function POST(req: NextRequest): Promise<NextResponse> {
    const fromPage = req.headers.get('origin') === new URL(appUrl()).origin
    const invite = (await req.formData()).get('invite')
    return toMicrosoft(typeof invite === 'string' ? invite : null, async () => fromPage)
}
