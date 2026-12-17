'use client'

import { usePathname, useRouter } from 'next/navigation'
import { Suspense, useEffect, type ComponentType, type ReactNode } from 'react'

import type { ChangelogFeed } from '@/lib/changelog/feed.server'
import { ChangelogDialog } from '@/components/changelog/ChangelogDialog'
import { useChangelogFeed } from '@/components/changelog/useChangelogFeed'
import { WhatsNewCornerCard } from '@/components/changelog/WhatsNewCorner'
import { listOrganizationChangelogAction } from '@/ee/actions/organization.actions'
import { CONSOLE_NEW_WORKSPACE, CONSOLE_SECTIONS, consoleSectionOf, consoleWorkspaceIdOf } from '@/ee/lib/organizations/console-routes'
import { abortWorkspaceSwitch } from '@/lib/workspace/workspace-switch'

import { AccessSkeleton } from './AccessView'
import { ApiSkeleton } from './ApiView'
import { AppsSkeleton } from './apps/AppsView'
import { BillingSkeleton } from './BillingView'
import { BrandSkeleton } from './BrandView'
import { countAlerts } from './console-alerts'
import { CreditCheckoutReturn } from './CreditCheckoutReturn'
import { useConsole } from './ConsoleProvider'
import { CreditSkeleton } from './CreditView'
import { DomainsSkeleton } from './DomainsView'
import { ModelsSkeleton } from './ModelsCatalogView'
import { NewWorkspaceSkeleton } from './NewWorkspaceView'
import { OrganizationShell } from './OrganizationShell'
import { RolesSkeleton } from './RolesView'
import { TeamSkeleton } from './TeamView'
import { TemplatesSkeleton } from './TemplatesView'
import type { ConsoleSection, OrganizationIdentity } from './types'
import { WorkspaceDetailSkeleton } from './WorkspaceDetailView'
import { WorkspacesSkeleton } from './WorkspacesView'

const SKELETONS: Record<ConsoleSection, ComponentType> = { workspaces: WorkspacesSkeleton, templates: TemplatesSkeleton, roles: RolesSkeleton, access: AccessSkeleton, models: ModelsSkeleton, credit: CreditSkeleton, team: TeamSkeleton, brand: BrandSkeleton, domains: DomainsSkeleton, api: ApiSkeleton, billing: BillingSkeleton, apps: AppsSkeleton }

// `hosted`: organizations have addresses of their own here, so there are domains to manage. Billing is
// the owners' alone; while the role is read, nobody's. Apps sells the pack to the owners, and shows the
// whole team where the apps stand once it is bought.
const hrefsOf = (hosted: boolean, owner: boolean, appsPack = false) => ({ ...CONSOLE_SECTIONS, ...(hosted ? {} : { domains: undefined }), ...(owner ? {} : { billing: undefined }), ...(owner || appsPack ? {} : { apps: undefined }) })

const loadConsoleChangelog = async (): Promise<ChangelogFeed> => {
    const answer = await listOrganizationChangelogAction()
    return answer.ok ? answer : { entries: [], seenAt: null, side: 'console' }
}

type ConsoleFrameProps = { organization: OrganizationIdentity; hosted: boolean; children: ReactNode }

export function ConsoleFrame({ organization, hosted, children }: ConsoleFrameProps) {
    const { userId, suspended, billingNotice, role, appsPack, viewer, workspaces, reserveMicros, placesTaken, maxWorkspaces } = useConsole()
    const pathname = usePathname()
    const workspaceId = consoleWorkspaceIdOf(pathname)
    const current = workspaces.find(workspace => workspace.id === workspaceId)
    useChangelogFeed(userId, true, loadConsoleChangelog)

    return (
        <OrganizationShell
            organization={organization}
            active={consoleSectionOf(pathname)}
            hrefs={hrefsOf(hosted, role === 'owner', appsPack)}
            suspended={suspended}
            billingNotice={billingNotice}
            places={{ taken: placesTaken, max: maxWorkspaces }}
            viewer={viewer}
            reserveMicros={reserveMicros}
            alerts={countAlerts(workspaces)}
            current={current && { workspace: current, workspaces }}
        >
            <Suspense>
                <CreditCheckoutReturn />
            </Suspense>
            {children}
            {/* Above the cookie banner's inset, like the app's corner. No room for it on a phone. */}
            <div className="fixed start-4 bottom-[calc(1rem+var(--chrome-bottom-inset,0px))] z-40 empty:hidden max-sm:hidden">
                <WhatsNewCornerCard />
            </div>
            <ChangelogDialog publicPage={false} />
        </OrganizationShell>
    )
}

// Back from a workspace just opened, the browser may give the page as it was left: under its loader.
export function ConsoleReturn() {
    const router = useRouter()
    useEffect(() => {
        const comeBack = (event: PageTransitionEvent) => {
            if (!event.persisted) return
            abortWorkspaceSwitch()
            router.refresh()
        }
        window.addEventListener('pageshow', comeBack)
        return () => window.removeEventListener('pageshow', comeBack)
    }, [router])
    return null
}

// What stands there while the workspaces are read.
export function ConsoleLoading({ organization, hosted }: { organization: OrganizationIdentity; hosted: boolean }) {
    const pathname = usePathname()
    if (pathname === CONSOLE_NEW_WORKSPACE) return <NewWorkspaceSkeleton />
    const PageSkeleton = consoleWorkspaceIdOf(pathname) === null ? SKELETONS[consoleSectionOf(pathname)] : WorkspaceDetailSkeleton
    return (
        <OrganizationShell organization={organization} active={consoleSectionOf(pathname)} hrefs={hrefsOf(hosted, false)} viewer={null} reserveMicros={null} alerts={0}>
            <PageSkeleton />
        </OrganizationShell>
    )
}
