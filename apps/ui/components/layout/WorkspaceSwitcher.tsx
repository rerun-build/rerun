'use client'

import { isWhiteLabel } from '@rerun/contracts'
import { useBrand } from '@/components/brand/BrandProvider'
import { useErrorText } from '@/hooks/useErrorText'
import { enterSandboxAction } from '@/app/api/_actions/workspace.actions'
import { RERUN_CLOUD } from '@rerun/cloud/edition'
import { useWorkspaceManager } from '@/components/brand/useWorkspaceManager'
import { useWorkspaceFeatures } from '@/components/workspace/workspace-features'
import { UpgradePill } from '@rerun/cloud/billing.client'
import { OrganizationMenuItem } from '@rerun/cloud/organizations.client'
import { usePaidAppsStore } from '@rerun/cloud/apps.client'
import type { AppSlug } from '@rerun/cloud/apps'
import { useEnabledPaidApps } from '@/components/layout/FeatureFlagsProvider'
import { HelpButton } from '@/components/layout/HelpButton'
import { WhatsNewMenuItem } from '@/components/layout/ToolbarActions'
import type { PowerAction } from '@/components/layout/WorkspacePowerControl'
import { useVaultSignedOutCount } from '@/components/layout/workspace-menu/useVaultSignedOutCount'
import { WorkspaceMenuApps } from '@/components/layout/workspace-menu/WorkspaceMenuApps'
import { WorkspaceMenuBilling } from '@/components/layout/workspace-menu/WorkspaceMenuBilling'
import { WorkspaceMenuDeveloper } from '@/components/layout/workspace-menu/WorkspaceMenuDeveloper'
import { WorkspaceMenuDialogs } from '@/components/layout/workspace-menu/WorkspaceMenuDialogs'
import { WorkspaceMenuFooter } from '@/components/layout/workspace-menu/WorkspaceMenuFooter'
import { WorkspaceMenuHeader } from '@/components/layout/workspace-menu/WorkspaceMenuHeader'
import { WorkspaceMenuMachine } from '@/components/layout/workspace-menu/WorkspaceMenuMachine'
import { WorkspaceMenuRoles } from '@/components/layout/workspace-menu/WorkspaceMenuRoles'
import { WorkspaceMenuWorkspaces } from '@/components/layout/workspace-menu/WorkspaceMenuWorkspaces'
import { WorkspaceLogoImage, WorkspacePill } from '@rerun/ui/chrome'
import { PRICING_ICONS, switchableWorkspaces } from '@/components/layout/WorkspaceSwitchItems'
import { Stripes, useIsMobile } from '@rerun/ui/primitives'
import { useNeedsPlanToConnect } from '@/components/connections/NoPlanNotice'
import { DropdownMenu, DropdownMenuContent, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { BILLING_ENABLED, isLifetimePlan, isWorkspaceApiEntitled } from '@rerun/cloud/billing'
import { useBrainProposalCount } from '@/hooks/useBrainProposalCount'
import { useIsAdmin } from '@/hooks/useIsAdmin'
import { useIsTemplateAuthor } from '@/hooks/useIsTemplateAuthor'
import { useRerunCredit } from '@/hooks/useRerunCredit'
import { useBrainStore } from '@/stores/brain.store'
import { useIsWorkspaceAdmin, useSession } from '@/supabase/session/SessionProvider'
import { ChevronDownIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'
import { abortWorkspaceSwitch, beginWorkspaceSwitch, enterActiveWorkspace } from '@/lib/workspace/workspace-switch'
import { Fragment, useEffect, useState } from 'react'
import { toast } from 'sonner'
import { useTranslations } from 'next-intl'

// An app joins the Apps section of the menu with its first account: counted by the layout, and again
// each time the menu opens or a dialog connects or removes one. Kept in this file: its swallowed
// failures are frozen here by the `rerun/no-floating-catch` ratchet.
function usePaidAppsCountedByMenu(paidApps: AppSlug[], sandbox: boolean) {
    const appAccounts = usePaidAppsStore(s => s.accountCounts)
    const appsRevision = usePaidAppsStore(s => s.revision)
    const refreshAppAccounts = usePaidAppsStore(s => s.refreshAccountCount)

    useEffect(() => {
        if (sandbox || appsRevision === 0) return
        for (const slug of paidApps) refreshAppAccounts(slug).catch(() => {})
    }, [paidApps, sandbox, appsRevision, refreshAppAccounts])

    function refreshAppsInMenu() {
        if (!sandbox) for (const slug of paidApps) refreshAppAccounts(slug).catch(() => {})
    }

    return { appAccounts, refreshAppsInMenu }
}

// `column`: at the top of the Simple view's list, in the flow, alone: help and the offer sit at its foot.
export function WorkspaceSwitcher({ placement = 'corner' }: { placement?: 'corner' | 'column' }) {
    const whiteLabel = isWhiteLabel(useBrand())
    const manager = useWorkspaceManager()
    const managed = manager !== null
    const features = useWorkspaceFeatures()
    const tManaged = useTranslations('managed.paused')
    const t = useTranslations('layout.workspaceMenu')
    const errorText = useErrorText()
    const { user, workspace, workspaces, signOut } = useSession()
    const paidApps = useEnabledPaidApps()
    const openApp = usePaidAppsStore(s => s.openApp)
    const isAdmin = useIsAdmin()
    const workspaceAdmin = useIsWorkspaceAdmin()
    const isTemplateAuthor = useIsTemplateAuthor()
    const [serversOpen, setServersOpen] = useState(false)
    const [entering, setEntering] = useState(false)
    const [createOpen, setCreateOpen] = useState(false)
    const [profileOpen, setProfileOpen] = useState(false)
    // The confirmation cannot live inside the menu: closing the menu would unmount it before it
    // ever opens.
    const [powerAction, setPowerAction] = useState<PowerAction | null>(null)
    const refreshBrainProposals = useBrainStore(s => s.refreshProposalCount)
    const brainProposals = useBrainProposalCount(Boolean(workspace))
    // Brain, AI providers and the Vault all live on the workspace's machine, and a workspace gets one
    // only once it is on a plan.
    const needsPlan = useNeedsPlanToConnect()
    // Entries of the Vault waiting on a sign-in: the layout's count, read again each time the menu opens.
    const { vaultSignedOut, refreshVaultSignedOut } = useVaultSignedOutCount()
    const credit = useRerunCredit()
    const isMobile = useIsMobile()
    const [switching, setSwitching] = useState(false)
    const { appAccounts, refreshAppsInMenu } = usePaidAppsCountedByMenu(paidApps, workspace?.is_sandbox ?? true)

    if (!workspace) return null

    const isExpert = user?.account_role === 'expert'
    const apiEntitled = isWorkspaceApiEntitled(workspace)
    const apiPaused = managed && !apiEntitled
    const needsPlanReason = manager ? tManaged('reason', { manager: manager.name }) : t('needsPlan')
    const sorted = switchableWorkspaces(workspaces)
    const activeIndex = Math.max(0, sorted.findIndex(w => w.id === workspace.id))
    const activeIcon = PRICING_ICONS[activeIndex % PRICING_ICONS.length]
    const name = workspace.name || t('defaultName')

    // Always through enterSandboxAction, never a plain switch even when the sandbox already exists:
    // the action is a get-or-create that also assigns an engine to a sandbox without one. If the
    // pool is empty, it fails without switching: we stay on the current workspace.
    async function handleEnterSandbox() {
        if (entering) return
        setEntering(true)
        beginWorkspaceSwitch()
        const result = await enterSandboxAction()
        if (result.ok) return enterActiveWorkspace()
        abortWorkspaceSwitch()
        toast.error(errorText(result))
        setEntering(false)
    }

    const listInPlace = isMobile && switching
    // Refer a friend lives in the plan dialog, which only a paying Stripe subscriber gets.
    const canRefer = !whiteLabel && !managed && BILLING_ENABLED && !workspace.is_sandbox && workspace.subscription_status === 'active' && !!workspace.stripe_customer_id && !isLifetimePlan(workspace)
    const showCredit = features.billing && !workspace.is_sandbox && !credit.none && (credit.budgetMicros > 0 || managed) && workspace.subscription_status !== 'past_due'

    const workspacesSection = <WorkspaceMenuWorkspaces managed={managed} onCreate={() => setCreateOpen(true)} />

    const headerSection = (
        <WorkspaceMenuHeader
            workspace={workspace}
            name={name}
            activeIcon={activeIcon}
            isMobile={isMobile}
            switching={switching}
            onToggleSwitching={() => setSwitching(value => !value)}
            listInPlace={listInPlace}
            workspacesSection={workspacesSection}
            showCredit={showCredit}
            credit={credit}
            workspaceAdmin={workspaceAdmin}
            manager={manager}
        />
    )

    const workspaceItemsSection = (
        <>
            <WorkspaceMenuMachine features={features} whiteLabel={whiteLabel} needsPlan={needsPlan} needsPlanReason={needsPlanReason} workspaceAdmin={workspaceAdmin} brainProposals={brainProposals} vaultSignedOut={vaultSignedOut} />
            <WorkspaceMenuDeveloper features={features} workspaceAdmin={workspaceAdmin} apiEntitled={apiEntitled} apiPaused={apiPaused} managed={managed} needsPlanReason={needsPlanReason} onOpenServers={() => setServersOpen(true)} />
            <WorkspaceMenuBilling manager={manager} sandbox={workspace.is_sandbox} workspaceAdmin={workspaceAdmin} billingFeature={features.billing} canRefer={canRefer} />
            <WhatsNewMenuItem />
            {!workspace.is_sandbox && <WorkspaceMenuApps apps={paidApps} countedByMenu={appAccounts} onOpen={slug => openApp(slug)} />}
            <OrganizationMenuItem offer={!managed && !workspace.is_sandbox} />
        </>
    )

    const showTemplates = isTemplateAuthor && !managed
    const showExpert = isExpert && !managed
    const showAdmin = RERUN_CLOUD && isAdmin
    const rolesSection = (showTemplates || showExpert || showAdmin) && (
        <WorkspaceMenuRoles
            showTemplates={showTemplates}
            showExpert={showExpert}
            showAdmin={showAdmin}
            sandbox={workspace.is_sandbox}
            entering={entering}
            onEnterSandbox={() => handleEnterSandbox()}
            hasPublicProfile={Boolean(user?.expert_profile_id)}
            onOpenProfile={() => setProfileOpen(true)}
            onPickPower={setPowerAction}
        />
    )

    const footerSection = <WorkspaceMenuFooter onSignOut={signOut} />

    // From the workspace and what runs on it to the person using it. The other workspaces hang off the header.
    const sections = (listInPlace ? [headerSection, workspacesSection] : [headerSection, workspaceItemsSection, rolesSection, footerSection]).filter(Boolean)

    return (
        // Leaves room for the view controls in the top-right corner: on a phone the workspace name
        // truncates rather than pushing the row under them.
        <div className={cn('flex items-center gap-2', placement === 'column' ? 'min-w-0' : 'absolute top-(--chrome-top) start-4 z-40 max-w-[calc(100%-2*var(--chrome-edge)-var(--chrome-size)-var(--chrome-gap))]')}>
            <DropdownMenu
                modal={false}
                onOpenChange={open => {
                    if (!open) return setSwitching(false)
                    void refreshBrainProposals()
                    refreshVaultSignedOut()
                    refreshAppsInMenu()
                }}
            >
                {placement === 'column' ? (
                    <DropdownMenuTrigger asChild>
                        <button type="button" className="relative flex h-8 max-w-full min-w-0 items-center gap-2 rounded-md px-1.5 text-sm font-medium text-foreground transition-colors hover:bg-accent data-[state=open]:bg-accent">
                            {workspace.is_sandbox && <Stripes className="rounded-md" color="color-mix(in oklab, var(--foreground) 6%, transparent)" />}
                            <span className="relative shrink-0">
                                <WorkspaceLogoImage src={workspace.icon_url || activeIcon} fallbackSrc={activeIcon} className="size-6 rounded-md object-cover" />
                                {brainProposals > 0 && <span className="pointer-events-none absolute -top-0.5 -end-0.5 size-2 rounded-full bg-destructive ring-2 ring-sidebar" />}
                            </span>
                            <span dir="auto" className="relative truncate">{name}</span>
                            <ChevronDownIcon className="relative size-3.5 shrink-0 text-muted-foreground" />
                        </button>
                    </DropdownMenuTrigger>
                ) : (
                    <div className="relative min-w-0">
                        <DropdownMenuTrigger asChild>
                            <WorkspacePill className="max-w-full shrink" name={name} iconUrl={workspace.icon_url || activeIcon} fallbackIconUrl={activeIcon} stripes={workspace.is_sandbox} />
                        </DropdownMenuTrigger>
                        {brainProposals > 0 && <span className="pointer-events-none absolute top-0.5 end-0.5 size-2 rounded-full bg-destructive ring-2 ring-card" />}
                    </div>
                )}
                <DropdownMenuContent
                    align="start"
                    side="bottom"
                    className="w-64 max-h-[calc(100dvh-5rem)] overflow-y-auto"
                >
                    {sections.map((section, index) => (
                        <Fragment key={index}>
                            {index > 0 && <DropdownMenuSeparator />}
                            {section}
                        </Fragment>
                    ))}
                </DropdownMenuContent>
            </DropdownMenu>
            {/* The Simple view's list keeps them at its foot, out of the way of the workspace's name. */}
            {placement === 'corner' && (
                <>
                    <HelpButton />
                    <UpgradePill />
                </>
            )}

            <WorkspaceMenuDialogs
                features={features}
                workspaceName={name}
                workspaceAdmin={workspaceAdmin}
                isExpert={isExpert}
                activeIcon={activeIcon}
                paidApps={paidApps}
                createOpen={createOpen}
                onCreateOpenChange={setCreateOpen}
                serversOpen={serversOpen}
                onServersOpenChange={setServersOpen}
                profileOpen={profileOpen}
                onProfileOpenChange={setProfileOpen}
                powerAction={powerAction}
                onPowerActionChange={setPowerAction}
                onVaultClosed={refreshVaultSignedOut}
            />
        </div>
    )
}
