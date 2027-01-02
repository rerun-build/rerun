import { WorkspaceCurrency } from '@/components/layout/WorkspaceCurrency'
import type { Metadata } from 'next'
import { cookies } from 'next/headers'
import { CrispChat } from '@rerun/cloud/support'
import { CoworkerLooks } from '@/components/agent/CoworkerLooks'
import { TerminalWindowHost } from '@/components/computers/terminal/TerminalWindowHost'
import { FileWindowHost } from '@/components/files/file-window/FileWindowHost'
import { HolidayTheme } from '@/components/festive/HolidayTheme'
import { BoardChatSplit } from '@/components/layout/BoardChatSplit'
import { FeatureFlagsProvider } from '@/components/layout/FeatureFlagsProvider'
import { WelcomeBackFrame } from '@/components/machine/welcome-back/WelcomeBackFrame'
import { WorkspaceSwitchLoader } from '@/components/layout/WorkspaceSwitchLoader'
import { QuickAskReceiver } from '@/components/desktop-shell/QuickAskReceiver'
import { paidAppFlags } from '@rerun/cloud/apps.server'
import { startBackgroundSchedules } from '@rerun/cloud/tasks'
import { WorkspaceViewProvider } from '@/components/workspace-view/WorkspaceViewProvider'
import { FOREMAN_PLACEMENT_COOKIE, parseForemanPlacement } from '@/lib/foreman-layout'
import { FOREMAN_OPEN_COOKIE, parseForemanOpen } from '@/lib/foreman-open'
import { parseWorkspaceView, WORKSPACE_VIEW_COOKIE } from '@/lib/workspace-view'
import { isTeamSession, TEAM_SESSION_COOKIE } from '@/lib/auth/team-session'
import { getServerSession, getSessionIdentity } from '@/supabase/session/getServerSession'
import { supportChatTokenOf } from '@/app/api/_services/support-token.service'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { SessionProvider, type InitialSession } from '@/supabase/session/SessionProvider'
import { getBrand } from '@/lib/brand/server'
import { requestHostScope } from '@/lib/brand/host-scope'
import { NoHostAccess } from '@/components/brand/NoHostAccess'
import { getPageBrand } from '@/lib/brand/page'
import { RerunOnly } from '@/components/brand/RerunOnly'
import { WorkspaceBrandProvider } from '@/components/brand/WorkspaceBrandProvider'
import { WorkspaceFeaturesProvider, type InitialWorkspaceFeatures } from '@/components/workspace/WorkspaceFeaturesProvider'
import { staffFeaturesOf, workspaceFeaturesOf } from '@/lib/workspace/features.server'
import { runsOnOrganizationKey } from '@/ee/services/organization-workspace-models.service'
import { isManagedWorkspace } from '@/lib/workspace/managed'
import { isWhiteLabel } from '@rerun/contracts'
import { legacyPermissions } from '@/lib/auth/role-permissions'
import { getTranslations } from 'next-intl/server'
import { RouteMessages } from '@/components/i18n/RouteMessages'

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations('layout.dashboard')
    return { title: t('metaTitle'), description: t('metaDescription') }
}

// The team on a customer's account must not open that customer's conversation. On Rerun's address the
// key is there whatever the workspace: going from a managed one to another reloads nothing. Read from
// the token's account beside the session, rather than once the session is in.
async function accountChatToken(): Promise<string | null> {
    const [identity, hostBrand, cookieStore] = await Promise.all([getSessionIdentity(), getBrand(), cookies()])
    if (!identity || isWhiteLabel(hostBrand) || isTeamSession(cookieStore.get(TEAM_SESSION_COOKIE)?.value, identity.id)) return null
    return supportChatTokenOf(createServiceRoleClient(), identity.id)
}

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
    // Once per server process, on the first board anyone opens: the crons a self-hosted app runs itself.
    startBackgroundSchedules()
    // A client workspace's apps are read from the database: a failed read hides them, never the board.
    const flags = paidAppFlags().catch((err): Awaited<ReturnType<typeof paidAppFlags>> => {
        console.error('[apps] could not read the paid apps offered', err)
        return {}
    })
    const chatToken = accountChatToken().catch(err => {
        console.error('[support-token] could not read the support chat key', err)
        return null
    })
    const [apps, session, hostScope] = await Promise.all([flags, getServerSession(), requestHostScope()])
    if (hostScope?.organizationId && session.session && !session.user) return (
            <RouteMessages route="app">
                <NoHostAccess organizationId={hostScope.organizationId} userId={session.session.id} />
            </RouteMessages>
        )
    const cookieStore = await cookies()
    const managedWorkspace = session.workspace && isManagedWorkspace(session.workspace) ? session.workspace : null
    const [brand, supportChatToken, features, modelsOnOrganizationKey] = await Promise.all([
        getPageBrand(),
        session.user ? chatToken : null,
        managedWorkspace ? (session.membership?.organization_staff ? staffFeaturesOf(managedWorkspace.id) : workspaceFeaturesOf(managedWorkspace.id)) : null,
        managedWorkspace ? runsOnOrganizationKey(managedWorkspace) : false,
    ])
    const initialFeatures: InitialWorkspaceFeatures = managedWorkspace && features ? { workspaceId: managedWorkspace.id, features, modelsOnOrganizationKey } : null
    // The session this request already verified, so the browser does not read it again before the board.
    const initialSession: InitialSession | null = session.user && session.workspace && session.membership ? { user: session.user, workspace: session.workspace, role: session.membership.role, roleId: session.membership.roleId ?? null, permissions: [...(session.membership.permissions ?? legacyPermissions(session.membership.role))], boxScope: session.membership.box_scope, organizationStaff: session.membership.organization_staff, notificationPrefs: session.membership.notification_prefs } : null
    // The mirrors of the column's preferences, open state and placement, to render it already in place.
    const foremanOpen = parseForemanOpen(cookieStore.get(FOREMAN_OPEN_COOKIE)?.value)
    const foremanPlacement = parseForemanPlacement(cookieStore.get(FOREMAN_PLACEMENT_COOKIE)?.value)
    const workspaceView = parseWorkspaceView(cookieStore.get(WORKSPACE_VIEW_COOKIE)?.value)

    return (
        <RouteMessages route="app">
            <SessionProvider initial={initialSession} hostScope={hostScope}>
                <WorkspaceCurrency>
                    <WorkspaceBrandProvider initial={brand}>
                        <WorkspaceFeaturesProvider initial={initialFeatures}>
                            <FeatureFlagsProvider apps={apps}>
                                <WorkspaceViewProvider initialView={workspaceView}>
                                    <HolidayTheme snow>
                                        <CoworkerLooks>
                                            <WelcomeBackFrame>
                                                <FileWindowHost>
                                                    <TerminalWindowHost>
                                                        <BoardChatSplit initialOpen={foremanOpen} initialPlacement={foremanPlacement}>{children}</BoardChatSplit>
                                                    </TerminalWindowHost>
                                                </FileWindowHost>
                                            </WelcomeBackFrame>
                                        </CoworkerLooks>
                                    </HolidayTheme>
                                    <RerunOnly>
                                        <CrispChat tokenId={supportChatToken} hideLauncher position="left" />
                                    </RerunOnly>
                                    <WorkspaceSwitchLoader />
                                    <QuickAskReceiver />
                                </WorkspaceViewProvider>
                            </FeatureFlagsProvider>
                        </WorkspaceFeaturesProvider>
                    </WorkspaceBrandProvider>
                </WorkspaceCurrency>
            </SessionProvider>
        </RouteMessages>
    )
}
