import { NextRequest } from 'next/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { finishTeamsSignIn, startTeamsSignIn } from '@/app/api/_services/teams-apps.service'
import { getAuthUser } from '@/supabase/session/getServerSession'
import { GET as callback } from './callback/route'
import { GET as start, POST as startFromPage } from './start/route'

vi.mock('@/app/api/_services/teams-apps.service', () => ({ startTeamsSignIn: vi.fn(async () => ({ invite: { workspaceId: 7, userId: 'user-1' }, authorizeUrl: 'https://login.microsoftonline.test/authorize' })), finishTeamsSignIn: vi.fn(async () => ({ status: 'connected' })) }))
vi.mock('@/supabase/session/getServerSession', () => ({ getAuthUser: vi.fn(async () => ({ id: 'user-1' })) }))
vi.mock('@/lib/app-url', () => ({ appUrl: () => 'https://app.rerun.test' }))

const START = 'https://app.rerun.test/api/apps/teams/oauth/start'
const goesTo = (res: Response) => res.headers.get('location')

beforeEach(() => {
    vi.clearAllMocks()
})

describe('leaving for Microsoft', () => {
    it('goes straight there for the member who asked, with a cookie only this browser holds', async () => {
        const res = await start(new NextRequest(`${START}?invite=sealed`))
        expect(goesTo(res)).toBe('https://login.microsoftonline.test/authorize')
        const nonce = vi.mocked(startTeamsSignIn).mock.calls[0][1]
        expect(res.headers.get('set-cookie')).toContain(`rerun-teams-sign-in=${nonce}`)
        expect(res.headers.get('set-cookie')).toMatch(/HttpOnly/i)
    })

    it('shows the page that names the workspace to anyone else', async () => {
        vi.mocked(getAuthUser).mockResolvedValueOnce(null as never)
        const res = await start(new NextRequest(`${START}?invite=sealed`))
        expect(goesTo(res)).toContain('/teams-connect')
        expect(res.headers.get('set-cookie')).toBeNull()
    })

    it('takes the button of that page, never the form of another site', async () => {
        const post = (origin: string) => startFromPage(new NextRequest(START, { method: 'POST', body: new URLSearchParams({ invite: 'sealed' }), headers: { origin } }))
        expect(goesTo(await post('https://app.rerun.test'))).toBe('https://login.microsoftonline.test/authorize')
        expect(goesTo(await post('https://attacker.test'))).toContain('/teams-connect')
    })
})

describe('coming back from Microsoft', () => {
    const back = () => callback(new NextRequest('https://app.rerun.test/api/apps/teams/oauth/callback?state=s&code=c', { headers: { cookie: 'rerun-teams-sign-in=n1' } }))

    it('reads the answer with the cookie of the browser, and says how it went', async () => {
        expect(goesTo(await back())).toBe('https://app.rerun.test/teams-connect?result=connected')
        expect(finishTeamsSignIn).toHaveBeenCalledWith({ state: 's', nonce: 'n1', code: 'c', error: null })
        vi.mocked(finishTeamsSignIn).mockResolvedValueOnce({ status: 'refused', code: 'otherOrganization' })
        expect(goesTo(await back())).toContain('result=otherOrganization')
        vi.mocked(finishTeamsSignIn).mockRejectedValueOnce(new Error('down'))
        expect(goesTo(await back())).toContain('result=failed')
    })
})
