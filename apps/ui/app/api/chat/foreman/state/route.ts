import { after } from 'next/server'

import { requireWorkspaceContext } from '@/app/api/_auth/ownership'
import { clientOf } from '@/app/api/v1/_lib/client-platform'
import { workspaceHasChiefOfStaff } from '@/lib/foreman/availability.server'
import { sweepForemanThreads } from '@/lib/foreman/conversation'
import { loadForemanState } from '@/lib/foreman/state'
import { readWelcomeState } from '@/lib/onboarding/welcome.server'
import { resolveForemanSurface } from '@/lib/foreman/surface.server'

// Where the workspace stands, for the browser and the app: which Chief of Staff the column talks to,
// before the first message.
export async function GET(req: Request): Promise<Response> {
    let ctx: Awaited<ReturnType<typeof requireWorkspaceContext>>
    try {
        ctx = await requireWorkspaceContext()
    } catch {
        return Response.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const state = await loadForemanState(ctx, null)
    // A workspace that still owes the welcome page reached the board without the page's redirect:
    // switched to in another tab, or opened by a link naming it. The column sends it there rather
    // than opening a conversation.
    if (state.phase !== 'companion' && (await readWelcomeState(ctx)).needed) return Response.json({ phase: state.phase, firstName: state.firstName, surface: 'onboarding', greet: false, welcome: true })
    const surface = await resolveForemanSurface(ctx.workspace.id, state, { canClaim: !ctx.authUser.is_anonymous })
    // After the response, which never waits on the machine: the tile and the app follow the rows it puts back.
    if (surface === 'engine' && !ctx.authUser.is_anonymous) after(() => sweepForemanThreads(ctx))
    // A white label workspace its organization gave no Chief of Staff. The web still reads the machine in `surface` (its
    // inbox needs one) and hides the Chief by the brand; the app, whose older builds only know this
    // answer, reads that there is none to talk to.
    if (!(await workspaceHasChiefOfStaff(ctx.workspace.id))) return Response.json({ phase: state.phase, firstName: state.firstName, surface: clientOf(req) ? 'none' : surface, greet: false })
    // The welcome page just handed over: the Chief of Staff on the engine owes them its first words. Never
    // to the organization's team, who would spend them in the place of the people of the workspace.
    const greet = surface === 'engine' && !ctx.organizationStaff && !!state.answers.onboarding?.greetPending
    return Response.json({ phase: state.phase, firstName: state.firstName, surface, greet, ...(state.foreman.name ? { name: state.foreman.name } : {}) })
}
