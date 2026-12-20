import { requireWorkspaceContext, type WorkspaceContext } from '@/app/api/_auth/ownership'
import { readAccountYearView } from '@/app/api/_services/account-year.service'

export const dynamic = 'force-dynamic'

// A route and not a server action: the machine may take a while to add up its weeks, and Next runs one
// action at a time per client, so every other action of the tab would wait behind it.
export async function GET(): Promise<Response> {
    let ctx: WorkspaceContext
    try {
        ctx = await requireWorkspaceContext()
    } catch {
        return Response.json({ error: 'Unauthorized' }, { status: 401 })
    }
    try {
        return Response.json(await readAccountYearView(ctx))
    } catch (err) {
        console.error('[account-year] failed', err)
        return Response.json({ error: 'The year could not be read' }, { status: 500 })
    }
}
