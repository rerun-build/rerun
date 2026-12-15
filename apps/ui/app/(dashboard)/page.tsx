import { HomeContent } from '@/components/layout/HomeContent'
import { ConsoleUnlessTabPinned } from '@/components/layout/home/ConsoleUnlessTabPinned'
import { requestHostScope } from '@/lib/brand/host-scope'
import { requestDesktopShell } from '@/lib/desktop-shell/server'
import { workspaceBrand } from '@/lib/brand/workspace'
import { isManagedWorkspace } from '@/lib/workspace/managed'
import { LAST_WORKSPACE_COOKIE, readWorkspaceId } from '@/lib/workspace/host-workspace'
import { createClient, getRequestWorkspaceId } from '@/supabase/server'
import { getSessionWorkspace } from '@/supabase/session/getServerSession'
import { selectMany, selectMaybeSingle } from '@/supabase/supabase-helpers'
import type { SpacePublic } from '@/lib/board/types'
import { WORKSPACE_PARAM } from '@/lib/workspace/workspace-header'
import { requireWorkspaceContext } from '@/app/api/_auth/ownership'
import { readWelcomeState } from '@/lib/onboarding/welcome.server'
import { isInOrganizationTeam } from '@rerun/cloud/organizations.server'
import { cookies } from 'next/headers'
import { redirect } from 'next/navigation'
import { Suspense } from 'react'

// Spaces are fetched server-side: the first paint already shows the right content (real spaces OR
// the placeholder block), with no flash during client hydration.
type HomeSearch = Record<string, string | string[] | undefined>

// Where the welcome page sends them once it is done: back here, with whatever the link carried (a
// template, a share, a prompt, a purchase), which the board then plays as it always has.
function homeWithSearch(search: HomeSearch): string {
    const query = new URLSearchParams()
    for (const [key, value] of Object.entries(search)) for (const item of Array.isArray(value) ? value : value === undefined ? [] : [value]) query.append(key, item)
    const encoded = query.toString()
    return encoded ? `/?${encoded}` : '/'
}

type SessionWorkspace = Awaited<ReturnType<typeof getSessionWorkspace>>

// Rerun's own address never opens a workspace an organization runs: its people are sent to theirs, with
// whatever the link carried. One named by the link, else the only kind they have. The session's own
// workspace comes with its membership already read; one the link names is read here.
async function workspaceAndMembership(supabase: Awaited<ReturnType<typeof createClient>>, userId: string, workspaceId: number, session: SessionWorkspace) {
    if (workspaceId === session.user?.workspace_id) return { workspace: session.workspace, membership: session.membership }
    const [{ data: workspace }, { data: membership }] = await Promise.all([
        selectMaybeSingle(supabase, 'workspaces', ['organization_id'] as const, { id: workspaceId }),
        selectMaybeSingle(supabase, 'workspace_members', ['user_id'] as const, { user_id: userId, workspace_id: workspaceId }),
    ])
    return { workspace, membership }
}

async function leaveForOrganization(supabase: Awaited<ReturnType<typeof createClient>>, userId: string, workspaceId: number, search: HomeSearch, session: SessionWorkspace): Promise<void> {
    const { workspace, membership } = await workspaceAndMembership(supabase, userId, workspaceId, session)
    if (!membership || !isManagedWorkspace(workspace)) return
    const { appUrl } = await workspaceBrand(workspaceId)
    // The desktop app lives on Rerun's address.
    if (appUrl && !(await requestDesktopShell())) redirect(`${appUrl}${homeWithSearch(search)}`)
}

const namedWorkspace = (search: HomeSearch): number | null => {
    const value = search[WORKSPACE_PARAM]
    return readWorkspaceId(Array.isArray(value) ? value[0] : value)
}

// An organization's team arriving at its address lands in its console, not in the last client they opened
// from it. Not while they move around in the app: the console and links name the workspace.
async function arrivesForConsole(organizationId: string, userId: string, search: HomeSearch): Promise<boolean> {
    if (namedWorkspace(search) !== null || (await getRequestWorkspaceId()) !== null) return false
    const { membership } = await getSessionWorkspace()
    return !!membership?.organization_staff && (await isInOrganizationTeam(organizationId, userId))
}

export default async function Home({ searchParams }: { searchParams: Promise<HomeSearch> }) {
    let initialSpaces: SpacePublic[] = []
    let initialWorkspaceId: number | null = null
    let consoleUnlessTabPinned = false

    // The token is checked locally. The middleware asks the auth server on every page load; a
    // navigation inside the app relies on the token, valid for under an hour. The session is the
    // layout's read, shared by the render: the workspace it opens is the one its membership proved.
    const [supabase, session] = await Promise.all([createClient(), getSessionWorkspace()])
    const user = session.user

    if (user) {
        const opened = user.workspace_id
        // Started before the checks that may send the person elsewhere, which only read the session.
        const boardReads = Promise.all([
            requireWorkspaceContext().catch(() => null),
            selectMany(supabase, 'spaces', ['id', 'workspace_id', 'name', 'col_start', 'row_start', 'col_end', 'row_end', 'created_at'] as const, { workspace_id: opened }),
        ])
        const scope = await requestHostScope()
        if (scope && !scope.organizationId && (await getRequestWorkspaceId()) === null) {
            const search = await searchParams
            await leaveForOrganization(supabase, user.id, namedWorkspace(search) ?? opened, search, session)
        }
        // Once a client was opened here, a reload and a new arrival look the same to the server: the tab tells them apart.
        if (scope?.organizationId && (await arrivesForConsole(scope.organizationId, user.id, await searchParams))) {
            if (!(await cookies()).has(LAST_WORKSPACE_COOKIE)) redirect('/organization')
            consoleUnlessTabPinned = true
        }
        initialWorkspaceId = opened

        // The admin of a workspace that never went through the onboarding goes through it first,
        // on the welcome page. This render only knows the workspace `users.workspace_id` names (or
        // the one the host opens): a tab pinned on another one, or a link naming it, is sent there
        // by the column once the board is up (`goToWelcome`, from GET /api/chat/foreman/state).
        const [ctx, { data: spaces }] = await boardReads
        if (ctx && !ctx.workspace.onboarded_at && (await readWelcomeState(ctx)).needed) {
            const back = homeWithSearch(await searchParams)
            redirect(back === '/' ? '/welcome' : `/welcome?next=${encodeURIComponent(back)}`)
        }
        initialSpaces = (spaces ?? []) as SpacePublic[]
    }

    return (
        <>
            {consoleUnlessTabPinned && <ConsoleUnlessTabPinned />}
            <Suspense fallback={null}>
                <HomeContent initialSpaces={initialSpaces} initialWorkspaceId={initialWorkspaceId} />
            </Suspense>
        </>
    )
}
