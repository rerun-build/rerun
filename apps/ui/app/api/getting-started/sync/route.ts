import { requireWorkspaceContext } from '@/app/api/_auth/ownership'
import { catchUpEngineSteps, catchUpPaymentMethod, grantGettingStartedRewards, markGettingStarted, readGettingStartedItems, reportGettingStartedSteps } from '@/app/api/_services/getting-started.service'
import { selectCount } from '@/supabase/supabase-helpers'
import { isManagedWorkspace } from '@/lib/workspace/managed'
import { RERUN_CLOUD } from '@rerun/cloud/edition'

// A route and not a server action: the catch-up can wait on a slow machine, and server actions run
// one after the other, so every action fired on the board's first paint would queue behind it.
//
// Run on the board's first paint, and again each time a step worth a trial day is done. Realtime
// ticks every step the moment it happens; this only catches up on what the machine did before it
// could say so and on a card put on file outside the checklist, and is the one place the trial days
// are granted. It is also where the steps a trigger ticked reach analytics, the trigger having no way
// to say so. `dismissed` tells the profile menu the list is only hidden, and can be brought back.
// `mobileApp` is whether this person has opened the mobile app: a day it called the hub.
export async function POST(): Promise<Response> {
    let ctx: Awaited<ReturnType<typeof requireWorkspaceContext>>
    try {
        ctx = await requireWorkspaceContext()
    } catch {
        return Response.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const workspaceId = ctx.workspace.id
    await reportGettingStartedSteps(ctx.supabase, workspaceId)
    const items = await readGettingStartedItems(ctx.supabase, workspaceId)
    if (items.has('dismissed')) {
        // A hidden list still owes the days of the steps done while it was hidden.
        await grantGettingStartedRewards(ctx.supabase, workspaceId, items)
        return Response.json({ visible: false, dismissed: true })
    }

    const found = (await Promise.all([catchUpEngineSteps(ctx.supabase, workspaceId, items), catchUpPaymentMethod(ctx.supabase, workspaceId, items)])).flat()
    await markGettingStarted(ctx.supabase, workspaceId, found)
    // Read again: marking a step already claimed its day, and the list must show it as added.
    const current = found.length ? await readGettingStartedItems(ctx.supabase, workspaceId) : items

    const [rewards, { data: appDays }] = await Promise.all([grantGettingStartedRewards(ctx.supabase, workspaceId, current), selectCount(ctx.supabase, 'app_build_days', { user_id: ctx.userId })])
    // The app is only offered where Rerun Cloud runs, and never under an organization's brand.
    const mobileApp = RERUN_CLOUD && !isManagedWorkspace(ctx.workspace) ? (appDays ?? 0) > 0 : undefined
    return Response.json({ visible: true, rewards, mobileApp })
}
