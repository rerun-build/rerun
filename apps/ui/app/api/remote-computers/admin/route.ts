import { readTextCapped, remoteAdminReportSchema } from '@rerun/contracts'

import { syncComputerAdmin } from '@/app/api/_services/remote-computer-admin.service'
import { ComputerConnectError } from '@/app/api/_services/remote-computers.service'
import { bearerToken } from '@/lib/secure-compare'
import { allowAdminSync } from '../connect/attempts'

const MAX_BODY_BYTES = 4 * 1024

async function reportOf(req: Request) {
    try {
        return remoteAdminReportSchema.safeParse(JSON.parse((await readTextCapped(req, MAX_BODY_BYTES)) ?? '')).data ?? null
    } catch {
        return null
    }
}

// Called by the desktop app with the token of a link: it says whether Admin commands are on for that
// workspace, and reads the order its owner gave from another device, if it has not dealt with it yet.
export async function POST(req: Request): Promise<Response> {
    const token = bearerToken(req).trim()
    if (!token || token.length > 200) return Response.json({ error: 'invalid' }, { status: 401 })
    if (!allowAdminSync(token)) return Response.json({ error: 'rate-limited' }, { status: 429, headers: { 'retry-after': '60' } })
    const report = await reportOf(req)
    if (!report) return Response.json({ error: 'invalid-report' }, { status: 400 })
    try {
        return Response.json(await syncComputerAdmin(token, report), { headers: { 'cache-control': 'no-store' } })
    } catch (error) {
        if (error instanceof ComputerConnectError) return Response.json({ error: error.reason }, { status: error.status })
        console.error('[computers] admin sync failed', error)
        return Response.json({ error: 'internal' }, { status: 500 })
    }
}
