'use client'

import { usePathname, useRouter } from 'next/navigation'
import { Suspense, useEffect, type ComponentType, type ReactNode } from 'react'

import type { ChangelogFeed } from '@/lib/changelog/feed.server'
import { ChangelogDialog } from '@/components/changelog/ChangelogDialog'
import { useChangelogFeed } from '@/components/changelog/useChangelogFeed'
import { listOrganizationChangelogAction } from '@/ee/actions/organization.actions'
import { CONSOLE_GETTING_STARTED, CONSOLE_NEW_WORKSPACE, CONSOLE_SECTIONS, consoleSectionOf, consoleWorkspaceIdOf } from '@/ee/lib/organizations/console-routes'
import { promptHelps, setupStepsOf, stepsOver } from '@/ee/lib/organizations/setup'
import { abortWorkspaceSwitch } from '@/lib/workspace/workspace-switch'

import { AppsSkeleton } from './apps/AppsView'
import { BillingSkeleton } from './billing/BillingSkeleton'
import { BrandSkeleton } from './brand/BrandView'
import { CreditCheckoutReturn } from './CreditCheckoutReturn'
import { useConsole } from './ConsoleProvider'
import { CreditSkeleton } from './credit/CreditSkeleton'
import { DomainsSkeleton } from './domains/DomainsView'
import { ExpertSkeleton } from './expert/ExpertSkeleton'
import { BillingNoticeBar, SuspendedBar } from './frame/notices'
import { RailCorner } from './frame/RailCorner'
import { ConsolePageSkeleton } from './frame/states'
import { TrialBadge } from './frame/TrialBadge'
import { WriteGuardProvider } from './frame/WriteGuard'
import { AiSetupBanner } from './getting-started/AiSetup'
import { GettingStartedSkeleton } from './getting-started/GettingStartedSkeleton'
import { StepsEntry } from './getting-started/StepsEntry'
import { ModelsSkeleton } from './models/ModelsSkeleton'
import { NewClientSkeleton } from './newclient/NewClientSkeleton'
import { OrganizationShell } from './OrganizationShell'
import { TemplatesSkeleton } from './templates/TemplatesSkeleton'
import type { ConsoleSection, OrganizationIdentity } from './types'
import { ClientSkeleton } from './client/ClientSkeleton'
import { WorkspacesSkeleton } from './workspaces/WorkspacesSkeleton'

const SKELETONS: Record<ConsoleSection, ComponentType> = { workspaces: WorkspacesSkeleton, templates: TemplatesSkeleton, roles: ConsolePageSkeleton, access: ConsolePageSkeleton, models: ModelsSkeleton, credit: CreditSkeleton, team: ConsolePageSkeleton, brand: BrandSkeleton, domains: DomainsSkeleton, api: ConsolePageSkeleton, billing: BillingSkeleton, apps: AppsSkeleton, expert: ExpertSkeleton }

// `hosted`: organizations have addresses of their own here, so there are domains to manage. Billing is
// the owners' alone; while the role is read, nobody's. Apps sells the pack to the owners, and shows the
// whole team where the apps stand once it is bought.
const hrefsOf = (hosted: boolean, owner: boolean, appsPack = false) => ({ ...CONSOLE_SECTIONS, ...(hosted ? {} : { domains: undefined }), ...(owner ? {} : { billing: undefined, expert: undefined }), ...(owner || appsPack ? {} : { apps: undefined }) })

const loadConsoleChangelog = async (): Promise<ChangelogFeed> => {
    const answer = await listOrganizationChangelogAction()
    return answer.ok ? answer : { entries: [], seenAt: null, side: 'console' }
}

type ConsoleFrameProps = { organization: OrganizationIdentity; hosted: boolean; children: ReactNode }

export function ConsoleFrame({ organization, hosted, children }: ConsoleFrameProps) {
    const { userId, setup, suspended, suspendedBy = 'rerun', adminName = null, billingNotice, role, appsPack, viewer, workspaces, placesTaken, maxWorkspaces } = useConsole()
    const pathname = usePathname()
    const active = consoleSectionOf(pathname)
    const hrefs = hrefsOf(hosted, role === 'owner', appsPack)
    useChangelogFeed(userId, true, loadConsoleChangelog)
    const steps = setup && !suspended ? setupStepsOf(setup) : []
    const done = stepsOver(steps)
    const trialEndsAt = role === 'owner' && billingNotice?.status === 'trialing' ? billingNotice.date : null

    // Billing says it itself, with everything there is to do about it.
    const notice = active === 'billing' ? null : billingNotice ? (
        <BillingNoticeBar notice={billingNotice} places={{ taken: placesTaken, max: maxWorkspaces }} billingHref={hrefs.billing} />
    ) : (
        suspended && <SuspendedBar by={suspendedBy} role={role} adminName={adminName} email={viewer.email} billingHref={hrefs.billing} />
    )

    return (
        <OrganizationShell
            organization={organization}
            active={active}
            hrefs={hrefs}
            viewer={viewer}
            clients={workspaces.length}
            outOfCredits={workspaces.filter(workspace => workspace.status === 'outOfCredit').length}
            sellsApps={role === 'owner' && !appsPack}
            banner={steps.length > 0 && <AiSetupBanner show={promptHelps(steps)} stepsDone={done} />}
            top={steps.length > 0 && done < steps.length && <StepsEntry selected={pathname === CONSOLE_GETTING_STARTED} done={done} total={steps.length} />}
            badge={trialEndsAt && <TrialBadge endsAt={trialEndsAt} />}
            notice={notice}
            corner={<RailCorner connects={role === 'owner'} />}
        >
            <Suspense>
                <CreditCheckoutReturn />
            </Suspense>
            <WriteGuardProvider>{children}</WriteGuardProvider>
            <ChangelogDialog pageUrl={null} />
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
    const section = consoleSectionOf(pathname)
    const PageSkeleton = pathname === CONSOLE_NEW_WORKSPACE ? NewClientSkeleton : consoleWorkspaceIdOf(pathname) !== null ? ClientSkeleton : section ? SKELETONS[section] : GettingStartedSkeleton
    return (
        <OrganizationShell organization={organization} active={section} hrefs={hrefsOf(hosted, false)} viewer={null} clients={null} outOfCredits={0}>
            <PageSkeleton />
        </OrganizationShell>
    )
}
