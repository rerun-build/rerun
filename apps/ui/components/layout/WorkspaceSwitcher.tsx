'use client'

import { hasWordmark, isWhiteLabel } from '@rerun/contracts'
import { useBrand } from '@/components/brand/BrandProvider'
import { BrandWordmark } from '@/components/brand/BrandWordmark'
import { useWorkspaceManager } from '@/components/brand/useWorkspaceManager'
import { useWorkspaceFeatures } from '@/components/workspace/workspace-features'
import { UpgradePill } from '@rerun/cloud/billing.client'
import { usePaidAppsStore } from '@rerun/cloud/apps.client'
import { useEnabledPaidApps } from '@/components/layout/FeatureFlagsProvider'
import { HelpButton } from '@/components/layout/HelpButton'
import { useNudgeMobileApp } from '@/components/mobile-app/MobileAppNudge'
import { HIDDEN_WHEN_EMPTY, RAISED } from '@/components/layout/workspace-menu/menu-surface'
import { WorkspaceMenuApps } from '@/components/layout/workspace-menu/WorkspaceMenuApps'
import { WorkspaceMenuDeveloper } from '@/components/layout/workspace-menu/WorkspaceMenuDeveloper'
import { WorkspaceMenuDialogs } from '@/components/layout/workspace-menu/WorkspaceMenuDialogs'
import { WorkspaceMenuDiscover } from '@/components/layout/workspace-menu/WorkspaceMenuDiscover'
import { WorkspaceMenuAccount } from '@/components/layout/workspace-menu/WorkspaceMenuAccount'
import { ViewMenuRow } from '@/components/workspace-view/ViewMenuRow'
import { keepEscapeForName, WorkspaceMenuHeader } from '@/components/layout/workspace-menu/WorkspaceMenuHeader'
import { WorkspaceMenuMachineCard } from '@/components/layout/workspace-menu/WorkspaceMenuMachineCard'
import { WorkspaceMenuTools } from '@/components/layout/workspace-menu/WorkspaceMenuTools'
import { WorkspaceMenuWorkspaces } from '@/components/layout/workspace-menu/WorkspaceMenuWorkspaces'
import { WorkspaceLogoImage, WorkspacePill } from '@rerun/ui/chrome'
import { PRICING_ICONS, switchableWorkspaces } from '@/components/layout/WorkspaceSwitchItems'
import { useIsMobile } from '@rerun/ui/primitives'
import { useNeedsPlanToConnect } from '@/components/connections/NoPlanNotice'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { BILLING_ENABLED, isLifetimePlan } from '@rerun/cloud/billing'
import { useBrainProposalCount } from '@/hooks/useBrainProposalCount'
import { useRerunCredit } from '@/hooks/useRerunCredit'
import { useBrainStore } from '@/stores/brain.store'
import { useMachineHealthStore } from '@/stores/machine-health.store'
import { useSession } from '@/supabase/session/SessionProvider'
import { ChevronDownIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'
import { Appear, staggerDelay } from '@rerun/ui/motion'
import { useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'

// `column`: at the top of the Simple view's list, in the flow, alone: help and the offer sit at its foot.
// `accountAtFoot`: the person has their own door at the foot of that list, so the menu leaves them out.
export function WorkspaceSwitcher({ placement = 'corner', accountAtFoot = false }: { placement?: 'corner' | 'column'; accountAtFoot?: boolean }) {
    const brand = useBrand()
    const whiteLabel = isWhiteLabel(brand)
    const manager = useWorkspaceManager()
    const managed = manager !== null
    const features = useWorkspaceFeatures()
    const tManaged = useTranslations('managed.paused')
    const t = useTranslations('layout.workspaceMenu')
    const { workspace, workspaces, signOut } = useSession()
    const paidApps = useEnabledPaidApps()
    const openApp = usePaidAppsStore(s => s.openApp)
    const [serversOpen, setServersOpen] = useState(false)
    const [createOpen, setCreateOpen] = useState(false)
    const refreshBrainProposals = useBrainStore(s => s.refreshProposalCount)
    const brainProposals = useBrainProposalCount(Boolean(workspace))
    // Brain, AI providers and the Vault all live on the workspace's machine, and a workspace gets one
    // only once it is on a plan.
    const needsPlan = useNeedsPlanToConnect()
    const credit = useRerunCredit()
    const isMobile = useIsMobile()
    const [switching, setSwitching] = useState(false)
    const nudgeMobileApp = useNudgeMobileApp()
    const refreshMachine = useMachineHealthStore(s => s.refreshMachine)
    // Read ahead, so the machine's line has its size and gauges the first time the menu opens.
    const workspaceId = workspace?.id
    useEffect(() => {
        if (workspaceId !== undefined && !needsPlan) void refreshMachine(workspaceId)
    }, [workspaceId, needsPlan, refreshMachine])

    if (!workspace) return null

    const needsPlanReason = manager ? tManaged('reason', { manager: manager.name }) : t('needsPlan')
    const sorted = switchableWorkspaces(workspaces)
    const activeIndex = Math.max(0, sorted.findIndex(w => w.id === workspace.id))
    const activeIcon = PRICING_ICONS[activeIndex % PRICING_ICONS.length]
    const name = workspace.name || t('defaultName')
    // An organization's full logo takes the place of the workspace's icon and name; the menu still names it.
    const wordmark = whiteLabel && hasWordmark(brand) ? <BrandWordmark wordmark={brand.wordmark} name={brand.name} className="h-5 max-w-44" /> : null

    const listInPlace = isMobile && switching
    // Refer a friend lives in the plan dialog, which only a paying Stripe subscriber gets.
    const canRefer = !whiteLabel && !managed && BILLING_ENABLED && workspace.subscription_status === 'active' && !!workspace.stripe_customer_id && !isLifetimePlan(workspace)
    const showCredit = features.billing && !credit.none && (credit.budgetMicros > 0 || managed) && workspace.subscription_status !== 'past_due'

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
            manager={manager}
        />
    )

    // From the workspace and what runs on it to the person using it, coming in one after the other as
    // the menu unfolds. The other workspaces hang off the header.
    const sections = listInPlace ? (
        <>
            {headerSection}
            {workspacesSection}
        </>
    ) : (
        <>
            <Appear delay={staggerDelay(1)}>{headerSection}</Appear>
            {/* Before a plan the workspace has no machine yet. */}
            {!needsPlan && (
                <Appear delay={staggerDelay(2)}>
                    <WorkspaceMenuMachineCard isMobile={isMobile} />
                </Appear>
            )}
            <Appear delay={staggerDelay(3)} className={HIDDEN_WHEN_EMPTY}>
                <div className={cn('flex flex-col gap-1.5 rounded-[10px] p-1', RAISED)}>
                    <WorkspaceMenuTools
                        features={features}
                        whiteLabel={whiteLabel}
                        needsPlan={needsPlan}
                        needsPlanReason={needsPlanReason}
                        brainProposals={brainProposals}
                        servers={<WorkspaceMenuDeveloper onOpenServers={() => setServersOpen(true)} />}
                        addOns={<WorkspaceMenuApps apps={paidApps} needsPlan={needsPlan} onOpen={(slug, reconnectId) => openApp(slug, reconnectId ? { reconnectId } : { intro: true })} />}
                    />
                    <WorkspaceMenuDiscover canRefer={canRefer} offerWhiteLabel={!managed} nudgeMobileApp={nudgeMobileApp} />
                </div>
            </Appear>
            <Appear delay={staggerDelay(4)} className="empty:hidden">
                <ViewMenuRow />
                {!accountAtFoot && <WorkspaceMenuAccount onSignOut={signOut} />}
            </Appear>
        </>
    )

    return (
        // Leaves room for the view controls in the top-right corner: on a phone the workspace name
        // truncates rather than pushing the row under them.
        <div className={cn('flex items-center gap-2', placement === 'column' ? 'min-w-0' : 'absolute top-(--chrome-top) start-4 z-40 max-w-[calc(100%-2*var(--chrome-edge)-var(--chrome-size)-var(--chrome-gap))]')}>
            <DropdownMenu
                modal={false}
                onOpenChange={open => {
                    if (!open) return setSwitching(false)
                    void refreshBrainProposals()
                    if (!needsPlan) void refreshMachine(workspace.id)
                }}
            >
                {placement === 'column' ? (
                    <DropdownMenuTrigger asChild>
                        <button type="button" aria-label={wordmark ? name : undefined} className="relative flex h-8 max-w-full min-w-0 items-center gap-2 rounded-md px-1.5 text-sm font-medium text-foreground transition-colors hover:bg-accent data-[state=open]:bg-accent">
                            <span className={cn('relative', wordmark ? 'flex min-w-0' : 'shrink-0')}>
                                {wordmark ?? <WorkspaceLogoImage src={workspace.icon_url || activeIcon} fallbackSrc={activeIcon} className="size-6 rounded-md object-cover" />}
                                {brainProposals > 0 && <span className="pointer-events-none absolute -top-0.5 -end-0.5 size-2 rounded-full bg-destructive ring-2 ring-sidebar" />}
                            </span>
                            {!wordmark && <span dir="auto" className="relative truncate">{name}</span>}
                            <ChevronDownIcon className="relative size-3.5 shrink-0 text-muted-foreground" />
                        </button>
                    </DropdownMenuTrigger>
                ) : (
                    <div className="relative min-w-0">
                        <DropdownMenuTrigger asChild>
                            <WorkspacePill className="max-w-full shrink" name={name} iconUrl={workspace.icon_url || activeIcon} fallbackIconUrl={activeIcon} logo={wordmark} />
                        </DropdownMenuTrigger>
                        {brainProposals > 0 && <span className="pointer-events-none absolute top-0.5 end-0.5 size-2 rounded-full bg-destructive ring-2 ring-card" />}
                    </div>
                )}
                <DropdownMenuContent
                    sheet={isMobile}
                    aria-label={t('title')}
                    align="start"
                    side="bottom"
                    sideOffset={6}
                    collisionPadding={12}
                    className={isMobile ? 'flex flex-col gap-1.5' : 'flex w-72 max-h-[calc(100dvh-5rem)] flex-col gap-1.5 overflow-y-auto overscroll-contain rounded-2xl bg-popover-sunken p-1.5'}
                    sheetClassName="bg-popover-sunken"
                    onEscapeKeyDown={keepEscapeForName}
                >
                    {sections}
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
                activeIcon={activeIcon}
                paidApps={paidApps}
                createOpen={createOpen}
                onCreateOpenChange={setCreateOpen}
                serversOpen={serversOpen}
                onServersOpenChange={setServersOpen}
            />
        </div>
    )
}
